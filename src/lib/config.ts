import type { Bridge, Settings } from "@/types";

/** Default settings for the app. */
export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  accent: "violet",
  fontSize: 14,
  density: "comfortable",
  autoAccept: false,
  showRightPanel: true,
  notificationSound: "none",
  provider: { id: "freellmapi", label: "FreeLLMAPI", baseUrl: "http://127.0.0.1:31415/v1", model: "auto" },
  providerHasKey: false,
  recentModels: [],
  customModels: [],
  customProviders: [],
  lastProject: null,
};

/** FreeLLMAPI default port. */
export const FREELMAPI_DEFAULT_PORT = 31415;

/** Provider presets loaded by the app. */
export const PROVIDER_PRESETS = [
  {
    id: "freellmapi",
    label: "FreeLLMAPI",
    baseUrl: `http://127.0.0.1:${FREELMAPI_DEFAULT_PORT}/v1`,
    model: "auto",
    note: "Your local gateway · routes free tiers",
  },
  {
    id: "zro",
    label: "Zro",
    baseUrl: "https://zro.moonmath.ai/v1",
    model: "deepseek-v4.1-flash",
    note: "Moonmath gateway · DeepSeek + more",
  },
  {
    id: "apinex",
    label: "APInex",
    baseUrl: "https://api.apinex.bond/v1",
    model: "free/glm-5.3-flash",
    note: "GLM, Kimi, Qwen, Claude · free tier",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-3-flash-preview",
    note: "Interactions API · Google AI key",
  },
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", note: "GPT models" },
  { id: "anthropic-proxy", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "anthropic/claude-3.7-sonnet", note: "Many models, one key" },
  { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", note: "Very fast inference" },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", note: "Low cost, strong coding" },
  { id: "mistral", label: "Mistral", baseUrl: "https://api.mistral.ai/v1", model: "codestral-latest", note: "European models" },
  { id: "xai", label: "xAI", baseUrl: "https://api.x.ai/v1", model: "grok-2-latest", note: "Grok models" },
  { id: "ollama", label: "Ollama", baseUrl: "http://localhost:11434/v1", model: "qwen2.5-coder:7b", note: "Runs on your machine" },
  { id: "lmstudio", label: "LM Studio", baseUrl: "http://localhost:1234/v1", model: "local-model", note: "Local OpenAI-compatible" },
  { id: "freebuff", label: "Freebuff", baseUrl: "https://freebuff.com/api/v1/paid", model: "gpt-4o", note: "OpenAI-compatible" },
];

/** Accent colors paired with themes. */
export const ACCENTS: Record<Settings["accent"], { name: string; value: string; soft: string }> = {
  violet: { name: "Violet", value: "#8b7cff", soft: "rgba(139,124,255,0.14)" },
  emerald: { name: "Emerald", value: "#34d399", soft: "rgba(52,211,153,0.14)" },
  amber: { name: "Amber", value: "#f0b45f", soft: "rgba(240,180,95,0.14)" },
  sky: { name: "Sky", value: "#4cc3f7", soft: "rgba(76,195,247,0.14)" },
  rose: { name: "Rose", value: "#fb7185", soft: "rgba(251,113,133,0.14)" },
  orange: { name: "Orange", value: "#ea6a1a", soft: "rgba(234,106,26,0.14)" },
};

/** Example prompts shown in the UI. */
export const examplePrompts = [
  "Explain the architecture of this project",
  "Fix the failing build and explain the cause",
  "Add tests for the newest module",
  "Where are API keys handled?",
];

/** "1 message" / "0 messages" — counts read wrong without this. */
export function plural(count: number, word: string, suffix = "s") {
  return `${count} ${word}${count === 1 ? "" : suffix}`;
}

/** Whether running in desktop Freebuff. */
export const isDesktop = typeof window !== "undefined" && !!window.gcreation;

/** Get the G-Creation bridge object. */
export function getBridge(): Bridge {
  if (!window.gcreation) throw new Error("G-Creation bridge unavailable");
  return window.gcreation;
}
