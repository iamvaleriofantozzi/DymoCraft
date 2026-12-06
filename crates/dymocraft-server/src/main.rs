use clap::Parser;
use dymocraft_server::{config::ServerConfig, routes::build_router};
use tokio::net::TcpListener;

#[tokio::main]
async fn main() {
    let cfg = ServerConfig::parse();
    let addr = format!("{}:{}", cfg.host, cfg.port);
    let listener = TcpListener::bind(&addr)
        .await
        .unwrap_or_else(|e| panic!("Failed to bind {addr}: {e}"));
    eprintln!(
        "dymocraft-server listening on http://{addr} (web_ui={})",
        cfg.web_ui_enabled()
    );
    axum::serve(listener, build_router(&cfg))
        .await
        .expect("dymocraft-server terminated with error");
}
