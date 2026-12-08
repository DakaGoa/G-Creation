//! The remote HTTP surface, ported from `electron/remote.js`.
//!
//! Everything is handled by one fallback handler so the original's route order,
//! percent-decoded session ids and static-file fallback are reproduced exactly
//! (axum's typed routes would decode and normalise paths differently).

use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Router;
use serde_json::{json, Map, Value};

use crate::assets;
use crate::core::{js_trim, phone_session, title_from};
use crate::memory::{MemoryCore, VERSION};

const MAX_BODY: usize = 512 * 1024;

pub fn router(core: Arc<MemoryCore>) -> Router {
    Router::new().fallback(handle).with_state(core)
}

struct HttpError {
    status: StatusCode,
    message: String,
}

impl HttpError {
    fn new(status: u16, message: impl Into<String>) -> Self {
        Self {
            status: StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
            message: message.into(),
        }
    }
}

async fn handle(State(core): State<Arc<MemoryCore>>, req: Request) -> Response {
    match route(core, req).await {
        Ok(response) => response,
        Err(error) => send_json(error.status, &json!({ "error": error.message })),
    }
}

fn send_json(status: StatusCode, body: &Value) -> Response {
    let payload = serde_json::to_vec(body).unwrap_or_else(|_| b"{}".to_vec());
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json; charset=utf-8")
        .header(header::CONTENT_LENGTH, payload.len().to_string())
        .header(header::CACHE_CONTROL, "no-store")
        .header("X-Content-Type-Options", "nosniff")
        .body(Body::from(payload))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn send_bytes(status: StatusCode, mime: &str, cache: &str, bytes: &'static [u8]) -> Response {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CONTENT_LENGTH, bytes.len().to_string())
        .header(header::CACHE_CONTROL, cache)
        .header("X-Content-Type-Options", "nosniff")
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn bearer(headers: &HeaderMap) -> String {
    let value = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    value.strip_prefix("Bearer ").unwrap_or("").to_string()
}

fn query_param(query: &str, name: &str) -> String {
    for pair in query.split('&') {
        let mut parts = pair.splitn(2, '=');
        let key = parts.next().unwrap_or("");
        if key != name {
            continue;
        }
        let raw = parts.next().unwrap_or("");
        return percent_decode(raw).unwrap_or_default();
    }
    String::new()
}

fn percent_decode(value: &str) -> Option<String> {
    percent_encoding::percent_decode_str(value)
        .decode_utf8()
        .ok()
        .map(|decoded| decoded.into_owned())
}

fn authorised(core: &MemoryCore, headers: &HeaderMap, query: &str) -> bool {
    let mut token = bearer(headers);
    if token.is_empty() {
        token = query_param(query, "t");
    }
    !token.is_empty() && core.has_token(&token)
}

async fn read_json(body: Body) -> Result<Value, HttpError> {
    let bytes = axum::body::to_bytes(body, MAX_BODY)
        .await
        .map_err(|_| HttpError::new(413, "Message too large"))?;
    if bytes.is_empty() {
        return Ok(Value::Object(Map::new()));
    }
    Ok(serde_json::from_slice(&bytes).unwrap_or_else(|_| Value::Object(Map::new())))
}

fn string_field(body: &Value, key: &str) -> String {
    body.get(key)
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string()
}

async fn route(core: Arc<MemoryCore>, req: Request) -> Result<Response, HttpError> {
    let (parts, body) = req.into_parts();
    let method = parts.method.clone();
    let path = parts.uri.path().to_string();
    let query = parts.uri.query().unwrap_or("").to_string();
    let headers = parts.headers.clone();

    if method == Method::GET && path == "/api/health" {
        return Ok(send_json(
            StatusCode::OK,
            &json!({ "ok": true, "app": "G-Creation", "version": VERSION }),
        ));
    }

    if method == Method::POST && path == "/api/pair" {
        let payload = read_json(body).await?;
        let supplied = string_field(&payload, "code")
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        if supplied.is_empty() || supplied != core.code() {
            return Ok(send_json(
                StatusCode::UNAUTHORIZED,
                &json!({ "error": "That pairing code is not right." }),
            ));
        }
        let token = random_hex(24);
        let name = headers
            .get(header::USER_AGENT)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("Phone")
            .chars()
            .take(120)
            .collect::<String>();
        core.issue_token(token.clone(), name);
        return Ok(send_json(
            StatusCode::OK,
            &json!({ "token": token, "app": "G-Creation", "version": VERSION }),
        ));
    }

    if method == Method::GET && path == "/api/events" {
        if !authorised(&core, &headers, &query) {
            return Ok(send_json(
                StatusCode::UNAUTHORIZED,
                &json!({ "error": "Not paired" }),
            ));
        }
        return Ok(sse_response(&core));
    }

    if path.starts_with("/api/") && !authorised(&core, &headers, &query) {
        return Ok(send_json(
            StatusCode::UNAUTHORIZED,
            &json!({ "error": "Not paired" }),
        ));
    }

    if method == Method::GET && path == "/api/bootstrap" {
        let settings = core.settings();
        let projects = core
            .projects()
            .into_iter()
            .map(|project| {
                json!({
                    "id": project.get("id").cloned().unwrap_or(Value::Null),
                    "name": project.get("name").cloned().unwrap_or(Value::Null),
                    "path": project.get("path").cloned().unwrap_or(Value::Null),
                })
            })
            .collect::<Vec<_>>();
        let mut sessions = core.sessions();
        sessions.sort_by_key(|session| {
            std::cmp::Reverse(
                session
                    .get("updatedAt")
                    .and_then(Value::as_i64)
                    .unwrap_or(0),
            )
        });
        let sessions = sessions
            .into_iter()
            .map(|session| {
                let id = session.get("id").and_then(Value::as_str).unwrap_or("");
                json!({
                    "id": session.get("id").cloned().unwrap_or(Value::Null),
                    "title": session.get("title").cloned().unwrap_or(Value::Null),
                    "projectId": session.get("projectId").cloned().unwrap_or(Value::Null),
                    "projectPath": session.get("projectPath").cloned().unwrap_or(Value::Null),
                    "updatedAt": session.get("updatedAt").cloned().unwrap_or(Value::Null),
                    "pinned": session.get("pinned").and_then(Value::as_bool).unwrap_or(false),
                    "running": core.is_running(id),
                    "messageCount": session
                        .get("messages")
                        .and_then(Value::as_array)
                        .map(|messages| messages.len())
                        .unwrap_or(0),
                })
            })
            .collect::<Vec<_>>();
        let provider = settings.get("provider").cloned().unwrap_or(Value::Null);
        let mut out = Map::new();
        out.insert("projects".to_string(), Value::Array(projects));
        out.insert("sessions".to_string(), Value::Array(sessions));
        out.insert(
            "provider".to_string(),
            json!({
                "label": provider.get("label").and_then(Value::as_str).unwrap_or(""),
                "model": provider.get("model").and_then(Value::as_str).unwrap_or(""),
                "ready": core.provider_ready(),
            }),
        );
        out.insert(
            "autoAccept".to_string(),
            Value::Bool(
                settings
                    .get("autoAccept")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
            ),
        );
        out.insert("version".to_string(), Value::String(VERSION.to_string()));
        return Ok(send_json(StatusCode::OK, &Value::Object(out)));
    }

    if method == Method::GET && path.starts_with("/api/session/") {
        let id = percent_decode(&path["/api/session/".len()..]).unwrap_or_default();
        let Some(session) = core.session(&id) else {
            return Ok(send_json(
                StatusCode::NOT_FOUND,
                &json!({ "error": "That session no longer exists." }),
            ));
        };
        return Ok(send_json(
            StatusCode::OK,
            &json!({ "session": phone_session(&session), "running": core.is_running(&id) }),
        ));
    }

    if method == Method::POST && path == "/api/session" {
        let payload = read_json(body).await?;
        let project_id = string_field(&payload, "projectId");
        let Some(session) = core.new_session(&project_id) else {
            return Ok(send_json(
                StatusCode::BAD_REQUEST,
                &json!({ "error": "Add a project on the desktop first." }),
            ));
        };
        return Ok(send_json(
            StatusCode::OK,
            &json!({ "session": phone_session(&session) }),
        ));
    }

    if method == Method::DELETE && path.starts_with("/api/session/") {
        let id = percent_decode(&path["/api/session/".len()..]).unwrap_or_default();
        core.delete_session(&id);
        return Ok(send_json(StatusCode::OK, &json!({ "ok": true })));
    }

    if method == Method::POST && path == "/api/message" {
        let payload = read_json(body).await?;
        let session_id = string_field(&payload, "sessionId");
        let text = string_field(&payload, "text");
        let session = send_message(&core, &session_id, &text).await?;
        return Ok(send_json(
            StatusCode::OK,
            &json!({ "ok": true, "session": session }),
        ));
    }

    if method == Method::POST && path == "/api/respond" {
        let payload = read_json(body).await?;
        let decision = string_field(&payload, "decision");
        let decision = if ["allow", "always", "deny"].contains(&decision.as_str()) {
            decision
        } else {
            "deny".to_string()
        };
        let id = string_field(&payload, "id");
        core.respond(&id, &decision);
        if decision == "always" {
            core.set_auto_accept(true);
        }
        return Ok(send_json(StatusCode::OK, &json!({ "ok": true })));
    }

    if method == Method::POST && path == "/api/stop" {
        let payload = read_json(body).await?;
        let id = string_field(&payload, "sessionId");
        core.stop_agent(&id);
        core.broadcast(json!({ "kind": "running", "sessionId": id, "running": false }));
        return Ok(send_json(StatusCode::OK, &json!({ "ok": true })));
    }

    if method == Method::GET && path == "/api/projects" {
        let projects = core
            .projects()
            .into_iter()
            .map(|project| {
                json!({
                    "id": project.get("id").cloned().unwrap_or(Value::Null),
                    "name": project.get("name").cloned().unwrap_or(Value::Null),
                    "path": project.get("path").cloned().unwrap_or(Value::Null),
                })
            })
            .collect::<Vec<_>>();
        return Ok(send_json(
            StatusCode::OK,
            &json!({ "projects": projects }),
        ));
    }

    if path.starts_with("/api/") {
        return Ok(send_json(
            StatusCode::NOT_FOUND,
            &json!({ "error": "Unknown endpoint" }),
        ));
    }

    if method != Method::GET {
        return Ok(send_json(
            StatusCode::METHOD_NOT_ALLOWED,
            &json!({ "error": "Method not allowed" }),
        ));
    }

    Ok(serve_static(&path))
}

enum MessageError {
    Status(StatusCode, &'static str),
}

impl From<MessageError> for HttpError {
    fn from(error: MessageError) -> Self {
        match error {
            MessageError::Status(status, message) => HttpError::new(status.as_u16(), message),
        }
    }
}

async fn send_message(
    core: &MemoryCore,
    session_id: &str,
    text: &str,
) -> Result<Value, HttpError> {
    if core.session(session_id).is_none() {
        return Err(MessageError::Status(
            StatusCode::NOT_FOUND,
            "That session no longer exists.",
        )
        .into());
    }
    let trimmed = js_trim(text).to_string();
    if trimmed.is_empty() {
        return Err(MessageError::Status(StatusCode::BAD_REQUEST, "Write a message first.").into());
    }
    if core.is_running(session_id) {
        return Err(MessageError::Status(
            StatusCode::CONFLICT,
            "The agent is still working on this session.",
        )
        .into());
    }
    if !core.provider_ready() {
        return Err(MessageError::Status(
            StatusCode::CONFLICT,
            "Add a model provider key in Settings → Models on the desktop.",
        )
        .into());
    }

    let now = crate::core::now_ms();
    let user_message = json!({
        "id": core.new_message_id(),
        "role": "user",
        "blocks": [{ "kind": "text", "text": trimmed }],
        "createdAt": now,
    });
    let assistant = json!({
        "id": core.new_message_id(),
        "role": "assistant",
        "blocks": [],
        "createdAt": now,
    });

    // Append under one lock, so two phones sending at once cannot lose a message
    // and a session deleted in between stays deleted.
    let Some(next) = core.change_session(session_id, |session| {
        let mut messages = session
            .get("messages")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let title = messages.is_empty().then(|| title_from(&trimmed));
        messages.push(user_message);
        messages.push(assistant);

        let mut transcript = session
            .get("transcript")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        transcript.push(json!({ "role": "user", "content": trimmed }));

        let mut next = session;
        if let Some(title) = title {
            next["title"] = Value::String(title);
        }
        next["messages"] = Value::Array(messages);
        next["transcript"] = Value::Array(transcript);
        next["updatedAt"] = Value::Number(now.into());
        next
    }) else {
        return Err(MessageError::Status(
            StatusCode::NOT_FOUND,
            "That session no longer exists.",
        )
        .into());
    };

    core.on_session(next.clone());
    core.start_agent(session_id, next.clone());
    // No agent runs yet, so `is_running` is the truth. Without this the phone
    // stays in the "working" state it set before sending, with a stop button and
    // no way to send again.
    core.broadcast(json!({
        "kind": "running",
        "sessionId": session_id,
        "running": core.is_running(session_id),
    }));
    Ok(phone_session(&next))
}

fn serve_static(path: &str) -> Response {
    let clean = if path == "/" {
        "index.html".to_string()
    } else {
        path.trim_start_matches('/').to_string()
    };
    if clean.contains("..") {
        return send_json(StatusCode::BAD_REQUEST, &json!({ "error": "Bad path" }));
    }
    let Some((kind, bytes)) = assets::get(&clean) else {
        let extension = assets::extension_of(&clean);
        if !extension.is_empty() {
            return send_json(StatusCode::NOT_FOUND, &json!({ "error": "Not found" }));
        }
        let Some((kind, bytes)) = assets::get("index.html") else {
            return send_json(
                StatusCode::NOT_FOUND,
                &json!({ "error": "Mobile app is missing" }),
            );
        };
        return send_bytes(StatusCode::OK, assets::mime_for(kind), "no-store", bytes);
    };
    let cache = if kind == "html" {
        "no-store"
    } else {
        "public, max-age=60"
    };
    send_bytes(StatusCode::OK, assets::mime_for(kind), cache, bytes)
}

fn sse_response(core: &MemoryCore) -> Response {
    use axum::response::sse::{Event, KeepAlive, Sse};
    use tokio_stream::wrappers::BroadcastStream;
    use tokio_stream::StreamExt;

    let ready = tokio_stream::once(Ok::<_, std::convert::Infallible>(
        Event::default()
            .retry(std::time::Duration::from_secs(2))
            .data(json!({ "kind": "ready", "version": VERSION }).to_string()),
    ));
    // A phone that falls behind skips the payloads it missed; the next snapshot
    // puts it right, exactly as the original's `broadcast` drops a dead client.
    let events = BroadcastStream::new(core.subscribe()).filter_map(|payload| {
        payload.ok().map(|value| {
            Ok::<_, std::convert::Infallible>(Event::default().data(value.to_string()))
        })
    });
    // `retry: 2000` on the ready event and `: ping` every 25s, as the original writes them.
    Sse::new(ready.chain(events))
        .keep_alive(
            KeepAlive::new()
                .interval(std::time::Duration::from_secs(25))
                .text("ping"),
        )
        .into_response()
}

/// A UUID is 32 hex characters, so two of them cover any token the original's
/// `crypto.randomBytes(bytes).toString("hex")` could produce.
fn random_hex(bytes: usize) -> String {
    let hex = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    hex.get(..bytes * 2).unwrap_or(hex.as_str()).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_is_the_requested_length_of_hex() {
        let token = random_hex(24);
        assert_eq!(token.len(), 48);
        assert!(token.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn tokens_do_not_repeat() {
        assert_ne!(random_hex(24), random_hex(24));
    }

    #[test]
    fn query_takes_the_first_match_and_decodes_it() {
        assert_eq!(query_param("a=1&t=abc&t=def", "t"), "abc");
        assert_eq!(query_param("t=%E2%9C%93", "t"), "✓");
        assert_eq!(query_param("x=1", "t"), "");
        assert_eq!(query_param("t", "t"), "");
    }

    #[test]
    fn bearer_needs_the_prefix() {
        let mut headers = HeaderMap::new();
        headers.insert(header::AUTHORIZATION, "Bearer abc".parse().unwrap());
        assert_eq!(bearer(&headers), "abc");
        headers.insert(header::AUTHORIZATION, "Basic abc".parse().unwrap());
        assert_eq!(bearer(&headers), "");
    }
}
