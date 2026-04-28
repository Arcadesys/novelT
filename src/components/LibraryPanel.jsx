// Left drawer for the word processor. Two tabs:
//   - Manuscript: folders containing markdown sheets (Ulysses-style).
//   - Notes: a flat list of markdown notes that don't belong to the
//     manuscript yet.
//
// In both tabs, a sheet click sets it as the active sheet in the editor.
// Sheets are draggable between folders / between Notes and any folder.
// Folders are draggable to reorder.

import React, { useState, useMemo, useEffect } from 'react';
import * as WPSections from '../lib/sections.js';
import ChangesTab from './changes/ChangesTab.jsx';

const TAB_MANUSCRIPT = "manuscript";
const TAB_NOTES = "notes";
const TAB_CHANGES = "changes";

function wordsOf(text) {
  return WPSections.wordCount(text || "");
}

function SheetRow(props) {
  const {
    sheet, isActive, onSelect, onRename, onDelete,
    draggable, onDragStartSheet, onDragOverSheet, onDropSheet,
    showDropLineBefore, showDropLineAfter, isDragging,
    indent,
  } = props;
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(sheet.title);
  const wc = wordsOf(sheet.text);

  useEffect(() => { setDraftTitle(sheet.title); }, [sheet.title]);

  function commitRename() {
    setEditing(false);
    const t = draftTitle.trim();
    if (t && t !== sheet.title) onRename(sheet.id, t);
    else setDraftTitle(sheet.title);
  }

  return (
    <div className="wp-sheet-wrap" style={indent ? { paddingLeft: 14 } : undefined}>
      {showDropLineBefore && <div className="wp-drop-line" />}
      <div
        className={`wp-sheet ${isActive ? "is-active" : ""} ${isDragging ? "is-dragging" : ""}`}
        draggable={!!draggable}
        onDragStart={(e) => onDragStartSheet && onDragStartSheet(e, sheet.id)}
        onDragOver={(e) => onDragOverSheet && onDragOverSheet(e, sheet.id)}
        onDrop={(e) => onDropSheet && onDropSheet(e, sheet.id)}
        onClick={() => !editing && onSelect(sheet.id)}
        onDoubleClick={(e) => { e.stopPropagation(); setEditing(true); }}
      >
        <div className="wp-sheet-glyph" aria-hidden>{sheet.kind === "note" ? "✎" : "¶"}</div>
        <div className="wp-sheet-body">
          {editing ? (
            <input
              autoFocus
              className="wp-sheet-title-input"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); commitRename(); }
                else if (e.key === "Escape") { setEditing(false); setDraftTitle(sheet.title); }
              }}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <div className="wp-sheet-title" title={sheet.title}>{sheet.title || "Untitled"}</div>
          )}
          <div className="wp-sheet-meta">
            <span>{wc.toLocaleString()} {wc === 1 ? "word" : "words"}</span>
          </div>
        </div>
        <button
          className="wp-sheet-x"
          onClick={(e) => { e.stopPropagation(); onDelete(sheet.id); }}
          title="Delete sheet"
          aria-label="Delete"
        >×</button>
      </div>
      {showDropLineAfter && <div className="wp-drop-line" />}
    </div>
  );
}

function ManuscriptTab(props) {
  const { ws, totalWords, onAction, activeSheetId } = props;
  const folders = ws.manuscript.folders;

  const [collapsed, setCollapsed] = useState({});
  function toggleFolder(id) {
    setCollapsed(c => ({ ...c, [id]: !c[id] }));
  }

  const [drag, setDrag] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);

  function startSheetDrag(e, sheetId) {
    setDrag({ kind: "sheet", id: sheetId });
    try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", sheetId); } catch (_) {}
  }
  function startFolderDrag(e, folderId) {
    setDrag({ kind: "folder", id: folderId });
    try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", folderId); } catch (_) {}
  }

  function onSheetDragOver(e, sheetId) {
    if (!drag || drag.kind !== "sheet") return;
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const before = (e.clientY - rect.top) < rect.height / 2;
    setDropTarget({ kind: "sheet", id: sheetId, before });
    try { e.dataTransfer.dropEffect = "move"; } catch (_) {}
  }

  function onFolderHeaderDragOver(e, folderId) {
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    if (drag.kind === "folder") {
      const rect = e.currentTarget.getBoundingClientRect();
      const before = (e.clientY - rect.top) < rect.height / 2;
      setDropTarget({ kind: "folder-row", id: folderId, before });
    } else if (drag.kind === "sheet") {
      setDropTarget({ kind: "folder-append", id: folderId });
    }
    try { e.dataTransfer.dropEffect = "move"; } catch (_) {}
  }

  function onFolderEndDragOver(e, folderId) {
    if (!drag || drag.kind !== "sheet") return;
    e.preventDefault();
    e.stopPropagation();
    setDropTarget({ kind: "folder-end", id: folderId });
    try { e.dataTransfer.dropEffect = "move"; } catch (_) {}
  }

  function onListEndDragOver(e) {
    if (!drag || drag.kind !== "folder") return;
    e.preventDefault();
    setDropTarget({ kind: "folder-row", id: "__end__", before: false });
  }

  function commitDrop(e) {
    if (!drag || !dropTarget) { reset(); return; }
    e.preventDefault();
    if (drag.kind === "sheet") {
      const sheetId = drag.id;
      let containerId = null, index = 0;
      if (dropTarget.kind === "sheet") {
        for (const f of folders) {
          const i = f.sheetIds.indexOf(dropTarget.id);
          if (i !== -1) { containerId = f.id; index = dropTarget.before ? i : i + 1; break; }
        }
      } else if (dropTarget.kind === "folder-append" || dropTarget.kind === "folder-end") {
        const f = folders.find(x => x.id === dropTarget.id);
        if (f) { containerId = f.id; index = f.sheetIds.length; }
      }
      if (containerId != null) onAction({ type: "moveSheet", sheetId, toContainerId: containerId, toIndex: index });
    } else if (drag.kind === "folder") {
      const folderId = drag.id;
      let toIndex;
      if (dropTarget.kind === "folder-row") {
        if (dropTarget.id === "__end__") toIndex = folders.length;
        else {
          const i = folders.findIndex(f => f.id === dropTarget.id);
          toIndex = dropTarget.before ? i : i + 1;
        }
        const fromIdx = folders.findIndex(f => f.id === folderId);
        if (fromIdx !== -1 && fromIdx < toIndex) toIndex -= 1;
        onAction({ type: "moveFolder", folderId, toIndex });
      }
    }
    reset();
  }

  function reset() { setDrag(null); setDropTarget(null); }

  return (
    <div className="wp-lib-tab">
      <div className="wp-lib-summary">
        <div>
          <div className="wp-lib-summary-label">Manuscript</div>
          <div className="wp-lib-summary-value">{totalWords.toLocaleString()} <span>words</span></div>
        </div>
        <button className="wp-lib-add-btn" onClick={() => onAction({ type: "addFolder" })} title="New folder">+ Folder</button>
      </div>
      <div
        className="wp-lib-list"
        onDragOver={onListEndDragOver}
        onDrop={commitDrop}
        onDragEnd={reset}
      >
        {folders.length === 0 && (
          <div className="wp-lib-empty">No folders yet. Add one to get started.</div>
        )}
        {folders.map((folder) => {
          const isOpen = !collapsed[folder.id];
          const folderWc = folder.sheetIds.reduce((s, id) => s + wordsOf(ws.sheets[id] && ws.sheets[id].text), 0);
          const showFolderLineBefore = dropTarget && dropTarget.kind === "folder-row" && dropTarget.id === folder.id && dropTarget.before;
          const showFolderLineAfter = dropTarget && dropTarget.kind === "folder-row" && dropTarget.id === folder.id && !dropTarget.before;
          const isFolderDragTarget = dropTarget && dropTarget.kind === "folder-append" && dropTarget.id === folder.id;
          const isFolderDragging = drag && drag.kind === "folder" && drag.id === folder.id;

          return (
            <div className="wp-folder" key={folder.id}>
              {showFolderLineBefore && <div className="wp-drop-line" />}
              <FolderHeader
                folder={folder}
                isOpen={isOpen}
                isDragging={isFolderDragging}
                isDropAppendTarget={isFolderDragTarget}
                folderWc={folderWc}
                onToggle={() => toggleFolder(folder.id)}
                onRename={(name) => onAction({ type: "renameFolder", folderId: folder.id, name })}
                onAddSheet={() => onAction({ type: "addSheetToFolder", folderId: folder.id })}
                onDelete={() => {
                  const ok = folder.sheetIds.length === 0
                    || confirm(`Delete folder "${folder.name}"? Its ${folder.sheetIds.length} sheet${folder.sheetIds.length === 1 ? "" : "s"} will move to Notes.`);
                  if (ok) onAction({ type: "deleteFolder", folderId: folder.id });
                }}
                onDragStart={(e) => startFolderDrag(e, folder.id)}
                onDragOver={(e) => onFolderHeaderDragOver(e, folder.id)}
                onDrop={commitDrop}
              />
              {showFolderLineAfter && <div className="wp-drop-line" />}

              {isOpen && (
                <div className="wp-folder-sheets">
                  {folder.sheetIds.length === 0 && (
                    <div
                      className="wp-folder-empty"
                      onDragOver={(e) => onFolderEndDragOver(e, folder.id)}
                      onDrop={commitDrop}
                    >
                      Empty — drag a sheet here, or click + Sheet.
                    </div>
                  )}
                  {folder.sheetIds.map((sid) => {
                    const sheet = ws.sheets[sid];
                    if (!sheet) return null;
                    const showBefore = dropTarget && dropTarget.kind === "sheet" && dropTarget.id === sid && dropTarget.before;
                    const showAfter = dropTarget && dropTarget.kind === "sheet" && dropTarget.id === sid && !dropTarget.before;
                    return (
                      <SheetRow
                        key={sid}
                        sheet={sheet}
                        isActive={sid === activeSheetId}
                        indent
                        draggable
                        onSelect={(id) => onAction({ type: "setActiveSheet", sheetId: id })}
                        onRename={(id, title) => onAction({ type: "renameSheet", sheetId: id, title })}
                        onDelete={(id) => {
                          if (confirm(`Delete "${sheet.title}"? This cannot be undone.`)) onAction({ type: "deleteSheet", sheetId: id });
                        }}
                        onDragStartSheet={startSheetDrag}
                        onDragOverSheet={onSheetDragOver}
                        onDropSheet={commitDrop}
                        showDropLineBefore={showBefore}
                        showDropLineAfter={showAfter}
                        isDragging={drag && drag.kind === "sheet" && drag.id === sid}
                      />
                    );
                  })}
                  <div
                    className="wp-folder-tail"
                    onDragOver={(e) => onFolderEndDragOver(e, folder.id)}
                    onDrop={commitDrop}
                  >
                    {dropTarget && dropTarget.kind === "folder-end" && dropTarget.id === folder.id && (
                      <div className="wp-drop-line" />
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="wp-lib-hint">
        Double-click any title to rename. Drag sheets between folders, or out to Notes.
      </div>
    </div>
  );
}

function FolderHeader(props) {
  const { folder, isOpen, isDragging, isDropAppendTarget, folderWc, onToggle, onRename, onAddSheet, onDelete, onDragStart, onDragOver, onDrop } = props;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(folder.name);
  useEffect(() => { setDraft(folder.name); }, [folder.name]);

  function commit() {
    setEditing(false);
    const t = draft.trim();
    if (t && t !== folder.name) onRename(t);
    else setDraft(folder.name);
  }

  return (
    <div
      className={`wp-folder-header ${isDragging ? "is-dragging" : ""} ${isDropAppendTarget ? "is-drop-target" : ""}`}
      draggable={!editing}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={() => !editing && onToggle()}
      onDoubleClick={(e) => { e.stopPropagation(); setEditing(true); }}
    >
      <span className="wp-folder-chev" aria-hidden>{isOpen ? "▾" : "▸"}</span>
      {editing ? (
        <input
          autoFocus
          className="wp-folder-name-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); commit(); }
            else if (e.key === "Escape") { setEditing(false); setDraft(folder.name); }
          }}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <span className="wp-folder-name" title={folder.name}>{folder.name}</span>
      )}
      <span className="wp-folder-count">{folder.sheetIds.length}</span>
      <span className="wp-folder-wc">{folderWc.toLocaleString()}w</span>
      <button
        className="wp-folder-add"
        onClick={(e) => { e.stopPropagation(); onAddSheet(); }}
        title="Add sheet"
      >+</button>
      <button
        className="wp-folder-del"
        onClick={(e) => { e.stopPropagation(); onDelete(); }}
        title="Delete folder"
      >×</button>
    </div>
  );
}

function NotesTab(props) {
  const { ws, onAction, activeSheetId } = props;
  const noteIds = ws.notes.sheetIds;
  const [drag, setDrag] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);

  const totalWords = useMemo(() => {
    return noteIds.reduce((s, id) => s + wordsOf(ws.sheets[id] && ws.sheets[id].text), 0);
  }, [noteIds, ws.sheets]);

  function startSheetDrag(e, sheetId) {
    setDrag({ kind: "sheet", id: sheetId });
    try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", sheetId); } catch (_) {}
  }
  function onSheetDragOver(e, sheetId) {
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const before = (e.clientY - rect.top) < rect.height / 2;
    setDropTarget({ kind: "sheet", id: sheetId, before });
    try { e.dataTransfer.dropEffect = "move"; } catch (_) {}
  }
  function onListDragOver(e) {
    if (!drag) return;
    e.preventDefault();
    if (!dropTarget || dropTarget.kind !== "sheet") {
      setDropTarget({ kind: "end" });
    }
  }
  function commitDrop(e) {
    if (!drag) { reset(); return; }
    e.preventDefault();
    let toIndex = noteIds.length;
    if (dropTarget && dropTarget.kind === "sheet") {
      const i = noteIds.indexOf(dropTarget.id);
      if (i !== -1) toIndex = dropTarget.before ? i : i + 1;
    }
    const fromIdx = noteIds.indexOf(drag.id);
    if (fromIdx !== -1 && fromIdx < toIndex) toIndex -= 1;
    onAction({ type: "moveSheet", sheetId: drag.id, toContainerId: "__notes__", toIndex });
    reset();
  }
  function reset() { setDrag(null); setDropTarget(null); }

  return (
    <div className="wp-lib-tab">
      <div className="wp-lib-summary">
        <div>
          <div className="wp-lib-summary-label">Notes</div>
          <div className="wp-lib-summary-value">{noteIds.length} <span>{noteIds.length === 1 ? "note" : "notes"} · {totalWords.toLocaleString()}w</span></div>
        </div>
        <button className="wp-lib-add-btn" onClick={() => onAction({ type: "addNote" })} title="New note">+ Note</button>
      </div>
      <div
        className="wp-lib-list"
        onDragOver={onListDragOver}
        onDrop={commitDrop}
        onDragEnd={reset}
      >
        {noteIds.length === 0 && (
          <div className="wp-lib-empty">
            No notes. Notes are markdown sheets that don't belong to your manuscript yet.
            Drag a manuscript sheet here to demote it.
          </div>
        )}
        {noteIds.map((sid) => {
          const sheet = ws.sheets[sid];
          if (!sheet) return null;
          const showBefore = dropTarget && dropTarget.kind === "sheet" && dropTarget.id === sid && dropTarget.before;
          const showAfter = dropTarget && dropTarget.kind === "sheet" && dropTarget.id === sid && !dropTarget.before;
          return (
            <SheetRow
              key={sid}
              sheet={sheet}
              isActive={sid === activeSheetId}
              draggable
              onSelect={(id) => onAction({ type: "setActiveSheet", sheetId: id })}
              onRename={(id, title) => onAction({ type: "renameSheet", sheetId: id, title })}
              onDelete={(id) => {
                if (confirm(`Delete "${sheet.title}"? This cannot be undone.`)) onAction({ type: "deleteSheet", sheetId: id });
              }}
              onDragStartSheet={startSheetDrag}
              onDragOverSheet={onSheetDragOver}
              onDropSheet={commitDrop}
              showDropLineBefore={showBefore}
              showDropLineAfter={showAfter}
              isDragging={drag && drag.id === sid}
            />
          );
        })}
        {dropTarget && dropTarget.kind === "end" && drag && (
          <div className="wp-drop-line" />
        )}
      </div>
      <div className="wp-lib-hint">
        Drop notes into a manuscript folder to promote them.
      </div>
    </div>
  );
}

export default function LibraryPanel(props) {
  const { ws, totalWords, onAction, activeSheetId, onOpenDiff, onCommit, onDiscardSheet, changeCount } = props;
  const [tab, setTab] = useState(() => {
    try { return localStorage.getItem("wp::libTab::v1") || TAB_MANUSCRIPT; }
    catch (e) { return TAB_MANUSCRIPT; }
  });
  useEffect(() => {
    try { localStorage.setItem("wp::libTab::v1", tab); } catch (e) {}
  }, [tab]);

  useEffect(() => {
    if (!activeSheetId) return;
    const sheet = ws.sheets[activeSheetId];
    if (!sheet) return;
    if (sheet.kind === "note" && tab !== TAB_NOTES) setTab(TAB_NOTES);
    if (sheet.kind === "manuscript" && tab !== TAB_MANUSCRIPT) setTab(TAB_MANUSCRIPT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheetId]);

  return (
    <aside className="wp-lib">
      <div className="wp-lib-tabs" role="tablist">
        <button
          role="tab"
          className={`wp-lib-tab-btn ${tab === TAB_MANUSCRIPT ? "is-active" : ""}`}
          onClick={() => setTab(TAB_MANUSCRIPT)}
        >Manuscript</button>
        <button
          role="tab"
          className={`wp-lib-tab-btn ${tab === TAB_NOTES ? "is-active" : ""}`}
          onClick={() => setTab(TAB_NOTES)}
        >Notes</button>
        <button
          role="tab"
          className={`wp-lib-tab-btn ${tab === TAB_CHANGES ? "is-active" : ""}`}
          onClick={() => setTab(TAB_CHANGES)}
        >Changes{changeCount ? <span className="wp-lib-tab-badge">{changeCount}</span> : null}</button>
      </div>
      {tab === TAB_MANUSCRIPT && <ManuscriptTab ws={ws} totalWords={totalWords} onAction={onAction} activeSheetId={activeSheetId} />}
      {tab === TAB_NOTES && <NotesTab ws={ws} onAction={onAction} activeSheetId={activeSheetId} />}
      {tab === TAB_CHANGES && (
        <ChangesTab
          ws={ws}
          onJumpToSheet={(id) => onAction({ type: "setActiveSheet", sheetId: id })}
          onOpenDiff={onOpenDiff}
          onCommit={onCommit}
          onDiscardSheet={onDiscardSheet}
        />
      )}
    </aside>
  );
}
