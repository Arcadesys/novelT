// Top-level word processor app. Owns the workspace + active source
// (LocalStorage by default; LocalFolder via File System Access API).
// Source abstraction is in lib/sources.js so a GitHub source can slot in
// later without touching this file's read/write call sites.

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import JSZip from 'jszip';

import * as WPStorage from './lib/storage.js';
import * as WPSections from './lib/sections.js';
import * as WPSources from './lib/sources.js';
import * as WPGit from './lib/git.js';
import * as WPProjects from './lib/projects.js';

import LibraryPanel from './components/LibraryPanel.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import Editor from './components/Editor.jsx';
import DiffOverlay from './components/changes/DiffOverlay.jsx';
import { ProposalStore } from './components/changes/proposalStore.js';
import { TweaksPanel, TweakSection, TweakSlider, useTweaks } from './components/TweaksPanel.jsx';
import SettingsModal from './components/SettingsModal.jsx';

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "textWidth": 760,
  "fontSize": 16,
  "lineHeight": 1.6
}/*EDITMODE-END*/;

// Legacy single-handle helpers — delegate to the WPProjects multi-handle
// store. The active project's handle is the "current" handle.
async function saveHandle(handle) {
  try {
    const id = WPProjects.getActiveId();
    if (id) await WPProjects.putHandle(id, handle);
  } catch (e) { console.warn("saveHandle failed", e); }
}
async function loadHandle() {
  try {
    const id = WPProjects.getActiveId();
    return id ? await WPProjects.getHandle(id) : null;
  } catch (e) { return null; }
}
async function clearHandle() {
  try {
    const id = WPProjects.getActiveId();
    if (id) await WPProjects.removeProject(id);
  } catch (e) {}
}

export default function App() {
  const [source, setSource] = useState(() => new WPSources.LocalStorageSource());
  const [ws, setWs] = useState(() => WPStorage.loadWorkspace());
  const [images, setImages] = useState(() => WPStorage.loadImages() || {});
  const [projects, setProjects] = useState(() => WPProjects.listProjects());
  const [activeProjectId, setActiveProjectId] = useState(() => WPProjects.getActiveId());
  const [showFirstRun, setShowFirstRun] = useState(() => {
    const hasProjects = WPProjects.listProjects().length > 0;
    const dismissed = (() => { try { return localStorage.getItem("wp::firstRun::dismissed::v1") === "1"; } catch (e) { return false; } })();
    return !hasProjects && !dismissed;
  });
  function refreshProjects() {
    setProjects(WPProjects.listProjects());
    setActiveProjectId(WPProjects.getActiveId());
  }
  const [theme, setTheme] = useState(() => {
    try {
      const stored = localStorage.getItem("wp::theme::v1");
      if (stored === "light" || stored === "dark") return stored;
    } catch (e) {}
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark" : "light";
  });
  const [tweaks, setTweak] = useTweaks(TWEAK_DEFAULTS);
  const [railOpen, setRailOpen] = useState(() => {
    try { return localStorage.getItem("wp::railOpen::v1") !== "0"; } catch (e) { return true; }
  });
  const [chatOpen, setChatOpen] = useState(() => {
    try { return localStorage.getItem("wp::chatOpen::v1") !== "0"; } catch (e) { return true; }
  });
  const [typewriter, setTypewriter] = useState(() => {
    try { return localStorage.getItem("wp::typewriter::v1") === "1"; } catch (e) { return false; }
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [syncState, setSyncState] = useState("idle");
  const [syncError, setSyncError] = useState(null);
  const editorRef = useRef(null);
  const wsRef = useRef(ws);
  const sourceRef = useRef(source);
  useEffect(() => { wsRef.current = ws; }, [ws]);
  useEffect(() => { sourceRef.current = source; }, [source]);

  const [diffOverlay, setDiffOverlay] = useState(null);
  const [, forceTick] = useState(0);
  useEffect(() => ProposalStore.subscribe(() => forceTick(t => t + 1)), []);

  function flash(msg) {
    setStatusMsg(msg);
    clearTimeout(flash._t);
    flash._t = setTimeout(() => setStatusMsg(""), 1800);
  }

  useEffect(() => { WPGit.initIfNeeded(ws); }, []);
  const changes = useMemo(() => WPGit.diffFilesAgainstHead(ws), [ws]);

  function proposeEdit(p) {
    ProposalStore.add(p);
    flash("Proposed edit");
    return null;
  }
  function acceptProposal(p) {
    setWs(prev => WPStorage.setSheetText(prev, p.sheetId, p.after));
    ProposalStore.remove(p.id);
    setDiffOverlay(null);
    flash("Edit applied");
  }
  function rejectProposal(p) { ProposalStore.remove(p.id); setDiffOverlay(null); }
  function viewProposalDiff(p) { setDiffOverlay({ kind: "proposal", proposal: p }); }
  function openDiff(arg) {
    if (arg.proposal) setDiffOverlay({ kind: "proposal", proposal: arg.proposal });
    else if (arg.change) setDiffOverlay({ kind: "change", change: arg.change });
  }
  function commitNow(message) {
    WPGit.commit(ws, message);
    flash("Committed");
    forceTick(t => t + 1);
  }
  function discardSheet(sheetId, beforeText) {
    setWs(prev => WPStorage.setSheetText(prev, sheetId, beforeText));
    flash("Reverted");
  }

  // Try to reattach a previously-opened folder handle on first load.
  useEffect(() => {
    (async () => {
      const handle = await loadHandle();
      if (!handle) return;
      try {
        const folderSrc = new WPSources.LocalFolderSource(handle);
        const opts = { mode: "readwrite" };
        const perm = await handle.queryPermission(opts);
        if (perm === "granted") {
          const newWs = await folderSrc.load();
          const newImgs = await folderSrc.loadImages();
          setSource(folderSrc);
          setWs(newWs);
          setImages(newImgs);
          flash(`Opened ${folderSrc.label}`);
        } else {
          setSource(folderSrc);
          flash("Click Reconnect to resume folder sync");
        }
      } catch (e) {
        console.warn("Reattach failed", e);
      }
    })();
  }, []);

  // Persistence: structure changes (folders, sheets list, titles).
  useEffect(() => {
    const t = setTimeout(async () => {
      WPStorage.saveWorkspace(ws);
      const src = sourceRef.current;
      if (src && src.kind !== "localStorage") {
        try {
          setSyncState("syncing");
          await src.saveAll(ws);
          setSyncState("idle");
          setSyncError(null);
        } catch (e) {
          console.warn("Source saveAll failed", e);
          setSyncState("error");
          setSyncError(e.message || String(e));
        }
      }
    }, 500);
    return () => clearTimeout(t);
  }, [ws, source]);

  useEffect(() => {
    const t = setTimeout(() => WPStorage.saveImages(images), 250);
    return () => clearTimeout(t);
  }, [images]);
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("wp::theme::v1", theme); } catch (e) {}
  }, [theme]);
  useEffect(() => {
    try { localStorage.setItem("wp::railOpen::v1", railOpen ? "1" : "0"); } catch (e) {}
  }, [railOpen]);
  useEffect(() => {
    try { localStorage.setItem("wp::chatOpen::v1", chatOpen ? "1" : "0"); } catch (e) {}
  }, [chatOpen]);
  useEffect(() => {
    try { localStorage.setItem("wp::typewriter::v1", typewriter ? "1" : "0"); } catch (e) {}
  }, [typewriter]);
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--editor-max-width", `${tweaks.textWidth}px`);
    root.style.setProperty("--editor-font-size", `${tweaks.fontSize}px`);
    root.style.setProperty("--editor-line-height", String(tweaks.lineHeight));
  }, [tweaks]);

  const activeSheet = ws.activeSheetId ? ws.sheets[ws.activeSheetId] : null;
  const totalManuscriptWords = useMemo(() => {
    let s = 0;
    for (const folder of ws.manuscript.folders) {
      for (const sid of folder.sheetIds) {
        const sh = ws.sheets[sid];
        if (sh) s += WPSections.wordCount(sh.text || "");
      }
    }
    return s;
  }, [ws]);
  const sheetCount = useMemo(() =>
    ws.manuscript.folders.reduce((s, f) => s + f.sheetIds.length, 0),
  [ws.manuscript.folders]);
  const activeWordCount = useMemo(() =>
    activeSheet ? WPSections.wordCount(activeSheet.text || "") : 0,
  [activeSheet]);

  const dispatch = useCallback((action) => {
    setWs(prev => {
      const S = WPStorage;
      switch (action.type) {
        case "addFolder":          flash("Folder added"); return S.addFolder(prev, action.name);
        case "addSheetToFolder":   flash("Sheet added"); return S.addSheetToFolder(prev, action.folderId, action);
        case "addNote":            flash("Note added"); return S.addNote(prev, action);
        case "deleteSheet":        return S.deleteSheet(prev, action.sheetId);
        case "deleteFolder":       return S.deleteFolder(prev, action.folderId);
        case "renameFolder":       return S.renameFolder(prev, action.folderId, action.name);
        case "renameSheet":        return S.renameSheet(prev, action.sheetId, action.title);
        case "setSheetText":       return S.setSheetText(prev, action.sheetId, action.text);
        case "setActiveSheet":     return S.setActiveSheet(prev, action.sheetId);
        case "setManuscriptTitle": return S.setManuscriptTitle(prev, action.title);
        case "moveSheet":          flash("Sheet moved"); return S.moveSheet(prev, action.sheetId, action.toContainerId, action.toIndex);
        case "moveFolder":         return S.moveFolder(prev, action.folderId, action.toIndex);
        default: return prev;
      }
    });
  }, []);

  const handleEditorChange = useCallback((text) => {
    const id = wsRef.current.activeSheetId;
    if (!id) return;
    setWs(prev => WPStorage.setSheetText(prev, id, text));
  }, []);

  const handleImagePasted = useCallback(async (file) => {
    const dataUrl = await WPStorage.fileToDataUrl(file);
    const ext = WPStorage.extForMime(file.type);
    const base = WPStorage.slugify(file.name || "image");
    setImages(prev => {
      const existing = new Set(Object.keys(prev));
      const name = WPStorage.uniqueName(base, ext, existing);
      const next = { ...prev, [name]: dataUrl };
      const ref = `![${base}](images/${name})`;
      if (editorRef.current) editorRef.current.insertAtCursor(ref);
      flash(`Added images/${name}`);
      const src = sourceRef.current;
      if (src && src.saveImage) {
        src.saveImage(name, dataUrl).catch(e => console.warn("saveImage failed", e));
      }
      return next;
    });
  }, []);

  const handleInsertFromChat = useCallback((text) => {
    if (editorRef.current) editorRef.current.insertAtCursor(text);
  }, []);

  const getSelectedText = useCallback(() => {
    return editorRef.current ? editorRef.current.getSelectedText() : "";
  }, []);
  const getDocText = useCallback(() => {
    const id = wsRef.current.activeSheetId;
    if (!id) return "";
    const sh = wsRef.current.sheets[id];
    return sh ? sh.text || "" : "";
  }, []);

  async function openLocalFolder() {
    if (!WPSources.fsaSupported()) {
      alert("Your browser doesn't support opening local folders. Try Chrome or Edge.");
      return;
    }
    try {
      const folderSrc = await WPSources.LocalFolderSource.pick();
      await folderSrc.permission();
      const newWs = await folderSrc.load();
      const newImgs = await folderSrc.loadImages();
      const existing = WPProjects.listProjects().find(p => p.name === folderSrc.label);
      await WPProjects.registerFolderAsProject(
        folderSrc.rootHandle,
        existing ? { id: existing.id, name: folderSrc.label } : { name: folderSrc.label }
      );
      setSource(folderSrc);
      setWs(newWs);
      setImages({ ...((WPStorage.loadImages()) || {}), ...newImgs });
      refreshProjects();
      setShowFirstRun(false);
      try { localStorage.setItem("wp::firstRun::dismissed::v1", "1"); } catch (e) {}
      flash(`Opened ${folderSrc.label}`);
      try { await folderSrc.saveAll(newWs); } catch (e) { console.warn("Initial saveAll failed", e); }
    } catch (e) {
      if (e && e.name === "AbortError") return;
      console.error(e);
      alert("Couldn't open folder: " + (e.message || e));
    }
  }

  async function newProject() {
    if (!WPSources.fsaSupported()) {
      alert("Your browser doesn't support opening local folders. Try Chrome or Edge.");
      return;
    }
    try {
      const folderSrc = await WPSources.LocalFolderSource.pick();
      await folderSrc.permission();
      const fresh = WPStorage.defaultWorkspace();
      fresh.manuscript.title = folderSrc.label || fresh.manuscript.title;
      await WPProjects.registerFolderAsProject(
        folderSrc.rootHandle,
        { name: folderSrc.label || "New project" }
      );
      setSource(folderSrc);
      setWs(fresh);
      setImages({});
      refreshProjects();
      setShowFirstRun(false);
      try { localStorage.setItem("wp::firstRun::dismissed::v1", "1"); } catch (e) {}
      try { await folderSrc.saveAll(fresh); } catch (e) { console.warn("Initial saveAll failed", e); }
      WPGit.reset && WPGit.reset();
      flash(`Created ${folderSrc.label}`);
    } catch (e) {
      if (e && e.name === "AbortError") return;
      console.error(e);
      alert("Couldn't create project: " + (e.message || e));
    }
  }

  async function switchProject(projectId) {
    if (!projectId) return;
    if (projectId === WPProjects.getActiveId() && source.kind === "localFolder") {
      flash("Already open");
      return;
    }
    try {
      const cur = sourceRef.current;
      if (cur && cur.kind === "localFolder") {
        try { await cur.saveAll(wsRef.current); } catch (e) { console.warn("Pre-switch save failed", e); }
      }
      const handle = await WPProjects.getHandle(projectId);
      if (!handle) { alert("That project's folder handle is missing."); return; }
      const granted = await WPProjects.ensurePermission(handle, "readwrite");
      if (!granted) { alert("Permission denied for that folder."); return; }
      const folderSrc = new WPSources.LocalFolderSource(handle);
      const newWs = await folderSrc.load();
      const newImgs = await folderSrc.loadImages();
      WPProjects.setActiveId(projectId);
      WPProjects.touchProject(projectId);
      WPGit.reset && WPGit.reset();
      setSource(folderSrc);
      setWs(newWs);
      setImages(newImgs);
      refreshProjects();
      setShowFirstRun(false);
      flash(`Opened ${folderSrc.label}`);
    } catch (e) {
      console.error(e);
      alert("Couldn't open project: " + (e.message || e));
    }
  }

  function useBrowserStorage() {
    WPProjects.setActiveId(null);
    setSource(new WPSources.LocalStorageSource());
    setWs(WPStorage.loadWorkspace());
    setImages(WPStorage.loadImages() || {});
    refreshProjects();
    setShowFirstRun(false);
    try { localStorage.setItem("wp::firstRun::dismissed::v1", "1"); } catch (e) {}
    flash("Using browser storage");
  }

  function pinProject(id, pinned) { WPProjects.pinProject(id, pinned); refreshProjects(); }
  function renameProject(id, name) {
    WPProjects.renameProject(id, name);
    if (id === WPProjects.getActiveId()) {
      setWs(prev => WPStorage.setManuscriptTitle(prev, name));
    }
    refreshProjects();
  }
  async function removeProject(id) {
    const wasActive = id === WPProjects.getActiveId();
    await WPProjects.removeProject(id);
    refreshProjects();
    if (wasActive) {
      setSource(new WPSources.LocalStorageSource());
      setWs(WPStorage.loadWorkspace());
      setImages(WPStorage.loadImages() || {});
      flash("Removed — using browser storage");
    } else {
      flash("Removed from recents");
    }
  }
  function renameActiveProject(name) {
    const id = WPProjects.getActiveId();
    if (!id) return;
    renameProject(id, name);
  }

  async function reconnectFolder() {
    const src = sourceRef.current;
    if (!src || src.kind !== "localFolder") return;
    try {
      await src.permission();
      const newWs = await src.load();
      const newImgs = await src.loadImages();
      setWs(newWs);
      setImages(newImgs);
      flash(`Reconnected ${src.label}`);
    } catch (e) {
      alert("Couldn't reconnect: " + (e.message || e));
    }
  }

  async function disconnectSource() {
    await clearHandle();
    setSource(new WPSources.LocalStorageSource());
    setWs(WPStorage.loadWorkspace());
    setImages(WPStorage.loadImages() || {});
    flash("Switched to browser storage");
  }

  async function exportZip() {
    const zip = new JSZip();
    const safeTitle = (ws.manuscript.title || "manuscript").replace(/[^a-z0-9\-_ ]/gi, "").trim() || "manuscript";
    const root = zip.folder(safeTitle);
    function safeName(s, fb) {
      const t = (s || fb || "untitled").replace(/[^a-z0-9\-_ ]/gi, "").trim();
      return t || (fb || "untitled");
    }
    const referenced = new Set();
    function collect(text) {
      const re = /\]\(images\/([^)]+)\)/g; let m;
      while ((m = re.exec(text)) !== null) referenced.add(m[1]);
    }
    ws.manuscript.folders.forEach((folder, fi) => {
      const fz = root.folder(`${String(fi + 1).padStart(2, "0")} ${safeName(folder.name, "Folder")}`);
      folder.sheetIds.forEach((sid, si) => {
        const sh = ws.sheets[sid]; if (!sh) return;
        fz.file(`${String(si + 1).padStart(2, "0")} ${safeName(sh.title, "Sheet")}.md`, sh.text || "");
        collect(sh.text || "");
      });
    });
    if (ws.notes.sheetIds.length) {
      const nz = root.folder("Notes");
      ws.notes.sheetIds.forEach((sid, ni) => {
        const sh = ws.sheets[sid]; if (!sh) return;
        nz.file(`${String(ni + 1).padStart(2, "0")} ${safeName(sh.title, "Note")}.md`, sh.text || "");
        collect(sh.text || "");
      });
    }
    const iz = root.folder("images");
    for (const name of Object.keys(images)) {
      if (!referenced.has(name)) continue;
      iz.file(name, WPStorage.dataUrlToBlob(images[name]));
    }
    root.file("manuscript.json", JSON.stringify(WPSources.compileManuscriptJson(ws), null, 2));
    root.file(`${safeTitle}.md`, WPStorage.compileManuscript(ws));

    const out = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(out);
    const a = document.createElement("a");
    a.href = url; a.download = `${safeTitle}.zip`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash("Exported manuscript");
  }

  function pickImageFromDisk() {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "image/*"; inp.multiple = true;
    inp.onchange = async () => {
      const files = Array.from(inp.files || []);
      for (const f of files) await handleImagePasted(f);
    };
    inp.click();
  }

  const sourceBadge = (() => {
    if (source.kind === "localFolder") {
      return {
        label: source.label,
        kind: "Folder",
        state: syncState === "error" ? "error" : (syncState === "syncing" ? "syncing" : "ok"),
      };
    }
    return { label: "Browser storage", kind: "Local", state: "ok" };
  })();

  return (
    <div className="wp-app">
      <header className="wp-topbar">
        <div className="wp-topbar-left">
          <div className="wp-app-mark">¶</div>
          <input
            className="wp-title-input"
            value={ws.manuscript.title}
            onChange={(e) => dispatch({ type: "setManuscriptTitle", title: e.target.value })}
            placeholder="Untitled Manuscript"
            spellCheck={false}
          />
          {activeSheet && (
            <span className="wp-active-crumb" title="Editing sheet">
              <span className="wp-crumb-sep">/</span>
              <span className="wp-crumb-name">{activeSheet.title}</span>
            </span>
          )}
        </div>
        <div className="wp-topbar-stats">
          <span><strong>{totalManuscriptWords.toLocaleString()}</strong> words</span>
          <span className="wp-stat-sep">·</span>
          <span><strong>{sheetCount}</strong> {sheetCount === 1 ? "sheet" : "sheets"}</span>
          {activeSheet && (
            <>
              <span className="wp-stat-sep">·</span>
              <span><strong>{activeWordCount.toLocaleString()}</strong> in this sheet</span>
            </>
          )}
        </div>
        <div className="wp-topbar-right">
          {statusMsg && <span className="wp-status">{statusMsg}</span>}

          <div className="wp-wordcount" title="Word count">
            <span className="wp-wordcount-total">
              {totalManuscriptWords.toLocaleString()}
              <span className="wp-wordcount-label"> words</span>
            </span>
            {activeSheet && (
              <span className="wp-wordcount-sheet" title="Words in this sheet">
                {activeWordCount.toLocaleString()} this sheet
              </span>
            )}
          </div>

          <SourceBadge
            badge={sourceBadge}
            source={source}
            syncError={syncError}
            onOpenFolder={openLocalFolder}
            onReconnect={reconnectFolder}
            onDisconnect={disconnectSource}
          />

          <button
            className="wp-btn wp-btn--icon"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            aria-label="Settings"
          >
            ⚙
          </button>
          <button
            className="wp-btn wp-btn--icon"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            title={theme === "dark" ? "Switch to light" : "Switch to dark"}
            aria-label="Toggle theme"
          >
            {theme === "dark" ? "☀" : "☾"}
          </button>
          <button
            className="wp-btn wp-btn--icon"
            onClick={() => setTypewriter(t => !t)}
            title={typewriter ? "Typewriter sounds: on" : "Typewriter sounds: off"}
            aria-label="Toggle typewriter sounds"
            aria-pressed={typewriter}
            style={typewriter ? { background: "var(--inverse-bg)", color: "var(--inverse-text)", borderColor: "var(--inverse-bg)" } : undefined}
          >
            ⌨
          </button>
          <div className="wp-font-size-ctrl" title="Editor font size">
            <button
              className="wp-font-size-btn"
              onClick={() => setTweak("fontSize", Math.max(10, tweaks.fontSize - 1))}
              aria-label="Decrease font size"
            >A−</button>
            <span className="wp-font-size-val">{tweaks.fontSize}</span>
            <button
              className="wp-font-size-btn"
              onClick={() => setTweak("fontSize", Math.min(32, tweaks.fontSize + 1))}
              aria-label="Increase font size"
            >A+</button>
          </div>
          <button className="wp-btn" onClick={pickImageFromDisk} title="Add image from disk">
            + Image
          </button>
          <button className="wp-btn" onClick={exportZip} title="Download manuscript bundle">
            Export
          </button>
        </div>
      </header>

      <main
        className="wp-main"
        data-rail={railOpen ? "open" : "closed"}
        data-chat={chatOpen ? "open" : "closed"}
      >
        <div className={`wp-drawer wp-drawer--left ${railOpen ? "is-open" : "is-closed"}`}>
          <LibraryPanel
            ws={ws}
            totalWords={totalManuscriptWords}
            activeSheetId={ws.activeSheetId}
            onAction={dispatch}
            changeCount={changes.length + ProposalStore.list().length}
            onOpenDiff={openDiff}
            onCommit={commitNow}
            onDiscardSheet={discardSheet}
          />
        </div>
        <button
          className={`wp-drawer-handle wp-drawer-handle--left ${railOpen ? "" : "is-collapsed"}`}
          onClick={() => setRailOpen(o => !o)}
          title={railOpen ? "Hide library" : "Show library"}
        >
          <span className="wp-drawer-handle-chev" aria-hidden>{railOpen ? "‹" : "›"}</span>
          {!railOpen && <span className="wp-drawer-handle-label">Library</span>}
        </button>

        <section className="wp-editor-pane">
          {activeSheet ? (
            <>
              <div className="wp-sheet-header">
                <input
                  className="wp-sheet-title-edit"
                  value={activeSheet.title}
                  onChange={(e) => dispatch({ type: "renameSheet", sheetId: activeSheet.id, title: e.target.value })}
                  placeholder="Untitled sheet"
                  spellCheck={false}
                />
                <span className={`wp-sheet-kind wp-sheet-kind--${activeSheet.kind}`}>
                  {activeSheet.kind === "note" ? "Note" : "Manuscript"}
                </span>
              </div>
              <Editor
                ref={editorRef}
                value={activeSheet.text || ""}
                theme={theme}
                fontSize={tweaks.fontSize}
                lineHeight={tweaks.lineHeight}
                typewriter={typewriter}
                onChange={handleEditorChange}
                onImagePasted={handleImagePasted}
                key={activeSheet.id}
              />
            </>
          ) : (
            <div className="wp-no-sheet">
              <div className="wp-no-sheet-inner">
                <div className="wp-no-sheet-mark">¶</div>
                <div className="wp-no-sheet-title">No sheet selected</div>
                <div className="wp-no-sheet-hint">Pick a sheet from the library, or create a new one.</div>
              </div>
            </div>
          )}
        </section>

        <button
          className={`wp-drawer-handle wp-drawer-handle--right ${chatOpen ? "" : "is-collapsed"}`}
          onClick={() => setChatOpen(o => !o)}
          title={chatOpen ? "Hide chat" : "Show chat"}
        >
          <span className="wp-drawer-handle-chev" aria-hidden>{chatOpen ? "›" : "‹"}</span>
          {!chatOpen && <span className="wp-drawer-handle-label">Chat</span>}
        </button>
        <div className={`wp-drawer wp-drawer--right ${chatOpen ? "is-open" : "is-closed"}`}>
          <ChatPanel
            getSelectedText={getSelectedText}
            getDocText={getDocText}
            onInsert={handleInsertFromChat}
            activeSheet={activeSheet}
            onProposeEdit={proposeEdit}
            onAcceptProposal={acceptProposal}
            onRejectProposal={rejectProposal}
            onViewProposalDiff={viewProposalDiff}
          />
        </div>
      </main>

      {diffOverlay && (() => {
        if (diffOverlay.kind === "proposal") {
          const p = diffOverlay.proposal;
          return (
            <DiffOverlay
              title={`Proposed edit · ${p.sheetTitle}`}
              before={p.before}
              after={p.after}
              language="markdown"
              theme={theme}
              acceptLabel="Accept"
              onAccept={() => acceptProposal(p)}
              onClose={() => setDiffOverlay(null)}
            />
          );
        }
        if (diffOverlay.kind === "change") {
          const c = diffOverlay.change;
          return (
            <DiffOverlay
              title={`Changes · ${c.path}`}
              before={c.before}
              after={c.after}
              language="markdown"
              theme={theme}
              onClose={() => setDiffOverlay(null)}
            />
          );
        }
        return null;
      })()}

      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}

      <TweaksPanel title="Settings">
        <TweakSection label="Editor" />
        <TweakSlider
          label="Text width" value={tweaks.textWidth} min={480} max={1200} step={20} unit="px"
          onChange={(v) => setTweak("textWidth", v)}
        />
        <TweakSlider
          label="Font size" value={tweaks.fontSize} min={12} max={24} step={1} unit="px"
          onChange={(v) => setTweak("fontSize", v)}
        />
        <TweakSlider
          label="Line height" value={tweaks.lineHeight} min={1.2} max={2.2} step={0.05}
          onChange={(v) => setTweak("lineHeight", v)}
        />
      </TweaksPanel>
    </div>
  );
}

function SourceBadge(props) {
  const { badge, source, syncError, onOpenFolder, onReconnect, onDisconnect } = props;
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function onDocClick(e) {
      if (!ref.current) return;
      if (!ref.current.contains(e.target)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const dotClass = badge.state === "error"
    ? "wp-source-dot wp-source-dot--error"
    : badge.state === "syncing"
      ? "wp-source-dot wp-source-dot--syncing"
      : "wp-source-dot wp-source-dot--ok";

  return (
    <div className="wp-source" ref={ref}>
      <button className="wp-source-btn" onClick={() => setOpen(o => !o)} title="Workspace source">
        <span className={dotClass} aria-hidden></span>
        <span className="wp-source-kind">{badge.kind}</span>
        <span className="wp-source-label">{badge.label}</span>
        <span className="wp-source-chev" aria-hidden>▾</span>
      </button>
      {open && (
        <div className="wp-source-menu" role="menu">
          <div className="wp-source-menu-section">
            <div className="wp-source-menu-label">Current source</div>
            <div className="wp-source-menu-current">
              <span className={dotClass} aria-hidden></span>
              <span>{source.describe ? source.describe() : badge.label}</span>
            </div>
            {badge.state === "syncing" && <div className="wp-source-menu-note">Syncing…</div>}
            {badge.state === "error" && (
              <div className="wp-source-menu-note wp-source-menu-note--error">
                Sync error{syncError ? `: ${syncError}` : ""}
              </div>
            )}
          </div>
          <div className="wp-source-menu-section">
            <div className="wp-source-menu-label">Open</div>
            <button
              className="wp-source-menu-item"
              onClick={() => { setOpen(false); onOpenFolder(); }}
            >
              <span className="wp-source-menu-glyph" aria-hidden>📁</span>
              <span>
                <div className="wp-source-menu-item-title">Local folder…</div>
                <div className="wp-source-menu-item-sub">Open a folder on disk. Edits sync as .md files.</div>
              </span>
            </button>
          </div>
          {source.kind === "localFolder" && (
            <div className="wp-source-menu-section">
              <button className="wp-source-menu-row" onClick={() => { setOpen(false); onReconnect(); }}>
                Reconnect / re-grant permission
              </button>
              <button className="wp-source-menu-row wp-source-menu-row--danger" onClick={() => { setOpen(false); onDisconnect(); }}>
                Disconnect (back to browser storage)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
