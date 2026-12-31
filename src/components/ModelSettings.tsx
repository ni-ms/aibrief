import { useState } from "react";
import {
  Check,
  Cpu,
  Download,
  LoaderCircle,
  Server,
  ShieldCheck,
  X,
} from "lucide-react";
import { MODELS } from "../local-ai";
import type { AIState } from "../hooks/useLocalAI";
import "./settings-v3.css";

export function ModelSettings({ ai }: { ai: AIState }) {
  const selected = MODELS.find((m) => m.id === ai.model)!;
  const active = ai.status === "loading" || ai.status === "working";
  const [draftUrl, setDraftUrl] = useState(ai.endpointUrl);
  const [draftModel, setDraftModel] = useState(ai.endpointModel);
  const [providerMode, setProviderMode] = useState<"webgpu" | "endpoint">(() =>
    ai.endpointUrl ? "endpoint" : "webgpu",
  );
  const [savedNotice, setSavedNotice] = useState("");
  const [configError, setConfigError] = useState("");

  function saveEndpoint() {
    try {
      if (draftUrl.trim()) {
        const url = new URL(draftUrl.trim());
        if (
          !["http:", "https:"].includes(url.protocol) ||
          url.username ||
          url.password
        )
          throw new Error(
            "Enter an HTTP or HTTPS endpoint without credentials in the URL.",
          );
      }
      ai.setEndpointConfig(draftUrl, draftModel);
      setProviderMode(draftUrl.trim() ? "endpoint" : "webgpu");
      setConfigError("");
      setSavedNotice(
        draftUrl.trim()
          ? "Connection saved. Summaries will use this endpoint."
          : "Using the browser model.",
      );
    } catch (error) {
      setConfigError(
        error instanceof Error ? error.message : "Enter a valid endpoint URL.",
      );
    }
  }

  return (
    <main className="page v3-subpage is-main is-single">
      <div className="is-grid">
        <div className="is-col">
          <section className="v3-panel is-card" aria-label="Local and hybrid AI">
            <div className="is-card-head">
              <h2 className="is-card-title">Local &amp; Hybrid AI</h2>
              <span className={`v3-tag ${ai.status === "ready" ? "ok" : ai.status === "error" ? "warn" : "info"}`}>
                <span className={`v3-dot ${ai.status === "ready" ? "ok" : ai.status === "error" ? "warn" : "accent"}`} /> {ai.status === "ready" ? "Ready" : ai.status === "loading" ? "Loading" : ai.status === "working" ? "Working" : ai.status === "error" ? "Error" : "Not loaded"}
              </span>
            </div>

            <div className="v3-seg is-seg-wide" role="group" aria-label="AI provider">
              <button
                type="button"
                className={`v3-seg-btn ${providerMode === "webgpu" ? "active" : ""}`}
                aria-pressed={providerMode === "webgpu"}
                onClick={() => {
                  if (active) return;
                  setProviderMode("webgpu");
                  if (ai.endpointUrl) ai.setEndpointConfig("", draftModel);
                }}
                disabled={active}
              >
                Browser WebGPU
              </button>
              <button
                type="button"
                className={`v3-seg-btn ${providerMode === "endpoint" ? "active" : ""}`}
                aria-pressed={providerMode === "endpoint"}
                onClick={() => {
                  if (active) return;
                  setProviderMode("endpoint");
                }}
                disabled={active}
              >
                Ollama / OpenAI Endpoint
              </button>
            </div>

            <div className={`is-field ${providerMode === "endpoint" ? "is-dim" : ""}`}>
              <label className="is-label" htmlFor="local-model">Browser model</label>
              <select
                className="is-select"
                id="local-model"
                value={ai.model}
                onChange={(e) => ai.setModel(e.target.value)}
                disabled={active || providerMode === "endpoint"}
              >
                  {MODELS.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
                <p className="field-note">
                  About {selected.memory.toLocaleString()} MB graphics memory. The
                  recommended model produces better summaries; compact models use less
                  memory. A compatible option is chosen automatically when needed.
                </p>
              </div>

              <div className="is-row between is-field">
                <label className="is-check">
                  <input
                    type="checkbox"
                    id="autosum"
                    checked={ai.preferred}
                    onChange={(e) => ai.setPreferred(e.target.checked)}
                  />
                  Auto-summarize selected
                </label>
                <button
                  type="button"
                  className="v3-chip-btn"
                  id="loadbtn"
                  onClick={() => {
                    if (ai.status === "ready") ai.disable();
                    else if (ai.status === "error") ai.enable();
                    else if (ai.status === "off") ai.enable();
                  }}
                  disabled={active}
                >
                  {ai.status === "ready" ? "Unload model" : "Load model"}
                </button>
              </div>

              <div className={`is-ollama ${providerMode === "endpoint" ? "" : "is-dim"}`}>
                <div className="is-field">
                  <label className="is-label" htmlFor="ollama-url">Endpoint URL</label>
                  <input
                    className="is-input"
                    id="ollama-url"
                    type="url"
                    placeholder="http://127.0.0.1:11434/v1/chat/completions"
                    value={draftUrl}
                    disabled={active || providerMode === "webgpu"}
                    onChange={(e) => {
                      setDraftUrl(e.target.value);
                      setSavedNotice("");
                      setConfigError("");
                    }}
                  />
                </div>
                <div className="is-field">
                  <label className="is-label" htmlFor="ollama-model">Model name</label>
                  <input
                    className="is-input"
                    id="ollama-model"
                    maxLength={100}
                    placeholder="qwen2.5:7b"
                    value={draftModel}
                    disabled={active || providerMode === "webgpu"}
                    onChange={(e) => {
                      setDraftModel(e.target.value);
                      setSavedNotice("");
                    }}
                  />
                </div>
                <div className="is-btnrow">
                  <button
                    type="button"
                    className="v3-chip-btn"
                    onClick={saveEndpoint}
                    disabled={active}
                  >
                    <Check size={14} /> Save connection
                  </button>
              {ai.endpointUrl && (
                <button
                  type="button"
                  className="v3-chip-btn"
                  disabled={active}
                  onClick={() => {
                    setDraftUrl("");
                    setProviderMode("webgpu");
                    ai.setEndpointConfig("", draftModel);
                    setSavedNotice("Using the browser model.");
                  }}
                >
                  Use browser model
                </button>
              )}
                </div>
                {configError && (
                  <p className="error-message" role="alert">{configError}</p>
                )}
                {savedNotice && (
                  <p className="device-status" role="status">{savedNotice}</p>
                )}
              </div>

              {ai.status === "loading" && (
                <div className="model-progress" role="status">
                  <span>
                    <LoaderCircle size={14} className="spin" /> Loading model{" "}
                    <strong>{Math.round(ai.progress * 100)}%</strong>
                  </span>
                  <progress
                    aria-label="Model loading progress"
                    value={ai.progress}
                    max={1}
                  />
                </div>
              )}
              {ai.message && (
                <p
                  className={
                    ai.status === "error" ? "error-message" : "device-status"
                  }
                  role={ai.status === "error" ? "alert" : "status"}
                >
                  {ai.message}
                </p>
              )}
            </section>

            <p className="model-privacy">
              Browser models download from Hugging Face and WebLLM, then process
              text on your device. Summaries cover the supplied abstract or excerpt.
              Check the source for the full picture.
            </p>
        </div>
      </div>
    </main>
  );
}