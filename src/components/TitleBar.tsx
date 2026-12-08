import { useEffect, useState } from "react";
import { Command, Maximize2, Minus, PanelLeft, Settings as SettingsIcon, Square, X } from "lucide-react";
import { useStore } from "@/state/store";
import { isDesktop } from "@/lib/config";

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="gc-logo" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="29" height="29" rx="8.5" stroke="url(#gc-logo)" strokeWidth="1.6" />
      <path d="M21.5 11.6a6.4 6.4 0 1 0 0 8.8h-3.9v-3.2h6.9v6.3" stroke="url(#gc-logo)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function TitleBar() {
  const { setPalette, setSettingsOpen, sidebarOpen, setSidebarOpen, active } = useStore();
  const [maximized, setMaximized] = useState(false);
  const bridge = window.gcreation;

  useEffect(() => {
    if (!bridge) return;
    void bridge.window.state().then((s) => setMaximized(s.maximized));
    return bridge.window.onState((s) => setMaximized(s.maximized));
  }, [bridge]);

  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <div className="brand">
          <Logo />
          <span className="brand-name">G-Creation</span>
        </div>
        <span className="titlebar-sep" />
        <button className="icon-btn subtle" onClick={() => setSidebarOpen(!sidebarOpen)} title="Toggle sidebar (Ctrl+B)" type="button">
          <PanelLeft size={15} />
        </button>
        <span className="titlebar-context">{active ? active.title : "Workspace"}</span>
      </div>

      <button
        className="palette-trigger"
        onClick={() => setPalette(true)}
        type="button"
        aria-label="Search or run a command"
      >
        <Command size={13} />
        <span>Search or run a command</span>
        <kbd>Ctrl K</kbd>
      </button>

      <div className="titlebar-right">
        <button className="icon-btn subtle" onClick={() => setSettingsOpen(true)} title="Settings (Ctrl+,)" type="button">
          <SettingsIcon size={15} />
        </button>
        {isDesktop && (
          <div className="window-controls">
            <button onClick={() => bridge?.window.minimize()} aria-label="Minimize" type="button"><Minus size={14} /></button>
            <button onClick={() => bridge?.window.toggleMaximize()} aria-label="Maximize" type="button">
              {maximized ? <Square size={11} /> : <Maximize2 size={12} />}
            </button>
            <button className="danger" onClick={() => bridge?.window.close()} aria-label="Close" type="button"><X size={14} /></button>
          </div>
        )}
      </div>
    </header>
  );
}
