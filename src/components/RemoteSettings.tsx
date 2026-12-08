import { useCallback, useEffect, useState } from "react";
import {
  Check, Copy, ExternalLink, Loader2, RefreshCw, ShieldCheck, Smartphone, Wifi,
} from "lucide-react";
import QRCode from "qrcode";
import { useStore } from "@/state/store";
import type { RemoteState } from "@/types";

export function RemoteSettings() {
  const { toast, info } = useStore();
  const bridge = window.gcreation!;
  const [state, setState] = useState<RemoteState | null>(null);
  const [port, setPort] = useState("4317");
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState("");

  const refresh = useCallback(async () => {
    try {
      const next = await bridge.remote.state();
      setState(next);
      setPort(String(next.port));
    } catch {}
  }, [bridge]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 6000);
    return () => clearInterval(timer);
  }, [refresh]);

  const primary = state?.tailscale || state?.lan?.[0] || state?.urls?.[0] || "";

  useEffect(() => {
    if (!primary) {
      setQr("");
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(primary, { margin: 1, width: 360, errorCorrectionLevel: "M", color: { dark: "#0b0d10", light: "#ffffff" } })
      .then((url) => {
        if (!cancelled) setQr(url);
      })
      .catch(() => setQr(""));
    return () => {
      cancelled = true;
    };
  }, [primary]);

  const apply = async (patch: { enabled?: boolean; port?: number; allowLan?: boolean }) => {
    setBusy(true);
    try {
      const next = await bridge.remote.set(patch);
      setState(next);
      setPort(String(next.port));
      if (next.error) toast("Remote access error", next.error, "error");
    } finally {
      setBusy(false);
    }
  };

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      toast("Could not copy", value, "error");
    }
  };

  const rotate = async () => {
    setState(await bridge.remote.rotate());
    toast("New pairing code", "Phones that were paired must pair again.", "info");
  };

  if (!state) return <section className="settings-page"><h2>Remote access</h2><p className="page-sub">Loading…</p></section>;

  const enabled = state.enabled;
  const portChanged = Number(port) > 0 && Number(port) !== state.port;

  return (
    <section className="settings-page">
      <h2>Remote access</h2>
      <p className="page-sub">Use this workspace from your phone. The agent runs here, on your PC — the phone is only a remote control.</p>

      <label className="setting-row">
        <span className="setting-copy">
          <span className="setting-label">Phone &amp; remote access</span>
          <span className="setting-detail">
            {state.running ? `Listening on port ${state.port}` : enabled ? "Starting…" : "Off — nothing is exposed on the network."}
          </span>
        </span>
        <button
          className={`switch ${enabled ? "on" : ""}`}
          onClick={() => void apply({ enabled: !enabled })}
          role="switch"
          aria-checked={enabled}
          aria-label="Phone and remote access"
          disabled={busy}
          type="button"
        >
          <span />
        </button>
      </label>

      {state.error && <div className="gh-error">{state.error}</div>}

      {enabled && (
        <>
          <div className="remote-pair">
            <div className="remote-code">
              <span className="field-label">Pairing code</span>
              <strong>{state.code}</strong>
              <div className="remote-code-actions">
                <button className="btn ghost sm" onClick={() => void copy(state.code, "code")} type="button">
                  {copied === "code" ? <Check size={12} /> : <Copy size={12} />} Copy
                </button>
                <button className="btn ghost sm" onClick={() => void rotate()} type="button">
                  <RefreshCw size={12} /> New code
                </button>
              </div>
            </div>
            <div className="remote-qr">
              {qr ? <img src={qr} alt="Scan to open G-Creation on your phone" width={148} height={148} /> : <div className="remote-qr-empty">No address</div>}
              <span className="field-hint">Scan with your phone camera</span>
            </div>
          </div>

          <div className="setting-group">
            <label className="setting-row">
              <span className="setting-copy">
                <span className="setting-label">Also allow the local network (unencrypted)</span>
                <span className="setting-detail">
                  Off: the phone connects only through Tailscale, which encrypts the traffic. On: anyone on the same Wi-Fi who can see the
                  traffic can read the pairing code and run commands on this PC. Turn on only at home, on a network you trust.
                </span>
              </span>
              <button
                className={`switch ${state.allowLan ? "on" : ""}`}
                onClick={() => void apply({ allowLan: !state.allowLan })}
                role="switch"
                aria-checked={state.allowLan}
                aria-label="Also allow the local network, unencrypted"
                disabled={busy}
                type="button"
              >
                <span />
              </button>
            </label>
            <div className="setting-row static">
              <span className="setting-copy">
                <span className="setting-label">
                  <Wifi size={12} /> Addresses
                </span>
                <span className="setting-detail">Open one of these on your phone.</span>
              </span>
            </div>
            {state.urls.length === 0 && (
              <div className="gh-error">
                {state.allowLan ? "No network address found. Connect to Wi-Fi or start Tailscale on this PC." : "Start Tailscale on this PC and the phone."}
              </div>
            )}
            {state.urls.map((url) => (
              <div className="remote-url" key={url}>
                <span className="mono">{url}</span>
                <span className="remote-url-tags">
                  {url === state.tailscale ? <em>Tailscale · encrypted · works anywhere</em> : <em>Local network · unencrypted</em>}
                </span>
                <button className="icon-btn tiny" onClick={() => void copy(url, url)} aria-label={`Copy ${url}`} type="button">
                  {copied === url ? <Check size={12} /> : <Copy size={12} />}
                </button>
                <button className="icon-btn tiny" onClick={() => void bridge.system.openExternal(url)} aria-label={`Open ${url}`} type="button">
                  <ExternalLink size={12} />
                </button>
              </div>
            ))}
            <div className="setting-row static">
              <span className="setting-copy">
                <span className="setting-label">Port</span>
                <span className="setting-detail">Change it if another app already uses {state.port}.</span>
              </span>
              <div className="remote-port">
                <input value={port} onChange={(event) => setPort(event.target.value.replace(/\D/g, "").slice(0, 5))} inputMode="numeric" />
                <button className="btn ghost sm" disabled={!portChanged || busy} onClick={() => void apply({ port: Number(port), enabled: true })} type="button">
                  {busy ? <Loader2 size={12} className="spin" /> : null} Apply
                </button>
              </div>
            </div>
            <div className="setting-row static">
              <span className="setting-copy">
                <span className="setting-label">Paired devices</span>
                <span className="setting-detail">{state.clients === 0 ? "No phone connected right now." : `${state.clients} phone${state.clients === 1 ? "" : "s"} connected.`}</span>
              </span>
              <ShieldCheck size={14} className="remote-ok" />
            </div>
          </div>

          <div className="remote-steps">
            <strong><Smartphone size={13} /> On your phone</strong>
            <ol>
              <li>Turn on Tailscale on this PC and the phone (or, at home only, allow the local network above).</li>
              <li>Open the address above — or scan the QR code.</li>
              <li>Enter the pairing code once; the phone remembers it.</li>
              <li>Use the browser menu → <em>Add to Home screen</em> to get an app icon.</li>
            </ol>
            <p className="field-hint">
              The pairing code changes every time G-Creation starts, and every request is checked against it. Approvals asked on the phone apply to this PC.
            </p>
          </div>
        </>
      )}

      <div className="setting-row static">
        <span className="setting-copy">
          <span className="setting-label">About the Android app</span>
          <span className="setting-detail">
            The phone client ships with G-Creation {info?.version ?? ""} and is served by this window, so it always matches the desktop version. A full-screen
            install (own icon, no browser bar) needs HTTPS; over a plain local address Android adds it as a home-screen shortcut instead.
          </span>
        </span>
      </div>
    </section>
  );
}
