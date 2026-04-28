// Chat panel powered by window.claude.complete. The user can:
// - type a question / instruction
// - optionally attach the current selection or the whole document as context
// - get a reply, copy it, or insert it at the editor cursor

import React, { useState, useRef, useEffect } from 'react';
import { ProposalStore } from './changes/proposalStore.js';
import ProposalCard from './changes/ProposalCard.jsx';

export default function ChatPanel(props) {
  const { getSelectedText, getDocText, onInsert, activeSheet, onProposeEdit } = props;
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [contextMode, setContextMode] = useState("selection");
  const [mode, setMode] = useState("ask");
  const scrollRef = useRef(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function buildContextBlock() {
    if (contextMode === "none") return "";
    if (contextMode === "selection") {
      const sel = getSelectedText ? getSelectedText() : "";
      if (!sel.trim()) return "";
      return `Here is the selected passage from my draft:\n\n<draft>\n${sel}\n</draft>\n\n`;
    }
    if (contextMode === "document") {
      const doc = getDocText ? getDocText() : "";
      if (!doc.trim()) return "";
      const trimmed = doc.length > 24000 ? doc.slice(0, 24000) + "\n\n[...truncated]" : doc;
      return `Here is my full draft for context:\n\n<draft>\n${trimmed}\n</draft>\n\n`;
    }
    return "";
  }

  async function send() {
    const trimmed = input.trim();
    if (!trimmed || busy) return;
    const userMsg = { role: "user", content: trimmed, contextMode, mode };
    setMessages((m) => [...m, userMsg, { role: "assistant", content: "", pending: true }]);
    setInput("");
    setBusy(true);

    const ctx = buildContextBlock();
    const isEdit = mode === "edit" && activeSheet;
    let systemPrompt;
    let userBlock;
    if (isEdit) {
      const sheetText = activeSheet.text || "";
      systemPrompt =
        "You are a writing assistant. The user wants you to edit their markdown sheet. " +
        "Return ONLY the full updated markdown for the sheet (no preamble, no fences, no explanation). " +
        "Preserve their voice. Apply only the requested change.";
      userBlock =
        `Current sheet "${activeSheet.title}":\n\n<sheet>\n${sheetText}\n</sheet>\n\n` +
        `Requested change: ${trimmed}\n\nReturn the full updated sheet markdown.`;
    } else {
      systemPrompt =
        "You are a writing assistant embedded in a markdown word processor. " +
        "Be concise and direct. When asked for prose, return clean markdown with no preamble.";
      userBlock = ctx + trimmed;
    }

    try {
      const reply = await window.claude.complete({
        messages: [{ role: "user", content: systemPrompt + "\n\n" + userBlock }],
      });
      const content = (reply || "").trim();
      setMessages((m) => {
        const next = m.slice();
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].pending) {
            if (isEdit && content) {
              const proposalId = onProposeEdit({
                sheetId: activeSheet.id,
                sheetTitle: activeSheet.title,
                before: activeSheet.text || "",
                after: content,
                message: trimmed,
              });
              next[i] = { role: "assistant", content: "Proposed edit. Review the diff to accept or reject.", proposalId };
            } else {
              next[i] = { role: "assistant", content: content || "(empty reply)" };
            }
            break;
          }
        }
        return next;
      });
    } catch (e) {
      setMessages((m) => {
        const next = m.slice();
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].pending) {
            next[i] = { role: "assistant", content: `Error: ${e && e.message ? e.message : String(e)}`, error: true };
            break;
          }
        }
        return next;
      });
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(e) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      send();
    }
  }

  function clearChat() {
    setMessages([]);
  }

  return (
    <section className="wp-chat">
      <header className="wp-chat-header">
        <div className="wp-chat-title">Chat</div>
        <div className="wp-chat-actions">
          <div className="wp-chat-mode">
            <button className={`wp-chat-mode-btn ${mode === "ask" ? "is-active" : ""}`} onClick={() => setMode("ask")}>Ask</button>
            <button className={`wp-chat-mode-btn ${mode === "edit" ? "is-active" : ""}`} onClick={() => setMode("edit")} disabled={!activeSheet} title={activeSheet ? "Propose edits to current sheet" : "Open a sheet to enable Edit mode"}>Edit</button>
          </div>
          {messages.length > 0 && (
            <button className="wp-link-btn" onClick={clearChat}>Clear</button>
          )}
        </div>
      </header>

      <div className="wp-chat-context">
        <span className="wp-chat-context-label">Send with:</span>
        <label>
          <input
            type="radio"
            checked={contextMode === "none"}
            onChange={() => setContextMode("none")}
          />
          <span>Nothing</span>
        </label>
        <label>
          <input
            type="radio"
            checked={contextMode === "selection"}
            onChange={() => setContextMode("selection")}
          />
          <span>Selection</span>
        </label>
        <label>
          <input
            type="radio"
            checked={contextMode === "document"}
            onChange={() => setContextMode("document")}
          />
          <span>Whole doc</span>
        </label>
      </div>

      <div className="wp-chat-scroll" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="wp-chat-empty">
            <p>Ask Claude about your draft.</p>
            <p className="wp-chat-empty-hint">
              Try: <em>"Tighten this paragraph"</em>, <em>"Suggest a chapter title"</em>,
              <em>"What's missing from this scene?"</em>
            </p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`wp-msg wp-msg--${m.role} ${m.error ? "is-error" : ""}`}>
            <div className="wp-msg-role">
              {m.role === "user" ? "You" : "Claude"}
              {m.role === "user" && m.contextMode && m.contextMode !== "none" && (
                <span className="wp-msg-ctx"> · with {m.contextMode}</span>
              )}
            </div>
            <div className="wp-msg-body">
              {m.pending ? <span className="wp-typing">thinking…</span> : m.content}
            </div>
            {m.proposalId && (() => {
              const prop = ProposalStore.list().find(p => p.id === m.proposalId);
              if (!prop) return <div className="wp-msg-footer"><span className="wp-prop-resolved">Proposal resolved.</span></div>;
              return (
                <ProposalCard
                  proposal={prop}
                  onAccept={(p) => props.onAcceptProposal && props.onAcceptProposal(p)}
                  onReject={(p) => props.onRejectProposal && props.onRejectProposal(p)}
                  onViewDiff={(p) => props.onViewProposalDiff && props.onViewProposalDiff(p)}
                />
              );
            })()}
            {m.role === "assistant" && !m.pending && !m.error && (
              <div className="wp-msg-footer">
                <button
                  className="wp-link-btn"
                  onClick={() => onInsert && onInsert(m.content)}
                  title="Insert at cursor"
                >
                  Insert at cursor
                </button>
                <button
                  className="wp-link-btn"
                  onClick={() => navigator.clipboard && navigator.clipboard.writeText(m.content)}
                >
                  Copy
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="wp-chat-input-wrap">
        <textarea
          className="wp-chat-input"
          placeholder="Ask about your draft… (⌘/Ctrl+Enter to send)"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          rows={3}
          disabled={busy}
        />
        <button
          className="wp-btn wp-btn--primary"
          onClick={send}
          disabled={busy || !input.trim()}
        >
          {busy ? "Sending…" : "Send"}
        </button>
      </div>
    </section>
  );
}
