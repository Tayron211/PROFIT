mod auth;
mod models;
mod routes;
mod state;

use axum::{
    routing::{delete, get, post, put},
    Router,
};
use std::net::SocketAddr;
use tower_http::{cors::CorsLayer, services::ServeDir};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use state::AppState;

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new(
            std::env::var("RUST_LOG").unwrap_or_else(|_| "profit_gym=info".into()),
        ))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let app_state = AppState::load_or_init("data/profit_db.json");

    let api = Router::new()
        .route("/health", get(routes::health))
        .route("/auth/login", post(routes::login))
        .route("/auth/logout", post(routes::logout))
        .route("/auth/me", get(routes::me))
        .route("/bootstrap", get(routes::get_bootstrap))
        .route("/clients", post(routes::create_client))
        .route("/clients/:id", delete(routes::delete_client))
        .route("/users/:id", put(routes::update_user))
        .route("/routines", post(routes::create_routine))
        .route("/assign", post(routes::assign_routine))
        .route("/complete", post(routes::complete_workout))
        .route("/notifications/read-all", post(routes::mark_all_notifications_read))
        .route("/notifications/:id/read", post(routes::mark_notification_read))
        .route("/events", get(routes::sse_events));

    let app = Router::new()
        .nest("/api", api)
        .fallback_service(ServeDir::new("static"))
        .layer(CorsLayer::permissive())
        .with_state(app_state);

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    tracing::info!("PROFIT Rust Server (RBAC activo) en http://localhost:{port}");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("No se pudo abrir el puerto");
    axum::serve(listener, app).await.expect("Error del servidor");
}
