// Local "git": commit store + working-tree diff. Snapshots are stored in
// localStorage. Each commit is { id, message, timestamp, files: { path: text } }.
// HEAD = the most recent commit id; the workspace state is the "working tree".

import * as WPSources from "./sources.js";

const COMMITS_KEY = "wp::git::commits::v1";
const HEAD_KEY = "wp::git::head::v1";

function uid() { return "c_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8); }

export function loadCommits() {
  try { return JSON.parse(localStorage.getItem(COMMITS_KEY) || "[]") || []; }
  catch (e) { return []; }
}
function saveCommits(list) {
  try { localStorage.setItem(COMMITS_KEY, JSON.stringify(list)); }
  catch (e) { console.warn("commit save failed", e); }
}
export function getHead() {
  try { return localStorage.getItem(HEAD_KEY) || null; }
  catch (e) { return null; }
}
function setHead(id) {
  try { id ? localStorage.setItem(HEAD_KEY, id) : localStorage.removeItem(HEAD_KEY); }
  catch (e) {}
}

function safe(s, fb) {
  const t = (s || fb || "untitled").replace(/[^a-z0-9\-_ ]/gi, "").trim();
  return t || (fb || "untitled");
}

export function workspaceToFiles(ws) {
  const files = {};
  ws.manuscript.folders.forEach((folder) => {
    const fName = safe(folder.name, "Folder");
    folder.sheetIds.forEach((sid, i) => {
      const sh = ws.sheets[sid];
      if (!sh) return;
      const file = `${fName}/${String(i + 1).padStart(2, "0")} ${safe(sh.title, "Sheet")}.md`;
      files[file] = sh.text || "";
    });
  });
  ws.notes.sheetIds.forEach((sid, i) => {
    const sh = ws.sheets[sid];
    if (!sh) return;
    const file = `notes/${String(i + 1).padStart(2, "0")} ${safe(sh.title, "Note")}.md`;
    files[file] = sh.text || "";
  });
  if (WPSources && WPSources.compileManuscriptJson) {
    files["manuscript.json"] = JSON.stringify(WPSources.compileManuscriptJson(ws), null, 2);
  }
  return files;
}

export function workspacePathToSheetMap(ws) {
  const out = {};
  ws.manuscript.folders.forEach((folder) => {
    const fName = safe(folder.name, "Folder");
    folder.sheetIds.forEach((sid, i) => {
      const sh = ws.sheets[sid];
      if (!sh) return;
      out[`${fName}/${String(i + 1).padStart(2, "0")} ${safe(sh.title, "Sheet")}.md`] = { sheetId: sid, kind: "manuscript" };
    });
  });
  ws.notes.sheetIds.forEach((sid, i) => {
    const sh = ws.sheets[sid];
    if (!sh) return;
    out[`notes/${String(i + 1).padStart(2, "0")} ${safe(sh.title, "Note")}.md`] = { sheetId: sid, kind: "note" };
  });
  return out;
}

export function headFiles() {
  const id = getHead();
  if (!id) return {};
  const c = loadCommits().find(x => x.id === id);
  return c ? c.files : {};
}

export function commit(ws, message) {
  const files = workspaceToFiles(ws);
  const c = {
    id: uid(),
    message: (message || "Untitled commit").trim(),
    timestamp: new Date().toISOString(),
    files,
  };
  const list = loadCommits();
  list.unshift(c);
  saveCommits(list);
  setHead(c.id);
  return c;
}

export function diffFilesAgainstHead(ws) {
  const cur = workspaceToFiles(ws);
  const base = headFiles();
  const allPaths = new Set([...Object.keys(cur), ...Object.keys(base)]);
  const out = [];
  for (const path of allPaths) {
    const before = base[path];
    const after = cur[path];
    if (before === undefined && after !== undefined) {
      out.push({ path, status: "A", before: "", after });
    } else if (before !== undefined && after === undefined) {
      out.push({ path, status: "D", before, after: "" });
    } else if (before !== after) {
      out.push({ path, status: "M", before, after });
    }
  }
  out.sort((a, b) => a.path.localeCompare(b.path));
  return out;
}

export function initIfNeeded(ws) {
  if (!getHead()) {
    commit(ws, "Initial snapshot");
  }
}

export function reset() {
  saveCommits([]);
  setHead(null);
}

export function diffLines(a, b) {
  const A = (a || "").split("\n");
  const B = (b || "").split("\n");
  const n = A.length, m = B.length;
  const dp = new Array(n + 1);
  for (let i = 0; i <= n; i++) dp[i] = new Int32Array(m + 1);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { ops.push({ type: "eq", line: A[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ type: "del", line: A[i] }); i++; }
    else { ops.push({ type: "add", line: B[j] }); j++; }
  }
  while (i < n) { ops.push({ type: "del", line: A[i] }); i++; }
  while (j < m) { ops.push({ type: "add", line: B[j] }); j++; }
  return ops;
}

export function summarizeDiff(ops) {
  let add = 0, del = 0;
  for (const o of ops) { if (o.type === "add") add++; else if (o.type === "del") del++; }
  return { added: add, removed: del };
}
