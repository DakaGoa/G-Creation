mod assets;
mod core;
mod http;
mod memory;
mod original;

use std::net::SocketAddr;
use std::sync::Arc;

use axum::serve::ListenerExt;
use memory::MemoryCore;
use original::shutdown_signal;

#[tokio::main]
async fn main() {
    original::report_fallbacks();
    let core = Arc::new(MemoryCore::new());
    let app = http::router(core);
    // 4317 is the port `settings().remote.port` reports, so the URL the desktop
    // shows the phone is the URL this process answers on.
    let port = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(4317);
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port)))
        .await
        .expect("binding the port");
    let listener = listener.tap_io(|tcp| {
        let _ = tcp.set_nodelay(true);
    });
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("serving");
}
