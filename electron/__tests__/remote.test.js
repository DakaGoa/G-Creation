import { afterEach, describe, expect, it, vi } from "vitest";

// What `tailscale ip -4` answers; loopback stands in for the Tailscale address so the test never opens a real port.
const tailscale = vi.hoisted(() => ({ ip: "127.0.0.1" }));
vi.mock("node:child_process", () => ({
  execFile: (_file, _args, _options, callback) =>
    tailscale.ip ? callback(null, `${tailscale.ip}\n`) : callback(new Error("tailscale: not found")),
}));

const { RemoteServer } = await import("../remote.js");

const core = { settings: () => ({ remote: {} }), version: () => "test" };
const port = () => 47_000 + Math.floor(Math.random() * 1000);
let remote;

afterEach(() => {
  remote?.stop();
  tailscale.ip = "127.0.0.1";
});

describe("RemoteServer", () => {
  it("listens only on the Tailscale address when the local network isn't allowed", async () => {
    remote = new RemoteServer(core);
    const result = await remote.start(port());
    expect(result.ok).toBe(true);
    expect(remote.server.address().address).toBe("127.0.0.1");
  });

  it("refuses to start without Tailscale instead of falling back to every interface", async () => {
    tailscale.ip = "";
    remote = new RemoteServer(core);
    const result = await remote.start(port());
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Tailscale/);
    expect(remote.running).toBe(false);
  });

  it("forgets a deleted session's live copy, so a pending sync can't save it back", async () => {
    const saved = [];
    remote = new RemoteServer({ ...core, saveSession: (session) => saved.push(session.id), onSession: () => {} });
    remote.runs.set("s1", { session: { id: "s1", messages: [] } });
    remote.queueSync("s1");
    remote.forget("s1");
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(saved).toEqual([]);
    expect(remote.runs.has("s1")).toBe(false);
  });

  it("saves the model's side of a phone turn, so the next turn remembers it", () => {
    const saved = [];
    remote = new RemoteServer({ ...core, saveSession: (session) => saved.push(session), onSession: () => {} });
    const messages = [{ role: "user", blocks: [] }, { role: "assistant", blocks: [] }];
    remote.runs.set("s1", { session: { id: "s1", messages, transcript: [{ role: "user", content: "make hello.txt" }] } });
    const transcript = [
      { role: "user", content: "make hello.txt" },
      { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "write_file", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "c1", content: "Created hello.txt" },
      { role: "assistant", content: "Done." },
    ];
    remote.handleEvent("s1", { type: "transcript", transcript });
    remote.handleEvent("s1", { type: "finished" });
    expect(saved.at(-1).transcript).toEqual(transcript);
  });

  it("stays off when stopped while it was still looking up Tailscale", async () => {
    remote = new RemoteServer(core);
    const pending = remote.start(port());
    remote.stop();
    expect((await pending).ok).toBe(false);
    expect(remote.running).toBe(false);
  });
});

describe("pairing", () => {
  const call = async (method, route, { body, token } = {}) => {
    const res = await fetch(`http://127.0.0.1:${remote.port}${route}`, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };

  const started = async () => {
    remote = new RemoteServer({ ...core, session: () => null, isRunning: () => false });
    await remote.start(port());
    return remote;
  };

  it("refuses the API without a token", async () => {
    await started();
    expect((await call("GET", "/api/session/x")).status).toBe(401);
    expect((await call("GET", "/api/session/x", { token: "made-up" })).status).toBe(401);
  });

  it("gives a working token for the right code", async () => {
    await started();
    const paired = await call("POST", "/api/pair", { body: { code: remote.code.toLowerCase() } });
    expect(paired.status).toBe(200);
    // 404 means the token got past the auth check to the route itself.
    expect((await call("GET", "/api/session/x", { token: paired.body.token })).status).toBe(404);
  });

  it("keeps a paired phone after a restart, saving only a hash of its token", async () => {
    let saved = [];
    const persisting = { ...core, session: () => null, isRunning: () => false, saveDevices: (list) => (saved = JSON.parse(JSON.stringify(list))) };
    remote = new RemoteServer(persisting);
    await remote.start(port());
    const { body } = await call("POST", "/api/pair", { body: { code: remote.code } });
    expect(saved).toHaveLength(1);
    expect(JSON.stringify(saved)).not.toContain(body.token);
    remote.stop();
    remote = new RemoteServer({ ...persisting, savedDevices: () => saved });
    await remote.start(port());
    expect((await call("GET", "/api/session/x", { token: body.token })).status).toBe(404);
    expect(remote.revoke(saved[0].id)).toBe(true);
    expect(saved).toEqual([]);
  });

  it("locks pairing and changes the code after five wrong codes", async () => {
    await started();
    const first = remote.code;
    for (let i = 0; i < 4; i++) expect((await call("POST", "/api/pair", { body: { code: "WRONG1" } })).status).toBe(401);
    expect((await call("POST", "/api/pair", { body: { code: "WRONG1" } })).status).toBe(429);
    expect(remote.code).not.toBe(first);
    // Even the new, right code waits out the lock.
    expect((await call("POST", "/api/pair", { body: { code: remote.code } })).status).toBe(429);
  });
});

describe("Tailscale started after the app", () => {
  it("brings phone access up by itself once Tailscale is running", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    tailscale.ip = "";
    remote = new RemoteServer(core);
    expect((await remote.start(port())).ok).toBe(false);
    tailscale.ip = "127.0.0.1";
    await vi.advanceTimersByTimeAsync(30_000);
    vi.useRealTimers();
    await vi.waitFor(() => expect(remote.running).toBe(true));
  });

  it("stops trying once phone access is turned off", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    tailscale.ip = "";
    remote = new RemoteServer(core);
    await remote.start(port());
    remote.stop();
    tailscale.ip = "127.0.0.1";
    await vi.advanceTimersByTimeAsync(30_000);
    vi.useRealTimers();
    expect(remote.running).toBe(false);
  });
});
