//! JS bindings for `electron/`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use napi_derive::napi;

pub mod js;
pub mod port;
pub mod wire;

#[allow(unused_imports)]
use serde_json::Value;
pub mod utf16;

fn panic_message(payload: &(dyn std::any::Any + Send)) -> String {
    payload
        .downcast_ref::<&str>()
        .map(|s| (*s).to_string())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic".into())
}

#[allow(dead_code)]
fn run<T>(f: impl FnOnce() -> Result<T, String>) -> napi::Result<T> {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
        Ok(result) => result.map_err(napi::Error::from_reason),
        Err(payload) => Err(napi::Error::from_reason(format!(
            "Rust panic: {}",
            panic_message(&*payload)
        ))),
    }
}

#[allow(dead_code)]
async fn run_async<T>(f: impl std::future::Future<Output = Result<T, String>>) -> napi::Result<T> {
    use futures::FutureExt as _;
    match std::panic::AssertUnwindSafe(f).catch_unwind().await {
        Ok(result) => result.map_err(napi::Error::from_reason),
        Err(payload) => Err(napi::Error::from_reason(format!(
            "Rust panic: {}",
            panic_message(&*payload)
        ))),
    }
}

/// `runAgent`.
#[napi(js_name = "runAgent")]
pub async fn run_agent(arg0: String) -> napi::Result<String> {
    run_async(async move {
        let arg0 = crate::js::from_json(&arg0)?;
        let out = port::run_agent(arg0).await?;
        crate::js::to_json(&out)
    })
    .await
}

/// `cliToken`.
#[napi(js_name = "cliToken")]
pub fn cli_token() -> napi::Result<String> {
    run(move || {
        let out = port::cli_token()?;
        crate::js::to_json(&out)
    })
}

/// `account`.
#[napi(js_name = "account")]
pub async fn account(token: String) -> napi::Result<String> {
    run_async(async move {
        let token = crate::js::from_json(&token)?;
        let out = port::account(token).await?;
        crate::js::to_json(&out)
    })
    .await
}

/// `repositories`.
#[napi(js_name = "repositories")]
pub async fn repositories(token: String, query: Option<String>) -> napi::Result<String> {
    run_async(async move {
        let token = crate::js::from_json(&token)?;
        let out = port::repositories(token, query).await?;
        crate::js::to_json(&out)
    })
    .await
}

/// `cloneRepo`.
#[napi(js_name = "cloneRepo")]
pub async fn clone_repo(
    token: String,
    full_name: String,
    dest_dir: String,
) -> napi::Result<String> {
    run_async(async move {
        let token = crate::js::from_json(&token)?;
        let full_name = crate::js::from_json(&full_name)?;
        let dest_dir = crate::js::from_json(&dest_dir)?;
        let out = port::clone_repo(token, full_name, dest_dir).await?;
        crate::js::to_json(&out)
    })
    .await
}

/// `remoteInfo`.
#[napi(js_name = "remoteInfo")]
pub async fn remote_info(root: String) -> napi::Result<String> {
    run_async(async move {
        let root = crate::js::from_json(&root)?;
        let out = port::remote_info(root).await?;
        crate::js::to_json(&out)
    })
    .await
}

/// `sync`.
#[napi(js_name = "sync")]
pub async fn sync(
    root: String,
    action: String,
    token: String,
    branch: String,
) -> napi::Result<String> {
    run_async(async move {
        let root = crate::js::from_json(&root)?;
        let action = crate::js::from_json(&action)?;
        let token = crate::js::from_json(&token)?;
        let branch = crate::js::from_json(&branch)?;
        let out = port::sync(root, action, token, branch).await?;
        crate::js::to_json(&out)
    })
    .await
}

/// `projectState`.
#[napi(js_name = "projectState")]
pub async fn project_state(root: String) -> napi::Result<String> {
    run_async(async move {
        let root = crate::js::from_json(&root)?;
        let out = port::project_state(root).await?;
        crate::js::to_json(&out)
    })
    .await
}

/// `parseSkillFile`.
#[napi(js_name = "parseSkillFile")]
pub fn parse_skill_file(text: String) -> napi::Result<String> {
    run(move || {
        let text = crate::js::from_json(&text)?;
        let out = port::parse_skill_file(text)?;
        crate::js::to_json(&out)
    })
}

/// `scan`.
#[napi(js_name = "scan")]
pub fn scan(arg0: String) -> napi::Result<String> {
    run(move || {
        let arg0 = crate::js::from_json(&arg0)?;
        let out = port::scan(arg0)?;
        crate::js::to_json(&out)
    })
}

/// `read`.
#[napi(js_name = "read")]
pub fn read(arg0: String) -> napi::Result<String> {
    run(move || {
        let arg0 = crate::js::from_json(&arg0)?;
        let out = port::read(arg0)?;
        crate::js::to_json(&out)
    })
}

/// `create`.
#[napi(js_name = "create")]
pub fn create(arg0: String) -> napi::Result<String> {
    run(move || {
        let arg0 = crate::js::from_json(&arg0)?;
        let out = port::create(arg0)?;
        crate::js::to_json(&out)
    })
}

/// `remove`.
#[napi(js_name = "remove")]
pub fn remove(arg0: String) -> napi::Result<String> {
    run(move || {
        let arg0 = crate::js::from_json(&arg0)?;
        let out = port::remove(arg0)?;
        crate::js::to_json(&out)
    })
}

/// `load`.
#[napi(js_name = "load")]
pub fn load() -> napi::Result<String> {
    run(move || {
        let out = port::load()?;
        crate::js::to_json(&out)
    })
}

/// `save`.
#[napi(js_name = "save")]
pub fn save() -> napi::Result<String> {
    run(move || {
        let out = port::save()?;
        crate::js::to_json(&out)
    })
}

/// `flush`.
#[napi(js_name = "flush")]
pub fn flush() -> napi::Result<String> {
    run(move || {
        let out = port::flush()?;
        crate::js::to_json(&out)
    })
}

/// `getState`.
#[napi(js_name = "getState")]
pub fn get_state() -> napi::Result<String> {
    run(move || {
        let out = port::get_state()?;
        crate::js::to_json(&out)
    })
}

/// `setSettings`.
#[napi(js_name = "setSettings")]
pub fn set_settings(patch: String) -> napi::Result<String> {
    run(move || {
        let patch = crate::js::from_json(&patch)?;
        let out = port::set_settings(patch)?;
        crate::js::to_json(&out)
    })
}

/// `setProjects`.
#[napi(js_name = "setProjects")]
pub fn set_projects(projects: String) -> napi::Result<String> {
    run(move || {
        let projects = crate::js::from_json(&projects)?;
        let out = port::set_projects(projects)?;
        crate::js::to_json(&out)
    })
}

/// `upsertSession`.
#[napi(js_name = "upsertSession")]
pub fn upsert_session(session: String) -> napi::Result<String> {
    run(move || {
        let session = crate::js::from_json(&session)?;
        let out = port::upsert_session(session)?;
        crate::js::to_json(&out)
    })
}

/// `removeSession`.
#[napi(js_name = "removeSession")]
pub fn remove_session(id: String) -> napi::Result<String> {
    run(move || {
        let id = crate::js::from_json(&id)?;
        let out = port::remove_session(id)?;
        crate::js::to_json(&out)
    })
}

/// `dataPath`.
#[napi(js_name = "dataPath")]
pub fn data_path() -> napi::Result<String> {
    run(move || {
        let out = port::data_path()?;
        crate::js::to_json(&out)
    })
}

/// `safePath`.
#[napi(js_name = "safePath")]
pub fn safe_path(root: String, rel: String) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let rel = crate::js::from_json(&rel)?;
        let out = port::safe_path(root, rel)?;
        crate::js::to_json(&out)
    })
}

/// `readFile`.
#[napi(js_name = "readFile")]
pub fn read_file(
    root: String,
    rel: String,
    offset: Option<f64>,
    limit: Option<f64>,
) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let rel = crate::js::from_json(&rel)?;
        let out = port::read_file(root, rel, offset, limit)?;
        crate::js::to_json(&out)
    })
}

/// `writeFile`.
#[napi(js_name = "writeFile")]
pub fn write_file(root: String, rel: String, content: String) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let rel = crate::js::from_json(&rel)?;
        let content = crate::js::from_json(&content)?;
        let out = port::write_file(root, rel, content)?;
        crate::js::to_json(&out)
    })
}

/// `editFile`.
#[napi(js_name = "editFile")]
pub fn edit_file(
    root: String,
    rel: String,
    old_string: String,
    new_string: String,
    replace_all: Option<bool>,
) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let rel = crate::js::from_json(&rel)?;
        let old_string = crate::js::from_json(&old_string)?;
        let new_string = crate::js::from_json(&new_string)?;
        let out = port::edit_file(root, rel, old_string, new_string, replace_all)?;
        crate::js::to_json(&out)
    })
}

/// `listDir`.
#[napi(js_name = "listDir")]
pub fn list_dir(root: String, rel: Option<String>) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let out = port::list_dir(root, rel)?;
        crate::js::to_json(&out)
    })
}

/// `tree`.
#[napi(js_name = "tree")]
pub fn tree(root: String, rel: Option<String>, depth: Option<f64>) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let out = port::tree(root, rel, depth)?;
        crate::js::to_json(&out)
    })
}

/// `glob`.
#[napi(js_name = "glob")]
pub fn glob(root: String, pattern: Option<String>, limit: Option<f64>) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let out = port::glob(root, pattern, limit)?;
        crate::js::to_json(&out)
    })
}

/// `grep`.
#[napi(js_name = "grep")]
pub fn grep(root: String, pattern: String, limit: Option<f64>) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let pattern = crate::js::from_json(&pattern)?;
        let out = port::grep(root, pattern, limit)?;
        crate::js::to_json(&out)
    })
}

/// `fetchUrl`.
#[napi(js_name = "fetchUrl")]
pub async fn fetch_url(root: String, url: String, max_chars: Option<f64>) -> napi::Result<String> {
    run_async(async move {
        let root = crate::js::from_json(&root)?;
        let url = crate::js::from_json(&url)?;
        let out = port::fetch_url(root, url, max_chars).await?;
        crate::js::to_json(&out)
    })
    .await
}

/// `killBackground`.
#[napi(js_name = "killBackground")]
pub fn kill_background() -> napi::Result<String> {
    run(move || {
        let out = port::kill_background()?;
        crate::js::to_json(&out)
    })
}

/// `runCommand`.
#[napi(js_name = "runCommand")]
pub fn run_command(
    root: String,
    command: String,
    timeout_or_options: Option<f64>,
    on_data_arg: String,
) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let command = crate::js::from_json(&command)?;
        let on_data_arg = crate::js::from_json(&on_data_arg)?;
        let out = port::run_command(root, command, timeout_or_options, on_data_arg)?;
        crate::js::to_json(&out)
    })
}

/// `clip`.
#[napi(js_name = "clip")]
pub fn clip(text: String) -> napi::Result<String> {
    run(move || {
        let text = crate::js::from_json(&text)?;
        let out = port::clip(text)?;
        crate::js::to_json(&out)
    })
}

/// `gitInfo`.
#[napi(js_name = "gitInfo")]
pub fn git_info(root: String) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let out = port::git_info(root)?;
        crate::js::to_json(&out)
    })
}

/// `gitDiff`.
#[napi(js_name = "gitDiff")]
pub fn git_diff(root: String, file: String) -> napi::Result<String> {
    run(move || {
        let root = crate::js::from_json(&root)?;
        let file = crate::js::from_json(&file)?;
        let out = port::git_diff(root, file)?;
        crate::js::to_json(&out)
    })
}

// ---- the binary wire ------------------------------------------------------------------------

type WireBuffers = (
    napi::bindgen_prelude::Uint8Array,
    napi::bindgen_prelude::Uint8Array,
    napi::bindgen_prelude::Uint32Array,
);

thread_local! {
    static WIRE: std::cell::RefCell<Option<WireBuffers>> = const { std::cell::RefCell::new(None) };
    static PENDING: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
    static SCRATCH: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// Registers the argument, result and argument-length buffers `index.cjs` uses.
#[napi(js_name = "rustAnythingWireInit")]
pub fn rust_anything_wire_init(
    input: napi::bindgen_prelude::Uint8Array,
    output: napi::bindgen_prelude::Uint8Array,
    len: napi::bindgen_prelude::Uint32Array,
) {
    WIRE.with(|w| *w.borrow_mut() = Some((input, output, len)));
}

/// Copies a result that did not fit into the (now larger) result buffer.
#[napi(js_name = "rustAnythingWireFlush")]
pub fn rust_anything_wire_flush() -> f64 {
    let bytes = PENDING.with(|p| std::mem::take(&mut *p.borrow_mut()));
    WIRE.with(|w| {
        let mut w = w.borrow_mut();
        let Some((_, output, _)) = w.as_mut() else {
            return -1.0;
        };
        // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
        let out = unsafe { output.as_mut() };
        let n = bytes.len().min(out.len());
        out[..n].copy_from_slice(&bytes[..n]);
        n as f64
    })
}

/// Reads the argument bytes (`wLen[0]` of them), runs `f`, and writes its result; a negative
/// return is the size of a result that did not fit, kept for `rustAnythingWireFlush`.
fn wire_io(
    f: impl FnOnce(&mut wire::Reader, &mut wire::Writer) -> Result<(), String>,
) -> napi::Result<f64> {
    WIRE.with(|cell| {
        let mut guard = cell.borrow_mut();
        let Some((input, output, len)) = guard.as_mut() else {
            return Err(napi::Error::from_reason(
                "rust-anything: the wire buffers are not registered",
            ));
        };
        let len = (len.first().copied().unwrap_or(0) as usize).min(input.len());
        let mut w = wire::Writer(SCRATCH.with(|s| std::mem::take(&mut *s.borrow_mut())));
        w.0.clear();
        let result = run(|| f(&mut wire::Reader::new(&input[..len]), &mut w));
        let keep = |w: wire::Writer| SCRATCH.with(|s| *s.borrow_mut() = w.0);
        match result {
            // A result of another shape than the TS type: JS runs the call through JSON.
            Err(e) if e.reason.starts_with(wire::MISMATCH) => {
                keep(w);
                return Ok(f64::NAN);
            }
            Err(e) => {
                keep(w);
                let mut m = wire::Writer::default();
                m.string16(&e.reason);
                // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
                let out = unsafe { output.as_mut() };
                if m.0.len() > out.len() {
                    return Err(e);
                }
                out[..m.0.len()].copy_from_slice(&m.0);
                return Ok(f64::INFINITY);
            }
            Ok(()) => {}
        }
        // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
        let out = unsafe { output.as_mut() };
        let n = w.0.len();
        if n > out.len() {
            PENDING.with(|p| *p.borrow_mut() = w.0);
            return Ok(-(n as f64));
        }
        out[..n].copy_from_slice(&w.0);
        keep(w);
        Ok(n as f64)
    })
}

static S_CLI_TOKEN_OUT: wire::Schema = wire::Schema::Dyn;

/// `cliToken` over the binary wire.
#[napi(js_name = "cliTokenWire")]
pub fn cli_token_wire() -> napi::Result<f64> {
    wire_io(|_r, w| {
        let out = &port::cli_token()?;
        wire::write_value(w, out, &S_CLI_TOKEN_OUT)?;
        Ok(())
    })
}

static S_PARSE_SKILL_FILE_0: wire::Schema = wire::Schema::Dyn;
static S_PARSE_SKILL_FILE_OUT: wire::Schema = wire::Schema::Dyn;

/// `parseSkillFile` over the binary wire.
#[napi(js_name = "parseSkillFileWire")]
pub fn parse_skill_file_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let text: serde_json::Value = wire::read_value(r, &S_PARSE_SKILL_FILE_0)?;
        let out = &port::parse_skill_file(text)?;
        wire::write_value(w, out, &S_PARSE_SKILL_FILE_OUT)?;
        Ok(())
    })
}

static S_SCAN_OUT: wire::Schema = wire::Schema::Dyn;

/// `scan` over the binary wire.
#[napi(js_name = "scanWire")]
pub fn scan_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let arg0: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::scan(arg0)?;
        wire::write_value(w, out, &S_SCAN_OUT)?;
        Ok(())
    })
}

static S_READ_OUT: wire::Schema = wire::Schema::Dyn;

/// `read` over the binary wire.
#[napi(js_name = "readWire")]
pub fn read_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let arg0: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::read(arg0)?;
        wire::write_value(w, out, &S_READ_OUT)?;
        Ok(())
    })
}

static S_CREATE_OUT: wire::Schema = wire::Schema::Dyn;

/// `create` over the binary wire.
#[napi(js_name = "createWire")]
pub fn create_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let arg0: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::create(arg0)?;
        wire::write_value(w, out, &S_CREATE_OUT)?;
        Ok(())
    })
}

static S_REMOVE_OUT: wire::Schema = wire::Schema::Dyn;

/// `remove` over the binary wire.
#[napi(js_name = "removeWire")]
pub fn remove_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let arg0: Option<serde_json::Value> = wire::read_dyn_opt(r)?;
        let out = &port::remove(arg0)?;
        wire::write_value(w, out, &S_REMOVE_OUT)?;
        Ok(())
    })
}

static S_LOAD_OUT: wire::Schema = wire::Schema::Dyn;

/// `load` over the binary wire.
#[napi(js_name = "loadWire")]
pub fn load_wire() -> napi::Result<f64> {
    wire_io(|_r, w| {
        let out = &port::load()?;
        wire::write_value(w, out, &S_LOAD_OUT)?;
        Ok(())
    })
}

static S_SAVE_OUT: wire::Schema = wire::Schema::Dyn;

/// `save` over the binary wire.
#[napi(js_name = "saveWire")]
pub fn save_wire() -> napi::Result<f64> {
    wire_io(|_r, w| {
        let out = &port::save()?;
        wire::write_value(w, out, &S_SAVE_OUT)?;
        Ok(())
    })
}

static S_FLUSH_OUT: wire::Schema = wire::Schema::Dyn;

/// `flush` over the binary wire.
#[napi(js_name = "flushWire")]
pub fn flush_wire() -> napi::Result<f64> {
    wire_io(|_r, w| {
        let out = &port::flush()?;
        wire::write_value(w, out, &S_FLUSH_OUT)?;
        Ok(())
    })
}

static S_GET_STATE_OUT: wire::Schema = wire::Schema::Dyn;

/// `getState` over the binary wire.
#[napi(js_name = "getStateWire")]
pub fn get_state_wire() -> napi::Result<f64> {
    wire_io(|_r, w| {
        let out = &port::get_state()?;
        wire::write_value(w, out, &S_GET_STATE_OUT)?;
        Ok(())
    })
}

static S_SET_SETTINGS_0: wire::Schema = wire::Schema::Dyn;
static S_SET_SETTINGS_OUT: wire::Schema = wire::Schema::Dyn;

/// `setSettings` over the binary wire.
#[napi(js_name = "setSettingsWire")]
pub fn set_settings_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let patch: serde_json::Value = wire::read_value(r, &S_SET_SETTINGS_0)?;
        let out = &port::set_settings(patch)?;
        wire::write_value(w, out, &S_SET_SETTINGS_OUT)?;
        Ok(())
    })
}

static S_SET_PROJECTS_0: wire::Schema = wire::Schema::Dyn;
static S_SET_PROJECTS_OUT: wire::Schema = wire::Schema::Dyn;

/// `setProjects` over the binary wire.
#[napi(js_name = "setProjectsWire")]
pub fn set_projects_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let projects: serde_json::Value = wire::read_value(r, &S_SET_PROJECTS_0)?;
        let out = &port::set_projects(projects)?;
        wire::write_value(w, out, &S_SET_PROJECTS_OUT)?;
        Ok(())
    })
}

static S_UPSERT_SESSION_0: wire::Schema = wire::Schema::Dyn;
static S_UPSERT_SESSION_OUT: wire::Schema = wire::Schema::Dyn;

/// `upsertSession` over the binary wire.
#[napi(js_name = "upsertSessionWire")]
pub fn upsert_session_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let session: serde_json::Value = wire::read_value(r, &S_UPSERT_SESSION_0)?;
        let out = &port::upsert_session(session)?;
        wire::write_value(w, out, &S_UPSERT_SESSION_OUT)?;
        Ok(())
    })
}

static S_REMOVE_SESSION_0: wire::Schema = wire::Schema::Dyn;
static S_REMOVE_SESSION_OUT: wire::Schema = wire::Schema::Dyn;

/// `removeSession` over the binary wire.
#[napi(js_name = "removeSessionWire")]
pub fn remove_session_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let id: serde_json::Value = wire::read_value(r, &S_REMOVE_SESSION_0)?;
        let out = &port::remove_session(id)?;
        wire::write_value(w, out, &S_REMOVE_SESSION_OUT)?;
        Ok(())
    })
}

static S_DATA_PATH_OUT: wire::Schema = wire::Schema::Dyn;

/// `dataPath` over the binary wire.
#[napi(js_name = "dataPathWire")]
pub fn data_path_wire() -> napi::Result<f64> {
    wire_io(|_r, w| {
        let out = &port::data_path()?;
        wire::write_value(w, out, &S_DATA_PATH_OUT)?;
        Ok(())
    })
}

static S_SAFE_PATH_0: wire::Schema = wire::Schema::Dyn;
static S_SAFE_PATH_1: wire::Schema = wire::Schema::Dyn;
static S_SAFE_PATH_OUT: wire::Schema = wire::Schema::Dyn;

/// `safePath` over the binary wire.
#[napi(js_name = "safePathWire")]
pub fn safe_path_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_SAFE_PATH_0)?;
        let rel: serde_json::Value = wire::read_value(r, &S_SAFE_PATH_1)?;
        let out = &port::safe_path(root, rel)?;
        wire::write_value(w, out, &S_SAFE_PATH_OUT)?;
        Ok(())
    })
}

static S_READ_FILE_0: wire::Schema = wire::Schema::Dyn;
static S_READ_FILE_1: wire::Schema = wire::Schema::Dyn;
static S_READ_FILE_OUT: wire::Schema = wire::Schema::Dyn;

/// `readFile` over the binary wire.
#[napi(js_name = "readFileWire")]
pub fn read_file_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_READ_FILE_0)?;
        let rel: serde_json::Value = wire::read_value(r, &S_READ_FILE_1)?;
        let offset: Option<f64> = r.opt_js(|r| r.f64())?;
        let limit: Option<f64> = r.opt_js(|r| r.f64())?;
        let out = &port::read_file(root, rel, offset, limit)?;
        wire::write_value(w, out, &S_READ_FILE_OUT)?;
        Ok(())
    })
}

static S_WRITE_FILE_0: wire::Schema = wire::Schema::Dyn;
static S_WRITE_FILE_1: wire::Schema = wire::Schema::Dyn;
static S_WRITE_FILE_2: wire::Schema = wire::Schema::Dyn;
static S_WRITE_FILE_OUT: wire::Schema = wire::Schema::Dyn;

/// `writeFile` over the binary wire.
#[napi(js_name = "writeFileWire")]
pub fn write_file_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_WRITE_FILE_0)?;
        let rel: serde_json::Value = wire::read_value(r, &S_WRITE_FILE_1)?;
        let content: serde_json::Value = wire::read_value(r, &S_WRITE_FILE_2)?;
        let out = &port::write_file(root, rel, content)?;
        wire::write_value(w, out, &S_WRITE_FILE_OUT)?;
        Ok(())
    })
}

static S_EDIT_FILE_0: wire::Schema = wire::Schema::Dyn;
static S_EDIT_FILE_1: wire::Schema = wire::Schema::Dyn;
static S_EDIT_FILE_2: wire::Schema = wire::Schema::Dyn;
static S_EDIT_FILE_3: wire::Schema = wire::Schema::Dyn;
static S_EDIT_FILE_OUT: wire::Schema = wire::Schema::Dyn;

/// `editFile` over the binary wire.
#[napi(js_name = "editFileWire")]
pub fn edit_file_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_EDIT_FILE_0)?;
        let rel: serde_json::Value = wire::read_value(r, &S_EDIT_FILE_1)?;
        let old_string: serde_json::Value = wire::read_value(r, &S_EDIT_FILE_2)?;
        let new_string: serde_json::Value = wire::read_value(r, &S_EDIT_FILE_3)?;
        let replace_all: Option<bool> = r.opt_js(|r| r.bool())?;
        let out = &port::edit_file(root, rel, old_string, new_string, replace_all)?;
        wire::write_value(w, out, &S_EDIT_FILE_OUT)?;
        Ok(())
    })
}

static S_LIST_DIR_0: wire::Schema = wire::Schema::Dyn;
static S_LIST_DIR_OUT: wire::Schema = wire::Schema::Dyn;

/// `listDir` over the binary wire.
#[napi(js_name = "listDirWire")]
pub fn list_dir_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_LIST_DIR_0)?;
        let rel: Option<String> = r.opt_js(|r| r.string16())?;
        let out = &port::list_dir(root, rel)?;
        wire::write_value(w, out, &S_LIST_DIR_OUT)?;
        Ok(())
    })
}

static S_TREE_0: wire::Schema = wire::Schema::Dyn;
static S_TREE_OUT: wire::Schema = wire::Schema::Dyn;

/// `tree` over the binary wire.
#[napi(js_name = "treeWire")]
pub fn tree_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_TREE_0)?;
        let rel: Option<String> = r.opt_js(|r| r.string16())?;
        let depth: Option<f64> = r.opt_js(|r| r.f64())?;
        let out = &port::tree(root, rel, depth)?;
        wire::write_value(w, out, &S_TREE_OUT)?;
        Ok(())
    })
}

static S_GLOB_0: wire::Schema = wire::Schema::Dyn;
static S_GLOB_OUT: wire::Schema = wire::Schema::Dyn;

/// `glob` over the binary wire.
#[napi(js_name = "globWire")]
pub fn glob_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_GLOB_0)?;
        let pattern: Option<String> = r.opt_js(|r| r.string16())?;
        let limit: Option<f64> = r.opt_js(|r| r.f64())?;
        let out = &port::glob(root, pattern, limit)?;
        wire::write_value(w, out, &S_GLOB_OUT)?;
        Ok(())
    })
}

static S_GREP_0: wire::Schema = wire::Schema::Dyn;
static S_GREP_1: wire::Schema = wire::Schema::Dyn;
static S_GREP_OUT: wire::Schema = wire::Schema::Dyn;

/// `grep` over the binary wire.
#[napi(js_name = "grepWire")]
pub fn grep_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_GREP_0)?;
        let pattern: serde_json::Value = wire::read_value(r, &S_GREP_1)?;
        let limit: Option<f64> = r.opt_js(|r| r.f64())?;
        let out = &port::grep(root, pattern, limit)?;
        wire::write_value(w, out, &S_GREP_OUT)?;
        Ok(())
    })
}

static S_KILL_BACKGROUND_OUT: wire::Schema = wire::Schema::Dyn;

/// `killBackground` over the binary wire.
#[napi(js_name = "killBackgroundWire")]
pub fn kill_background_wire() -> napi::Result<f64> {
    wire_io(|_r, w| {
        let out = &port::kill_background()?;
        wire::write_value(w, out, &S_KILL_BACKGROUND_OUT)?;
        Ok(())
    })
}

static S_RUN_COMMAND_0: wire::Schema = wire::Schema::Dyn;
static S_RUN_COMMAND_1: wire::Schema = wire::Schema::Dyn;
static S_RUN_COMMAND_3: wire::Schema = wire::Schema::Dyn;
static S_RUN_COMMAND_OUT: wire::Schema = wire::Schema::Dyn;

/// `runCommand` over the binary wire.
#[napi(js_name = "runCommandWire")]
pub fn run_command_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_RUN_COMMAND_0)?;
        let command: serde_json::Value = wire::read_value(r, &S_RUN_COMMAND_1)?;
        let timeout_or_options: Option<f64> = r.opt_js(|r| r.f64())?;
        let on_data_arg: serde_json::Value = wire::read_value(r, &S_RUN_COMMAND_3)?;
        let out = &port::run_command(root, command, timeout_or_options, on_data_arg)?;
        wire::write_value(w, out, &S_RUN_COMMAND_OUT)?;
        Ok(())
    })
}

static S_CLIP_0: wire::Schema = wire::Schema::Dyn;
static S_CLIP_OUT: wire::Schema = wire::Schema::Dyn;

/// `clip` over the binary wire.
#[napi(js_name = "clipWire")]
pub fn clip_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let text: serde_json::Value = wire::read_value(r, &S_CLIP_0)?;
        let out = &port::clip(text)?;
        wire::write_value(w, out, &S_CLIP_OUT)?;
        Ok(())
    })
}

static S_GIT_INFO_0: wire::Schema = wire::Schema::Dyn;
static S_GIT_INFO_OUT: wire::Schema = wire::Schema::Dyn;

/// `gitInfo` over the binary wire.
#[napi(js_name = "gitInfoWire")]
pub fn git_info_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_GIT_INFO_0)?;
        let out = &port::git_info(root)?;
        wire::write_value(w, out, &S_GIT_INFO_OUT)?;
        Ok(())
    })
}

static S_GIT_DIFF_0: wire::Schema = wire::Schema::Dyn;
static S_GIT_DIFF_1: wire::Schema = wire::Schema::Dyn;
static S_GIT_DIFF_OUT: wire::Schema = wire::Schema::Dyn;

/// `gitDiff` over the binary wire.
#[napi(js_name = "gitDiffWire")]
pub fn git_diff_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let root: serde_json::Value = wire::read_value(r, &S_GIT_DIFF_0)?;
        let file: serde_json::Value = wire::read_value(r, &S_GIT_DIFF_1)?;
        let out = &port::git_diff(root, file)?;
        wire::write_value(w, out, &S_GIT_DIFF_OUT)?;
        Ok(())
    })
}
