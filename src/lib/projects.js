// Projects store: list of recent project folders + multi-handle IndexedDB.
//
// A "project" is a directory the user has granted us access to via the File
// System Access API. We store the FileSystemDirectoryHandle in IndexedDB,
// keyed by a stable project id, and a sidecar record in localStorage with
// display metadata (name, last opened, pinned).

const DB_NAME = "wp-handles";
const STORE = "handles";
const META_KEY = "wp::projects::v1";

function uid() { return "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8); }

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putHandle(id, handle) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(handle, id);
  await new Promise((r) => { tx.oncomplete = r; tx.onerror = r; });
  db.close();
}

export async function getHandle(id) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(id);
    const h = await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    db.close();
    return h || null;
  } catch (e) { return null; }
}

export async function deleteHandle(id) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    await new Promise((r) => { tx.oncomplete = r; tx.onerror = r; });
    db.close();
  } catch (e) {}
}

function loadMeta() {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return { activeId: null, projects: [] };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { activeId: null, projects: [] };
    return {
      activeId: parsed.activeId || null,
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
    };
  } catch (e) { return { activeId: null, projects: [] }; }
}

function saveMeta(meta) {
  try { localStorage.setItem(META_KEY, JSON.stringify(meta)); }
  catch (e) { console.warn("saveMeta failed", e); }
}

export function listProjects() { return loadMeta().projects.slice(); }
export function getActiveId() { return loadMeta().activeId; }
export function setActiveId(id) {
  const meta = loadMeta();
  meta.activeId = id || null;
  saveMeta(meta);
}

export function findProject(id) {
  return loadMeta().projects.find((p) => p.id === id) || null;
}

export function upsertProject(p) {
  const meta = loadMeta();
  const i = meta.projects.findIndex((x) => x.id === p.id);
  if (i >= 0) meta.projects[i] = { ...meta.projects[i], ...p };
  else meta.projects.unshift(p);
  saveMeta(meta);
}

export function touchProject(id) {
  const meta = loadMeta();
  const p = meta.projects.find((x) => x.id === id);
  if (p) {
    p.lastOpenedAt = Date.now();
    saveMeta(meta);
  }
}

export function renameProject(id, name) {
  const meta = loadMeta();
  const p = meta.projects.find((x) => x.id === id);
  if (p) {
    p.name = (name || "Untitled").trim() || "Untitled";
    saveMeta(meta);
  }
}

export function pinProject(id, pinned) {
  const meta = loadMeta();
  const p = meta.projects.find((x) => x.id === id);
  if (p) {
    p.pinned = !!pinned;
    saveMeta(meta);
  }
}

export async function removeProject(id) {
  const meta = loadMeta();
  meta.projects = meta.projects.filter((p) => p.id !== id);
  if (meta.activeId === id) meta.activeId = null;
  saveMeta(meta);
  await deleteHandle(id);
}

export async function registerFolderAsProject(handle, opts) {
  opts = opts || {};
  const id = opts.id || uid();
  await putHandle(id, handle);
  upsertProject({
    id,
    name: opts.name || handle.name || "Project",
    lastOpenedAt: Date.now(),
    createdAt: Date.now(),
    pinned: false,
  });
  setActiveId(id);
  return id;
}

export async function ensurePermission(handle, mode) {
  if (!handle || !handle.queryPermission) return true;
  const opts = { mode: mode || "readwrite" };
  let p = await handle.queryPermission(opts);
  if (p === "granted") return true;
  p = await handle.requestPermission(opts);
  return p === "granted";
}
