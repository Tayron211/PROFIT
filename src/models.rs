use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Coach,
    Student,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct User {
    pub id: String,
    #[serde(default)]
    pub username: String,
    pub name: String,
    pub email: String,
    pub role: Role,
    #[serde(skip_serializing)]
    pub password_salt: String,
    #[serde(skip_serializing)]
    pub password_hash: String,
    pub goal: String,
    pub level: String,
    pub streak_days: u32,
    pub weekly_completed: u32,
    pub weekly_target: u32,
    pub avatar_initials: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub photo_url: String,
    pub status: String,
}

/// Vista segura de usuario expuesta a la API (sin salt ni hash)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SafeUser {
    pub id: String,
    pub username: String,
    pub name: String,
    pub email: String,
    pub role: Role,
    pub goal: String,
    pub level: String,
    pub streak_days: u32,
    pub weekly_completed: u32,
    pub weekly_target: u32,
    pub avatar_initials: String,
    pub phone: String,
    pub address: String,
    pub photo_url: String,
    pub status: String,
}

impl From<&User> for SafeUser {
    fn from(u: &User) -> Self {
        Self {
            id: u.id.clone(),
            username: u.username.clone(),
            name: u.name.clone(),
            email: u.email.clone(),
            role: u.role.clone(),
            goal: u.goal.clone(),
            level: u.level.clone(),
            streak_days: u.streak_days,
            weekly_completed: u.weekly_completed,
            weekly_target: u.weekly_target,
            avatar_initials: u.avatar_initials.clone(),
            phone: u.phone.clone(),
            address: u.address.clone(),
            photo_url: u.photo_url.clone(),
            status: u.status.clone(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateUserPayload {
    pub name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub photo_url: Option<String>,
    pub goal: Option<String>,
    pub level: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Session {
    pub token: String,
    pub user_id: String,
    pub role: Role,
    pub expires_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LoginPayload {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AuthResponse {
    pub token: String,
    pub user: SafeUser,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Exercise {
    pub id: String,
    pub name: String,
    pub category: String,
    pub primary_muscles: Vec<String>,
    pub secondary_muscles: Vec<String>,
    pub sets: u32,
    pub reps: String,
    pub rest_seconds: u32,
    pub benefit: String,
    pub cues: Vec<String>,
    pub frames: Vec<String>,
    pub video_url: Option<String>,
    pub calories_est: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Routine {
    pub id: String,
    pub title: String,
    pub focus: String,
    pub duration_min: u32,
    pub difficulty: String,
    pub description: String,
    pub target_muscles: Vec<String>,
    pub benefits: Vec<String>,
    pub exercises: Vec<String>,
    pub created_by: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Assignment {
    pub id: String,
    pub student_id: String,
    pub student_name: String,
    pub routine_id: String,
    pub routine_title: String,
    pub assigned_date: String,
    pub coach_note: String,
    pub status: String,
    pub progress_pct: u32,
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SetLog {
    pub exercise_id: String,
    pub exercise_name: String,
    pub sets_done: u32,
    pub sets_total: u32,
    pub weight_kg: f32,
    pub completed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkoutCompletionPayload {
    pub assignment_id: String,
    pub duration_min: u32,
    pub perceived_effort: u32,
    pub student_note: String,
    pub logs: Vec<SetLog>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoachNotification {
    pub id: String,
    pub assignment_id: String,
    pub student_id: String,
    pub student_name: String,
    pub routine_title: String,
    pub summary: String,
    pub duration_min: u32,
    pub total_volume_kg: f32,
    pub sets_completed: u32,
    pub perceived_effort: u32,
    pub student_note: String,
    pub created_at: String,
    pub read: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssignRoutinePayload {
    pub student_id: String,
    pub routine_id: String,
    pub assigned_date: String,
    pub coach_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateClientPayload {
    pub name: String,
    pub email: String,
    pub password: String,
    pub goal: String,
    pub level: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateRoutinePayload {
    pub title: String,
    pub focus: String,
    pub duration_min: u32,
    pub difficulty: String,
    pub description: String,
    pub target_muscles: Vec<String>,
    pub benefits: Vec<String>,
    pub exercises: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Database {
    pub users: Vec<User>,
    pub exercises: Vec<Exercise>,
    pub routines: Vec<Routine>,
    pub assignments: Vec<Assignment>,
    pub notifications: Vec<CoachNotification>,
}
