use std::convert::Infallible;
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    Json,
};
use futures_util::stream::Stream;
use tokio_stream::{wrappers::BroadcastStream, StreamExt};
use uuid::Uuid;

use crate::{
    auth::{create_session, hash_password, require_auth, require_coach, verify_password},
    models::{
        AssignRoutinePayload, Assignment, AuthResponse, CoachNotification, CreateClientPayload,
        CreateRoutinePayload, LoginPayload, Role, Routine, SafeUser, UpdateUserPayload, User,
        WorkoutCompletionPayload,
    },
    state::AppState,
};

pub async fn health() -> impl IntoResponse {
    Json(serde_json::json!({ "ok": true, "service": "profit-gym-rust-rbac" }))
}

pub async fn login(
    State(state): State<AppState>,
    Json(payload): Json<LoginPayload>,
) -> impl IntoResponse {
    let identifier = payload.email.trim().to_lowercase();
    let db = state.db.read().await;
    let Some(user) = db
        .users
        .iter()
        .find(|u| u.email.to_lowercase() == identifier || u.username.to_lowercase() == identifier)
        .cloned()
    else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Credenciales inválidas" })),
        )
            .into_response();
    };
    drop(db);

    if !verify_password(&user.password_salt, &payload.password, &user.password_hash) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Credenciales inválidas" })),
        )
            .into_response();
    }

    let session = create_session(user.id.clone(), user.role.clone());
    let token = session.token.clone();
    state.sessions.write().await.insert(token.clone(), session);

    Json(AuthResponse {
        token,
        user: SafeUser::from(&user),
    })
    .into_response()
}

pub async fn logout(headers: HeaderMap, State(state): State<AppState>) -> impl IntoResponse {
    if let Some(token) = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
    {
        state.sessions.write().await.remove(token.trim());
    }
    Json(serde_json::json!({ "ok": true }))
}

pub async fn me(headers: HeaderMap, State(state): State<AppState>) -> Response {
    let session = match require_auth(&headers, &state).await {
        Ok(s) => s,
        Err(resp) => return resp.into_response(),
    };

    let db = state.db.read().await;
    let Some(user) = db.users.iter().find(|u| u.id == session.user_id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Usuario no encontrado" })),
        )
            .into_response();
    };
    Json(SafeUser::from(user)).into_response()
}

/// Solo datos autorizados según el rol del usuario autenticado (RBAC estricto)
pub async fn get_bootstrap(headers: HeaderMap, State(state): State<AppState>) -> Response {
    let session = match require_auth(&headers, &state).await {
        Ok(s) => s,
        Err(resp) => return resp.into_response(),
    };

    let db = state.db.read().await;
    let current_user = db
        .users
        .iter()
        .find(|u| u.id == session.user_id)
        .map(SafeUser::from);

    if session.role == Role::Coach {
        let users: Vec<SafeUser> = db.users.iter().map(SafeUser::from).collect();
        return Json(serde_json::json!({
            "user": current_user,
            "users": users,
            "exercises": db.exercises,
            "routines": db.routines,
            "assignments": db.assignments,
            "notifications": db.notifications
        }))
        .into_response();
    }

    // Vista estricta de Alumno: SOLO su propio perfil y sus propias rutinas asignadas
    let my_assignments: Vec<_> = db
        .assignments
        .iter()
        .filter(|a| a.student_id == session.user_id)
        .cloned()
        .collect();

    Json(serde_json::json!({
        "user": current_user,
        "users": current_user.into_iter().collect::<Vec<_>>(),
        "exercises": db.exercises,
        "routines": db.routines,
        "assignments": my_assignments,
        "notifications": Vec::<CoachNotification>::new()
    }))
    .into_response()
}

pub async fn create_client(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(payload): Json<CreateClientPayload>,
) -> Response {
    if let Err(resp) = require_coach(&headers, &state).await {
        return resp;
    }

    let initials: String = payload
        .name
        .split_whitespace()
        .take(2)
        .filter_map(|w| w.chars().next())
        .collect::<String>()
        .to_uppercase();

    let salt = Uuid::new_v4().to_string();
    let password_hash = hash_password(&salt, &payload.password);

    let username = payload
        .email
        .split('@')
        .next()
        .unwrap_or("alumno")
        .trim()
        .to_lowercase();

    let user = User {
        id: format!("stu-{}", &Uuid::new_v4().to_string()[..6]),
        username,
        name: payload.name,
        email: payload.email.trim().to_lowercase(),
        role: Role::Student,
        password_salt: salt,
        password_hash,
        goal: payload.goal,
        level: payload.level,
        streak_days: 0,
        weekly_completed: 0,
        weekly_target: 4,
        avatar_initials: if initials.is_empty() { "AL".into() } else { initials },
        phone: String::new(),
        address: String::new(),
        photo_url: String::new(),
        status: "active".into(),
    };

    let safe = SafeUser::from(&user);
    {
        let mut db = state.db.write().await;
        db.users.push(user);
    }
    state.persist().await;
    (StatusCode::CREATED, Json(safe)).into_response()
}

pub async fn update_user(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(payload): Json<UpdateUserPayload>,
) -> Response {
    let session = match require_auth(&headers, &state).await {
        Ok(s) => s,
        Err(resp) => return resp.into_response(),
    };

    if session.role != Role::Coach && session.user_id != id {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "error": "No tienes permiso para editar este perfil." })),
        )
            .into_response();
    }

    let safe_user: SafeUser;
    {
        let mut db = state.db.write().await;
        let Some(u) = db.users.iter_mut().find(|u| u.id == id) else {
            return (
                StatusCode::NOT_FOUND,
                Json(serde_json::json!({ "error": "Usuario no encontrado" })),
            )
                .into_response();
        };
        if let Some(name) = payload.name.filter(|s| !s.trim().is_empty()) {
            u.name = name.trim().to_string();
        }
        if let Some(email) = payload.email.filter(|s| !s.trim().is_empty()) {
            u.email = email.trim().to_lowercase();
        }
        if let Some(phone) = payload.phone {
            u.phone = phone.trim().to_string();
        }
        if let Some(address) = payload.address {
            u.address = address.trim().to_string();
        }
        if let Some(photo_url) = payload.photo_url {
            u.photo_url = photo_url;
        }
        if let Some(goal) = payload.goal {
            u.goal = goal.trim().to_string();
        }
        if let Some(level) = payload.level {
            u.level = level.trim().to_string();
        }
        safe_user = SafeUser::from(&*u);
    }

    state.persist().await;
    Json(safe_user).into_response()
}

pub async fn delete_client(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    if let Err(resp) = require_coach(&headers, &state).await {
        return resp;
    }

    let removed_email: Option<String>;
    {
        let mut db = state.db.write().await;
        let Some(pos) = db
            .users
            .iter()
            .position(|u| u.id == id && u.role == Role::Student)
        else {
            return (
                StatusCode::NOT_FOUND,
                Json(serde_json::json!({ "error": "Alumno no encontrado" })),
            )
                .into_response();
        };
        removed_email = Some(db.users[pos].email.clone());
        db.users.remove(pos);
        db.assignments.retain(|a| a.student_id != id);
    }

    // Revocar sesiones activas del alumno eliminado
    {
        let mut sessions = state.sessions.write().await;
        sessions.retain(|_, s| s.user_id != id);
    }

    state.persist().await;
    Json(serde_json::json!({ "ok": true, "email": removed_email })).into_response()
}

pub async fn create_routine(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(payload): Json<CreateRoutinePayload>,
) -> Response {
    let session = match require_coach(&headers, &state).await {
        Ok(s) => s,
        Err(resp) => return resp,
    };

    let routine = Routine {
        id: format!("rt-{}", &Uuid::new_v4().to_string()[..6]),
        title: payload.title,
        focus: payload.focus,
        duration_min: payload.duration_min,
        difficulty: payload.difficulty,
        description: payload.description,
        target_muscles: payload.target_muscles,
        benefits: payload.benefits,
        exercises: payload.exercises,
        created_by: session.user_id,
    };

    {
        let mut db = state.db.write().await;
        db.routines.insert(0, routine.clone());
    }
    state.persist().await;
    (StatusCode::CREATED, Json(routine)).into_response()
}

pub async fn assign_routine(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(payload): Json<AssignRoutinePayload>,
) -> Response {
    if let Err(resp) = require_coach(&headers, &state).await {
        return resp;
    }

    let mut db = state.db.write().await;
    let Some(student) = db.users.iter().find(|u| u.id == payload.student_id).cloned() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Alumno no encontrado" })),
        )
            .into_response();
    };
    let Some(routine) = db.routines.iter().find(|r| r.id == payload.routine_id).cloned() else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Rutina no encontrada" })),
        )
            .into_response();
    };

    let assignment = Assignment {
        id: format!("asg-{}", &Uuid::new_v4().to_string()[..6]),
        student_id: student.id,
        student_name: student.name,
        routine_id: routine.id,
        routine_title: routine.title,
        assigned_date: payload.assigned_date,
        coach_note: payload.coach_note,
        status: "pending".into(),
        progress_pct: 0,
        completed_at: None,
    };

    db.assignments.insert(0, assignment.clone());
    drop(db);
    state.persist().await;

    (StatusCode::CREATED, Json(assignment)).into_response()
}

pub async fn complete_workout(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(payload): Json<WorkoutCompletionPayload>,
) -> Response {
    let session = match require_auth(&headers, &state).await {
        Ok(s) => s,
        Err(resp) => return resp.into_response(),
    };

    let now_time = chrono::Local::now().format("%H:%M").to_string();
    let mut db = state.db.write().await;

    let Some(assignment) = db
        .assignments
        .iter_mut()
        .find(|a| a.id == payload.assignment_id)
    else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Asignación no encontrada" })),
        )
            .into_response();
    };

    // Validación de propiedad: un alumno solo puede finalizar SU propia rutina
    if session.role == Role::Student && assignment.student_id != session.user_id {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "error": "No tienes permiso para modificar esta rutina." })),
        )
            .into_response();
    }

    assignment.status = "completed".into();
    assignment.progress_pct = 100;
    assignment.completed_at = Some(now_time.clone());

    let student_name = assignment.student_name.clone();
    let routine_title = assignment.routine_title.clone();
    let student_id = assignment.student_id.clone();

    if let Some(student) = db.users.iter_mut().find(|u| u.id == student_id) {
        student.streak_days += 1;
        student.weekly_completed += 1;
    }

    let sets_completed: u32 = payload.logs.iter().map(|l| l.sets_done).sum();
    let sets_total: u32 = payload.logs.iter().map(|l| l.sets_total).sum();
    let total_volume_kg: f32 = payload
        .logs
        .iter()
        .map(|l| l.weight_kg * (l.sets_done as f32) * 10.0)
        .sum();

    let notif = CoachNotification {
        id: format!("ntf-{}", &Uuid::new_v4().to_string()[..6]),
        assignment_id: payload.assignment_id,
        student_id,
        student_name,
        routine_title,
        summary: format!(
            "Completó {sets_completed}/{sets_total} series · {} min · {:.0} kg movilizados",
            payload.duration_min, total_volume_kg
        ),
        duration_min: payload.duration_min,
        total_volume_kg,
        sets_completed,
        perceived_effort: payload.perceived_effort,
        student_note: payload.student_note,
        created_at: format!("Hoy, {now_time}"),
        read: false,
    };

    db.notifications.insert(0, notif.clone());
    drop(db);
    state.persist().await;

    let _ = state.tx.send(notif.clone());
    (StatusCode::OK, Json(notif)).into_response()
}

pub async fn mark_notification_read(
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    if let Err(resp) = require_coach(&headers, &state).await {
        return resp;
    }

    {
        let mut db = state.db.write().await;
        if let Some(n) = db.notifications.iter_mut().find(|n| n.id == id) {
            n.read = true;
        }
    }
    state.persist().await;
    Json(serde_json::json!({ "ok": true })).into_response()
}

pub async fn mark_all_notifications_read(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Response {
    if let Err(resp) = require_coach(&headers, &state).await {
        return resp;
    }

    {
        let mut db = state.db.write().await;
        for n in db.notifications.iter_mut() {
            n.read = true;
        }
    }
    state.persist().await;
    Json(serde_json::json!({ "ok": true })).into_response()
}

pub async fn sse_events(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, Response> {
    if let Err(resp) = require_coach(&headers, &state).await {
        return Err(resp);
    }

    let rx = state.tx.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(notif) => {
            let json = serde_json::to_string(&notif).ok()?;
            Some(Ok(Event::default().event("workout_completed").data(json)))
        }
        Err(_) => None,
    });

    Ok(Sse::new(stream).keep_alive(KeepAlive::default()))
}
