import React, { useState, useEffect, useRef } from 'react';
import { getApiKey, setApiKey, clearApiKey } from '../lib/claude.js';

export default function SettingsModal({ onClose }) {
  const [key, setKey] = useState(() => getApiKey());
  const [saved, setSaved] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function save() {
    const trimmed = key.trim();
    if (trimmed) setApiKey(trimmed);
    else clearApiKey();
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  }

  function onBackdropClick(e) {
    if (e.target === e.currentTarget) onClose();
  }

  const masked = key ? key.slice(0, 7) + "•".repeat(Math.min(20, Math.max(0, key.length - 7))) : "";

  return (
    <div className="wp-modal-backdrop" onMouseDown={onBackdropClick}>
      <div className="wp-modal" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="wp-modal-header">
          <div className="wp-modal-title">Settings</div>
          <button className="wp-modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="wp-modal-body">
          <div className="wp-settings-section">
            <div className="wp-settings-section-label">Claude API</div>

            <div className="wp-settings-field">
              <label className="wp-settings-label" htmlFor="api-key-input">
                API Key
              </label>
              <div className="wp-settings-key-row">
                <input
                  ref={inputRef}
                  id="api-key-input"
                  className="wp-settings-input"
                  type={revealed ? "text" : "password"}
                  value={key}
                  onChange={(e) => { setKey(e.target.value); setSaved(false); }}
                  placeholder="sk-ant-…"
                  autoComplete="off"
                  spellCheck={false}
                />
                <button
                  className="wp-settings-reveal"
                  type="button"
                  onClick={() => setRevealed(r => !r)}
                  title={revealed ? "Hide key" : "Show key"}
                  aria-label={revealed ? "Hide key" : "Show key"}
                >
                  {revealed ? "Hide" : "Show"}
                </button>
              </div>
              <div className="wp-settings-hint">
                Your key is stored only in this browser.{" "}
                <a
                  href="https://console.anthropic.com/account/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="wp-settings-link"
                >
                  Get a key →
                </a>
              </div>
            </div>

            <div className="wp-settings-field">
              <div className="wp-settings-label">Model</div>
              <div className="wp-settings-value">claude-sonnet-4-6</div>
            </div>
          </div>
        </div>

        <div className="wp-modal-footer">
          <button className="wp-btn" onClick={onClose}>Cancel</button>
          <button
            className="wp-btn wp-btn--primary"
            onClick={save}
            disabled={saved}
          >
            {saved ? "Saved ✓" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
