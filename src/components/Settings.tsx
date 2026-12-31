import { Cpu, Database, Moon, Sparkles, Sun } from "lucide-react";
import type { Theme } from "../lib/appearance";
import "./settings-v3.css";

export function Settings({
  theme,
  onTheme,
  onOnboarding,
  onModel,
  onData,
}: {
  theme: Theme;
  onTheme: (theme: Theme) => void;
  onOnboarding: () => void;
  onModel: () => void;
  onData?: () => void;
}) {
  return (
    <main className="page v3-subpage is-main is-single">
      <div className="is-grid">
        <div className="is-col">
          <section className="v3-panel is-card" aria-label="Personalization">
            <div className="is-card-head" style={{ justifyContent: "flex-start", gap: "14px", alignItems: "flex-start" }}>
              <div className="settings-section-icon">
                <Sparkles size={21} />
              </div>
              <div>
                <h2 className="is-card-title">Personalize your feed</h2>
                <p>Revisit your interests, priorities, and exclusions with the guided onboarding.</p>
                <button className="v3-chip-btn primary" onClick={onOnboarding}>Redo onboarding</button>
              </div>
            </div>
          </section>

          <section className="v3-panel is-card" aria-label="Appearance">
            <div className="is-card-head" style={{ justifyContent: "flex-start", gap: "14px", alignItems: "flex-start" }}>
              <div className="settings-section-icon">
                <Moon size={21} />
              </div>
              <div>
                <h2 className="is-card-title">Appearance</h2>
                <p>Dark mode is the default. Your choice is saved for future visits.</p>
                <div className="v3-seg" role="group" aria-label="Appearance">
                  <button
                    type="button"
                    className={`v3-seg-btn ${theme === "dark" ? "active" : ""}`}
                    aria-pressed={theme === "dark"}
                    onClick={() => onTheme("dark")}
                  >
                    <Moon size={15} /> Dark
                  </button>
                  <button
                    type="button"
                    className={`v3-seg-btn ${theme === "light" ? "active" : ""}`}
                    aria-pressed={theme === "light"}
                    onClick={() => onTheme("light")}
                  >
                    <Sun size={15} /> Light
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="v3-panel is-card" aria-label="AI summaries">
            <div className="is-card-head" style={{ justifyContent: "flex-start", gap: "14px", alignItems: "flex-start" }}>
              <div className="settings-section-icon">
                <Cpu size={21} />
              </div>
              <div>
                <h2 className="is-card-title">AI summaries</h2>
                <p>Choose a browser model or connect your own model server.</p>
                <button className="v3-chip-btn" onClick={onModel}>Model settings</button>
              </div>
            </div>
          </section>

          {onData && (
            <section className="v3-panel is-card" aria-label="Data & backups">
              <div className="is-card-head" style={{ justifyContent: "flex-start", gap: "14px", alignItems: "flex-start" }}>
                <div className="settings-section-icon">
                  <Database size={21} />
                </div>
                <div>
                  <h2 className="is-card-title">Your data</h2>
                  <p>Back up your reading desk or restore it on this device.</p>
                  <button className="v3-chip-btn" onClick={onData}>Data &amp; backups</button>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}