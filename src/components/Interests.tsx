import { useState, type ReactNode } from "react";
import { Check, Sparkles } from "lucide-react";
import type { Profile } from "../../shared/types.ts";
import { deriveTerms } from "../../shared/interests.ts";
import { INTEREST_STARTERS } from "../../shared/onboarding.ts";
import "./settings-v3.css";

const split = (value: string) => [
  ...new Set(
    value
      .split(",")
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean),
  ),
];

export function Interests({
  profile,
  onSave,
  children,
}: {
  profile: Profile;
  children?: ReactNode;
  onSave: (p: Profile) => Promise<void>;
}) {
  const [prompt, setPrompt] = useState(profile.prompt);
  const [focus, setFocus] = useState(profile.focusTerms?.join(", ") || "");
  const [exclude, setExclude] = useState(profile.excludeTerms?.join(", ") || "");
  const [strict, setStrict] = useState(profile.strictFocus || false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  return (
    <main className="page v3-subpage is-main">
      <div className="is-grid">
        <div className="is-col">
          <section className="v3-panel is-card" aria-label="Interests">
            <div className="is-card-head">
              <h1 className="is-card-title">Interests</h1>
              <span className="v3-tag">
                <Sparkles size={11} /> Focus profile
              </span>
            </div>

              <span className="is-label" id="packs-label">Starter packs</span>
              <div className="is-chips" role="group" aria-labelledby="packs-label">
                {INTEREST_STARTERS.map((pack) => (
                  <button
                    key={pack.id}
                    type="button"
                    className="is-chip"
                    onClick={() => {
                      setPrompt(`Follow ${pack.prompt}.`);
                      setFocus(pack.focus.join(", "));
                    }}
                  >
                    {pack.label}
                  </button>
                ))}
              </div>

              <div className="is-field">
                <label className="is-label" htmlFor="interest-prompt">What are you following?</label>
                <textarea
                  className="is-textarea"
                  id="interest-prompt"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={4}
                  maxLength={2000}
                  required
                  placeholder="Quantum error correction, efficient local models, and open-source research tools."
                />
              </div>

              <div className="is-field">
                <label className="is-label" htmlFor="focus-phrases">Prioritize these phrases (max 6)</label>
                <input
                  className="is-input"
                  id="focus-phrases"
                  value={focus}
                  onChange={(e) => setFocus(e.target.value)}
                  placeholder="quantum error correction, speculative decoding"
                />
                <p className="field-note">
                  Up to 6 phrases, comma-separated. These prioritize library items.
                  Follow separate topics in Discover to collect new papers.
                </p>
              </div>

              <div className="is-row is-field">
                <label className="is-check">
                  <input
                    type="checkbox"
                    id="strict"
                    checked={strict}
                    disabled={!focus.trim()}
                    onChange={(e) => setStrict(e.target.checked)}
                  />
                  Require at least one focus phrase in For you
                </label>
                <div className="is-exclude">
                  <label className="is-label" htmlFor="exclude-phrases">Exclude</label>
                  <input
                    className="is-input is-grow"
                    id="exclude-phrases"
                    value={exclude}
                    onChange={(e) => setExclude(e.target.value)}
                    placeholder="funding rounds, trading, crypto prices"
                  />
                </div>
              </div>

              {error && (
                <p role="alert" className="error-message">
                  {error}
                </p>
              )}

              <div className="is-row between is-save-row">
                {saved ? <span className="v3-tag ok">Saved</span> : <span />}
                <button
                  type="button"
                  className="v3-chip-btn primary"
                  disabled={busy}
                  onClick={async () => {
                    setError("");
                    setSaved(false);
                    if (split(focus).length > 6) {
                      setError("Use up to 6 focus phrases.");
                      return;
                    }
                    setBusy(true);
                    try {
                      await onSave({
                        ...profile,
                        prompt,
                        terms:
                          prompt === profile.prompt ? profile.terms : deriveTerms(prompt),
                        focusTerms: split(focus),
                        excludeTerms: split(exclude).slice(0, 30),
                        strictFocus: strict && split(focus).length > 0,
                      });
                      setSaved(true);
                      setTimeout(() => setSaved(false), 1800);
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <Check size={14} />
                  {busy ? "Saving…" : saved ? "Saved" : "Save interests"}
                </button>
              </div>
            </section>
          </div>

          {children && (
            <div className="is-col">{children}</div>
          )}
        </div>
      </main>
  );
}