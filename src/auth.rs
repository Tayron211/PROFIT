use axum::{
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use chrono::Utc;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::{
    models::{Role, Session},
    state::AppState,
};

pub fn hash_password(salt: &str, password: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(b":");
    hasher.update(password.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn verify_password(salt: &str, password: &str, expected_hash: &str) -> bool {
    let computed = hash_password(salt, password);
    computed == expected_hash
}

pub fn create_session(user_id: String, role: Role) -> Session {
    let expires_at = Utc::now().timestamp() + 60 * 60 * 24; // 24h
    Session {
        token: Uuid::new_v4().to_string(),
        user_id,
        role,
        expires_at,
    }
}

fn extract_bearer(headers: &HeaderMap) -> Option<String> {
    headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub async fn require_auth(
    headers: &HeaderMap,
    state: &AppState,
) -> Result<Session, impl IntoResponse> {
    let Some(token) = extract_bearer(headers) else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Sesión requerida. Inicia sesión para continuar." })),
        ));
    };

    let sessions = state.sessions.read().await;
    let Some(session) = sessions.get(&token).cloned() else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Token inválido o expirado." })),
        ));
    };

    if Utc::now().timestamp() > session.expires_at {
        drop(sessions);
        let mut s = state.sessions.write().await;
        s.remove(&token);
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Tu sesión ha expirado." })),
        ));
    }

    Ok(session)
}

pub async fn require_coach(
    headers: &HeaderMap,
    state: &AppState,
) -> Result<Session, impl IntoResponse> {
    let session = match require_auth(headers, state).await {
        Ok(s) => s,
        Err(resp) => return Err(resp.into_response()),
    };

    if session.role != Role::Coach {
        return Err((
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({
                "error": "Acceso denegado. Esta acción requiere privilegios de Coach (administrador)."
            })),
        )
            .into_response());
    }

    Ok(session)
}
