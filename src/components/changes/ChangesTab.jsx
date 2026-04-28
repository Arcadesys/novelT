// Changes tab: lists files changed vs HEAD with M/A/D markers, shows
// open-diff and discard buttons, and a commit form at the bottom.

import React, { useEffect, useMemo, useState } from 'react';
import * as WPGit from '../../lib/git.js';
import { ProposalStore } from './proposalStore.js';

function useProposals() {
  const [list, setList] = useState(ProposalStore.list());
  useEffect(() => ProposalStore.subscribe(setList), []);
  return list;
}

export default function ChangesTab(props) {
  const { ws, onJumpToSheet, onOpenDiff, onCommit, onDiscardSheet } = props;
  const proposals = useProposals();
  const changes = useMemo(() => WPGit.diffFilesAgainstHead(ws), [ws]);
  const pathMap = useMemo(() => WPGit.workspacePathToSheetMap(ws), [ws]);
  const [msg, setMsg] = useState("");
  const head = WPGit.getHead();
  const commits = WPGit.loadCommits();

  return (
    <div className="wp-lib-tab">
      <div className="wp-lib-summary">
        <div>
          <div className="wp-lib-summary-label">Changes</div>
          <div className="wp-lib-summary-value">
            {changes.length} <span>{changes.length === 1 ? "file" : "files"}</span>
          </div>
        </div>
      </div>

      <div className="wp-lib-list">
        {proposals.length > 0 && (
          <div className="wp-changes-section">
            <div className="wp-changes-section-label">Proposed by chat ({proposals.length})</div>
            {proposals.map(p => {
              const stat = WPGit.summarizeDiff(WPGit.diffLines(p.before, p.after));
              return (
                <div key={p.id} className="wp-change-row wp-change-row--proposal" onClick={() => onOpenDiff({ proposal: p })}>
                  <span className="wp-change-status wp-change-status--P">P</span>
                  <span className="wp-change-name" title={p.sheetTitle}>{p.sheetTitle}</span>
                  <span className="wp-change-stat wp-change-add">+{stat.added}</span>
                  <span className="wp-change-stat wp-change-del">−{stat.removed}</span>
                </div>
              );
            })}
          </div>
        )}

        <div className="wp-changes-section">
          <div className="wp-changes-section-label">Working tree</div>
          {changes.length === 0 && proposals.length === 0 && (
            <div className="wp-lib-empty">No changes since last commit.</div>
          )}
          {changes.map(c => {
            const sheetRef = pathMap[c.path];
            const ops = WPGit.diffLines(c.before, c.after);
            const stat = WPGit.summarizeDiff(ops);
            return (
              <div key={c.path} className="wp-change-row" onClick={() => onOpenDiff({ change: c })}>
                <span className={`wp-change-status wp-change-status--${c.status}`}>{c.status}</span>
                <span className="wp-change-name" title={c.path}>{c.path}</span>
                <span className="wp-change-stat wp-change-add">+{stat.added}</span>
                <span className="wp-change-stat wp-change-del">−{stat.removed}</span>
                {sheetRef && (
                  <button
                    className="wp-change-act"
                    title="Open sheet"
                    onClick={(e) => { e.stopPropagation(); onJumpToSheet(sheetRef.sheetId); }}
                  >↗</button>
                )}
                {sheetRef && c.status === "M" && (
                  <button
                    className="wp-change-act wp-change-act--danger"
                    title="Discard changes to this sheet"
                    onClick={(e) => { e.stopPropagation(); if (confirm("Discard your edits to " + c.path + "?")) onDiscardSheet(sheetRef.sheetId, c.before); }}
                  >↺</button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="wp-commit-bar">
        <input
          className="wp-commit-input"
          placeholder={changes.length ? "Commit message…" : "Nothing to commit"}
          value={msg}
          onChange={(e) => setMsg(e.target.value)}
          disabled={changes.length === 0}
          onKeyDown={(e) => {
            if (e.key === "Enter" && msg.trim() && changes.length) {
              onCommit(msg.trim());
              setMsg("");
            }
          }}
        />
        <button
          className="wp-btn wp-btn--primary"
          disabled={!msg.trim() || changes.length === 0}
          onClick={() => { onCommit(msg.trim()); setMsg(""); }}
        >Commit</button>
      </div>

      <div className="wp-history">
        <div className="wp-history-label">History</div>
        {commits.length === 0 && <div className="wp-history-empty">No commits yet.</div>}
        {commits.slice(0, 8).map(c => (
          <div key={c.id} className={`wp-history-row ${c.id === head ? "is-head" : ""}`} title={new Date(c.timestamp).toLocaleString()}>
            <span className="wp-history-dot" />
            <span className="wp-history-msg">{c.message}</span>
            <span className="wp-history-time">{new Date(c.timestamp).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
