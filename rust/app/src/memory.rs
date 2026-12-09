//! The state seam for the remote server.
//!
//! Wave 0 seeds it to the recording (ADR-009) so the HTTP surface can be replayed
//! before the store/agent waves exist. Later waves replace `MemoryCore` with the
//! real `Store` and agent runner behind the same methods; the HTTP layer does not
//! change.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};

use serde_json::{Value, json};
use tokio::sync::broadcast;

use crate::core::{now_ms, phone_session};

pub const VERSION: &str = "1.0.0";

pub struct MemoryCore {
    sessions: Mutex<Vec<Value>>,
    tokens: Mutex<HashMap<String, String>>,
    auto_accept: AtomicBool,
    events: broadcast::Sender<Value>,
    code: String,
}

/// A poisoned lock still holds good data: the values are plain JSON, so take them
/// back rather than dropping the write on the floor.
fn lock<T>(guard: &Mutex<T>) -> MutexGuard<'_, T> {
    guard
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn fixture_root() -> String {
    let manifest = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    manifest
        .parent()
        .map(|rust| rust.join("record").join("fixture"))
        .unwrap_or_else(|| std::path::PathBuf::from("rust/record/fixture"))
        .display()
        .to_string()
}

fn project() -> Value {
    json!({
        "id": "proj-record",
        "name": "sample",
        "path": fixture_root(),
        "color": "violet",
        "createdAt": 1_700_000_000_000i64,
    })
}

fn seed_sessions() -> Vec<Value> {
    let root = fixture_root();
    let mut sessions = vec![json!({
        "id": "sess-record",
        "title": "Recorded session",
        "projectId": "proj-record",
        "projectPath": root,
        "createdAt": 1_700_000_000_000i64,
        "updatedAt": 1_700_000_005_000i64,
        "messages": [
            { "id": "msg-1", "role": "user", "blocks": [{ "kind": "text", "text": "hello" }], "createdAt": 1_700_000_001_000i64 },
            {
                "id": "msg-2",
                "role": "assistant",
                "blocks": [{ "kind": "text", "text": "hi" }],
                "createdAt": 1_700_000_002_000i64,
                "usage": { "prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2 },
                "durationMs": 100,
            }
        ],
        "transcript": [
            { "role": "user", "content": "hello" },
            { "role": "assistant", "content": "hi" }
        ],
        "todos": [{ "content": "port", "status": "pending" }],
        "model": "gpt-4o-mini",
    })];
    for (id, title, updated) in [
        ("sess-busy", "Busy session", 1_700_000_004_000i64),
        ("sess-message", "New session", 1_700_000_003_000i64),
        ("sess-delete", "Delete me", 1_700_000_002_000i64),
    ] {
        sessions.push(json!({
            "id": id,
            "title": title,
            "projectId": "proj-record",
            "projectPath": root,
            "createdAt": 1_700_000_000_000i64,
            "updatedAt": updated,
            "messages": [],
            "transcript": [],
            "todos": [],
            "model": "gpt-4o-mini",
        }));
    }
    sessions
}

impl MemoryCore {
    pub fn new() -> Self {
        let code = std::env::var("GC_PAIR_CODE").unwrap_or_else(|_| "RECORD01".to_string());
        let mut tokens = HashMap::new();
        let token = std::env::var("GC_TOKEN").unwrap_or_else(|_| "record-token-0001".to_string());
        tokens.insert(token, "record".to_string());
        let (events, _) = broadcast::channel(64);
        Self {
            sessions: Mutex::new(seed_sessions()),
            tokens: Mutex::new(tokens),
            auto_accept: AtomicBool::new(false),
            events,
            code,
        }
    }

    /// One live channel per phone, as the original's `this.clients` set.
    pub fn subscribe(&self) -> broadcast::Receiver<Value> {
        self.events.subscribe()
    }

    /// `broadcast` in the original. Nobody listening is not an error.
    pub fn broadcast(&self, payload: Value) {
        let _ = self.events.send(payload);
    }

    pub fn code(&self) -> &str {
        &self.code
    }

    pub fn issue_token(&self, token: String, name: String) {
        lock(&self.tokens).insert(token, name);
    }

    pub fn has_token(&self, token: &str) -> bool {
        lock(&self.tokens).contains_key(token)
    }

    pub fn settings(&self) -> Value {
        json!({
            "remote": { "enabled": true, "port": 4317 },
            "autoAccept": self.auto_accept(),
            "provider": {
                "id": "openai",
                "label": "OpenAI",
                "baseUrl": "https://api.openai.com/v1",
                "model": "gpt-4o-mini",
                "apiKeyEnc": "enc:recorded",
            },
        })
    }

    pub fn projects(&self) -> Vec<Value> {
        vec![project()]
    }

    pub fn sessions(&self) -> Vec<Value> {
        lock(&self.sessions).clone()
    }

    pub fn session(&self, id: &str) -> Option<Value> {
        lock(&self.sessions)
            .iter()
            .find(|session| session.get("id").and_then(Value::as_str) == Some(id))
            .cloned()
    }

    pub fn save_session(&self, session: Value) {
        let mut sessions = lock(&self.sessions);
        let id = session
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        match sessions
            .iter()
            .position(|item| item.get("id").and_then(Value::as_str) == Some(id.as_str()))
        {
            Some(index) => sessions[index] = session,
            None => sessions.insert(0, session),
        }
    }

    pub fn delete_session(&self, id: &str) {
        lock(&self.sessions)
            .retain(|session| session.get("id").and_then(Value::as_str) != Some(id));
        self.broadcast(json!({ "kind": "sessions" }));
    }

    /// Read, change and store one session under a single lock, so two callers
    /// cannot build their next version from the same old one and lose a write —
    /// or bring back a session that was deleted in between.
    pub fn change_session(&self, id: &str, change: impl FnOnce(Value) -> Value) -> Option<Value> {
        let mut sessions = lock(&self.sessions);
        let index = sessions
            .iter()
            .position(|session| session.get("id").and_then(Value::as_str) == Some(id))?;
        let next = change(sessions[index].clone());
        sessions[index] = next.clone();
        Some(next)
    }

    pub fn is_running(&self, id: &str) -> bool {
        // The recorder's core treats exactly one session as busy.
        id == "sess-busy"
    }

    pub fn provider_ready(&self) -> bool {
        true
    }

    pub fn auto_accept(&self) -> bool {
        self.auto_accept.load(Ordering::Relaxed)
    }

    pub fn set_auto_accept(&self, value: bool) {
        self.auto_accept.store(value, Ordering::Relaxed);
    }

    pub fn respond(&self, _id: &str, _decision: &str) {}

    pub fn stop_agent(&self, _id: &str) {}

    /// Wave 2 hands this to the agent runner; wave 0 records that a run started.
    pub fn start_agent(&self, _session_id: &str, _session: Value) {}

    /// `notifySession` in the original: push the compact session to every phone.
    pub fn on_session(&self, session: Value) {
        self.broadcast(json!({ "kind": "session", "session": phone_session(&session) }));
    }

    pub fn new_message_id(&self) -> String {
        uuid::Uuid::new_v4().to_string()
    }

    pub fn new_session(&self, project_id: &str) -> Option<Value> {
        let projects = self.projects();
        let project = projects
            .iter()
            .find(|project| project.get("id").and_then(Value::as_str) == Some(project_id))
            .or_else(|| projects.first())?;
        let session = json!({
            "id": self.new_message_id(),
            "title": "New session",
            "projectId": project.get("id").cloned().unwrap_or(Value::Null),
            "projectPath": project.get("path").cloned().unwrap_or(Value::Null),
            "createdAt": now_ms(),
            "updatedAt": now_ms(),
            "messages": [],
            "transcript": [],
            "todos": [],
            "model": self
                .settings()
                .get("provider")
                .and_then(|provider| provider.get("model"))
                .cloned()
                .unwrap_or(Value::Null),
        });
        self.save_session(session.clone());
        self.broadcast(json!({ "kind": "sessions" }));
        self.on_session(session.clone());
        Some(session)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_changes_to_one_session_both_survive() {
        let core = MemoryCore::new();
        for text in ["one", "two"] {
            core.change_session("sess-record", |mut session| {
                session["messages"]
                    .as_array_mut()
                    .expect("messages")
                    .push(json!({ "text": text }));
                session
            })
            .expect("the session exists");
        }
        let stored = core.session("sess-record").expect("the session exists");
        let texts: Vec<&str> = stored["messages"]
            .as_array()
            .expect("messages")
            .iter()
            .filter_map(|message| message["text"].as_str())
            .collect();
        assert_eq!(texts, vec!["one", "two"]);
    }

    #[test]
    fn changing_a_deleted_session_does_not_bring_it_back() {
        let core = MemoryCore::new();
        core.delete_session("sess-delete");
        assert!(
            core.change_session("sess-delete", |_| json!({ "id": "sess-delete" }))
                .is_none()
        );
        assert!(core.session("sess-delete").is_none());
    }

    #[tokio::test]
    async fn a_phone_listening_sees_the_session_it_was_sent() {
        let core = MemoryCore::new();
        let mut events = core.subscribe();
        let session = core.session("sess-record").expect("the session exists");
        core.on_session(session);

        let payload = events.recv().await.expect("one payload");
        assert_eq!(payload["kind"], "session");
        assert_eq!(payload["session"]["id"], "sess-record");
        // The compact shape: the phone never gets keys it does not use.
        assert!(payload["session"].get("transcript").is_none());
    }

    #[tokio::test]
    async fn a_phone_listening_sees_a_deleted_session_list() {
        let core = MemoryCore::new();
        let mut events = core.subscribe();
        core.delete_session("sess-delete");
        assert_eq!(
            events.recv().await.expect("one payload")["kind"],
            "sessions"
        );
    }
}
