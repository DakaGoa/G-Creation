//! Shared shapes for the remote server: the session projection the phone sees and
//! the small string helpers the original uses (`phoneSession`, `titleFrom`).

use serde_json::{Map, Value};

/// JS `String.prototype.trim` plus `\s+` — the ECMAScript set (includes U+FEFF,
/// excludes U+0085), not Rust's `char::is_whitespace`.
pub fn is_js_space(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'
            ..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202F}'
                | '\u{205F}'
                | '\u{3000}'
                | '\u{FEFF}'
    )
}

pub fn js_trim(text: &str) -> &str {
    text.trim_matches(is_js_space)
}

pub fn collapse_space(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_space = false;
    for c in text.chars() {
        if is_js_space(c) {
            if !in_space {
                out.push(' ');
                in_space = true;
            }
        } else {
            out.push(c);
            in_space = false;
        }
    }
    out
}

/// `titleFrom` in the original: collapse whitespace, keep 52 UTF-16 units, else
/// 49 units + an ellipsis.
pub fn title_from(text: &str) -> String {
    let clean = collapse_space(text).trim().to_string();
    if clean.is_empty() {
        return "New session".to_string();
    }
    let units: Vec<u16> = clean.encode_utf16().collect();
    if units.len() <= 52 {
        return clean;
    }
    let head = String::from_utf16_lossy(&units[..49]);
    format!("{}…", head.trim_end_matches(is_js_space))
}

fn put(map: &mut Map<String, Value>, key: &str, value: Value) {
    map.insert(key.to_string(), value);
}

fn array_of(value: Option<&Value>) -> Value {
    match value {
        Some(Value::Array(items)) => Value::Array(items.clone()),
        _ => Value::Array(Vec::new()),
    }
}

/// `phoneSession`: the compact shape sent to the phone.
pub fn phone_session(session: &Value) -> Value {
    let mut out = Map::new();
    put(
        &mut out,
        "id",
        session.get("id").cloned().unwrap_or(Value::Null),
    );
    put(
        &mut out,
        "title",
        session.get("title").cloned().unwrap_or(Value::Null),
    );
    put(
        &mut out,
        "projectId",
        session.get("projectId").cloned().unwrap_or(Value::Null),
    );
    put(
        &mut out,
        "projectPath",
        session.get("projectPath").cloned().unwrap_or(Value::Null),
    );
    put(
        &mut out,
        "createdAt",
        session.get("createdAt").cloned().unwrap_or(Value::Null),
    );
    put(
        &mut out,
        "updatedAt",
        session.get("updatedAt").cloned().unwrap_or(Value::Null),
    );
    put(
        &mut out,
        "pinned",
        Value::Bool(
            session
                .get("pinned")
                .and_then(Value::as_bool)
                .unwrap_or(false),
        ),
    );
    put(
        &mut out,
        "model",
        match session.get("model") {
            Some(Value::String(model)) if !model.is_empty() => Value::String(model.clone()),
            _ => Value::String(String::new()),
        },
    );
    put(&mut out, "todos", array_of(session.get("todos")));

    let messages = session
        .get("messages")
        .and_then(Value::as_array)
        .map(|items| items.iter().map(phone_message).collect())
        .unwrap_or_default();
    put(&mut out, "messages", Value::Array(messages));
    Value::Object(out)
}

fn phone_message(message: &Value) -> Value {
    let mut out = Map::new();
    put(
        &mut out,
        "id",
        message.get("id").cloned().unwrap_or(Value::Null),
    );
    put(
        &mut out,
        "role",
        message.get("role").cloned().unwrap_or(Value::Null),
    );
    put(&mut out, "blocks", array_of(message.get("blocks")));
    put(
        &mut out,
        "createdAt",
        message.get("createdAt").cloned().unwrap_or(Value::Null),
    );
    for key in ["usage", "route", "durationMs", "error"] {
        if let Some(value) = message.get(key)
            && !value.is_null()
        {
            put(&mut out, key, value.clone());
        }
    }
    Value::Object(out)
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn js_trim_follows_ecmascript_not_rust() {
        // U+0085 is whitespace to Rust and not to JavaScript; U+FEFF the other way.
        assert_eq!(js_trim("\u{85}hi\u{85}"), "\u{85}hi\u{85}");
        assert_eq!(js_trim("\u{feff}hi\u{feff}"), "hi");
        assert_eq!(js_trim("\u{a0}hi\u{3000}"), "hi");
    }

    #[test]
    fn collapse_space_runs_into_one_ascii_space() {
        assert_eq!(collapse_space("  a \n\t b  "), " a b ");
        assert_eq!(collapse_space("a\u{a0}\u{2028}b"), "a b");
    }

    #[test]
    fn title_keeps_52_units_and_cuts_53() {
        let fits = "a".repeat(52);
        assert_eq!(title_from(&fits), fits);

        let long = "a".repeat(53);
        assert_eq!(title_from(&long), format!("{}…", "a".repeat(49)));
    }

    #[test]
    fn title_counts_utf16_units_not_chars() {
        // 26 emoji are 26 chars but 52 UTF-16 units, so the title is kept whole.
        let emoji = "😀".repeat(26);
        assert_eq!(emoji.chars().count(), 26);
        assert_eq!(title_from(&emoji), emoji);
    }

    #[test]
    fn title_falls_back_when_there_is_nothing_to_show() {
        assert_eq!(title_from("   \n\t "), "New session");
    }

    #[test]
    fn phone_session_drops_unknown_keys_and_keeps_usage() {
        let session = serde_json::json!({
            "id": "s1",
            "title": "t",
            "model": "",
            "secret": "must not reach the phone",
            "messages": [{
                "id": "m1",
                "role": "assistant",
                "blocks": [{ "kind": "text", "text": "hi" }],
                "usage": { "total_tokens": 2 },
                "durationMs": 5,
                "internal": "dropped",
            }],
        });
        let out = phone_session(&session);
        assert!(out.get("secret").is_none());
        assert_eq!(out["model"], "");
        let message = &out["messages"][0];
        assert!(message.get("internal").is_none());
        assert_eq!(message["usage"]["total_tokens"], 2);
        assert_eq!(message["durationMs"], 5);
    }
}
