use axum::{
    body::Body,
    http::{Method, Request, StatusCode},
};
use dymocraft_server::{config::ServerConfig, routes::build_router};
use http_body_util::BodyExt;
use serde_json::Value;
use tower::ServiceExt;

fn test_config(
    web_ui: bool,
    static_dir: std::path::PathBuf,
    data_dir: std::path::PathBuf,
) -> ServerConfig {
    ServerConfig {
        host: "127.0.0.1".into(),
        port: 0,
        web_ui,
        no_web_ui: !web_ui,
        static_dir,
        data_dir,
    }
}

#[tokio::test]
async fn health_and_capabilities_report_web_mode() {
    let tmp = tempfile::tempdir().unwrap();
    let app = build_router(&test_config(
        true,
        tmp.path().to_path_buf(),
        tmp.path().to_path_buf(),
    ));

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value =
        serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["status"], "ok");
    assert_eq!(body["webUiEnabled"], true);

    let res = app
        .oneshot(
            Request::builder()
                .uri("/api/capabilities")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value =
        serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["platform"], "web");
    assert_eq!(body["supportsBackgroundRemoval"], false);
}

#[tokio::test]
async fn offsets_get_put_roundtrip() {
    let tmp = tempfile::tempdir().unwrap();
    let app = build_router(&test_config(
        true,
        tmp.path().to_path_buf(),
        tmp.path().to_path_buf(),
    ));

    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/offsets")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value =
        serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert!(body["content"].is_null());

    let payload = r#"{"content":"{\"schemaVersion\":1,\"activeMachineId\":null,\"machines\":[]}"}"#;
    let res = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri("/api/offsets")
                .header("content-type", "application/json")
                .body(Body::from(payload))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::NO_CONTENT);

    let res = app
        .oneshot(
            Request::builder()
                .uri("/api/offsets")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value =
        serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(
        body["content"],
        r#"{"schemaVersion":1,"activeMachineId":null,"machines":[]}"#
    );
}

#[tokio::test]
async fn web_ui_toggle_controls_root_route() {
    let tmp = tempfile::tempdir().unwrap();
    std::fs::write(
        tmp.path().join("index.html"),
        "<html><body>DymoCraft</body></html>",
    )
    .unwrap();

    let enabled_app = build_router(&test_config(
        true,
        tmp.path().to_path_buf(),
        tmp.path().to_path_buf(),
    ));
    let res = enabled_app
        .oneshot(Request::builder().uri("/").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let text =
        String::from_utf8(res.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap();
    assert!(text.contains("DymoCraft"));

    let disabled_app = build_router(&test_config(
        false,
        tmp.path().to_path_buf(),
        tmp.path().to_path_buf(),
    ));
    let res = disabled_app
        .oneshot(Request::builder().uri("/").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value =
        serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["webUiEnabled"], false);
}
