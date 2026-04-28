// Persistence + data model for the word processor.
//
// Data shape (v2):
//   workspace = {
//     manuscript: {
//       title: "Untitled Manuscript",
//       folders: [
//         { id, name, sheetIds: [sheetId, ...] }
//       ],
//     },
//     notes: { sheetIds: [sheetId, ...] },
//     sheets: { [sheetId]: { id, title, text, kind: "manuscript"|"note", updatedAt } },
//     activeSheetId: sheetId | null,
//   }
//
// Images live in their own storage key (data URLs by filename).
// We migrate v1 docs (single text blob) into a manuscript with one folder
// + one sheet on first load.

const WS_KEY = "wp::workspace::v2";
const IMG_KEY = "wp::images::v1";
const LEGACY_DOC_KEY = "wp::doc::v1";

export function uid(prefix) {
  return (
    (prefix || "id") +
    "_" +
    Date.now().toString(36) +
    "_" +
    Math.random().toString(36).slice(2, 8)
  );
}

function nowISO() { return new Date().toISOString(); }

function makeSheet({ id, title, text, kind }) {
  return {
    id: id || uid("sh"),
    title: title || "Untitled",
    text: text == null ? "" : text,
    kind: kind || "manuscript",
    updatedAt: nowISO(),
  };
}

function makeFolder({ id, name, sheetIds }) {
  return {
    id: id || uid("fo"),
    name: name || "New Folder",
    sheetIds: sheetIds || [],
  };
}

export function defaultWorkspace() {
  const introSheet = makeSheet({
    title: "Chapter 1",
    kind: "manuscript",
    text:
`# Chapter 1

Welcome to your draft. Each sheet here is one chunk of your manuscript —
a chapter, a scene, a fragment. Group them into folders on the left.

Drag images in. Use the chat panel on the right to ask Claude about your draft.
`,
  });
  const scratchNote = makeSheet({
    title: "Ideas",
    kind: "note",
    text:
`# Ideas

Notes live here until they're ready to belong to the manuscript.
Click + Note to add a new one.
`,
  });
  return {
    manuscript: {
      title: "Untitled Manuscript",
      folders: [makeFolder({ name: "Part One", sheetIds: [introSheet.id] })],
    },
    notes: { sheetIds: [scratchNote.id] },
    sheets: {
      [introSheet.id]: introSheet,
      [scratchNote.id]: scratchNote,
    },
    activeSheetId: introSheet.id,
  };
}

function migrateFromV1() {
  try {
    const raw = localStorage.getItem(LEGACY_DOC_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.text !== "string") return null;
    const sheet = makeSheet({
      title: parsed.title || "Imported Draft",
      kind: "manuscript",
      text: parsed.text,
    });
    return {
      manuscript: {
        title: parsed.title || "Untitled Manuscript",
        folders: [makeFolder({ name: "Imported", sheetIds: [sheet.id] })],
      },
      notes: { sheetIds: [] },
      sheets: { [sheet.id]: sheet },
      activeSheetId: sheet.id,
    };
  } catch (e) {
    console.warn("v1 migration failed", e);
    return null;
  }
}

export function loadWorkspace() {
  try {
    const raw = localStorage.getItem(WS_KEY);
    if (raw) {
      const ws = JSON.parse(raw);
      if (ws && ws.sheets && ws.manuscript) return ws;
    }
  } catch (e) {
    console.warn("loadWorkspace failed", e);
  }
  const migrated = migrateFromV1();
  if (migrated) {
    saveWorkspace(migrated);
    return migrated;
  }
  const fresh = defaultWorkspace();
  saveWorkspace(fresh);
  return fresh;
}

export function saveWorkspace(ws) {
  try {
    localStorage.setItem(WS_KEY, JSON.stringify(ws));
  } catch (e) {
    console.warn("saveWorkspace failed", e);
  }
}

export function loadImages() {
  try {
    const raw = localStorage.getItem(IMG_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch (e) {
    return {};
  }
}

export function saveImages(map) {
  try {
    localStorage.setItem(IMG_KEY, JSON.stringify(map));
  } catch (e) {
    console.warn("saveImages failed (likely quota exceeded)", e);
  }
}

export function dataUrlToBlob(dataUrl) {
  const [meta, b64] = dataUrl.split(",");
  const mimeMatch = /data:([^;]+);base64/.exec(meta);
  const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
}

export function extForMime(mime) {
  if (!mime) return "bin";
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/svg+xml") return "svg";
  const m = /^image\/([a-z0-9+]+)/i.exec(mime);
  return m ? m[1].replace("+xml", "") : "bin";
}

export function slugify(name) {
  return (name || "image")
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "image";
}

export function uniqueName(base, ext, existingNames) {
  let candidate = `${base}.${ext}`;
  let n = 2;
  while (existingNames.has(candidate)) {
    candidate = `${base}-${n}.${ext}`;
    n++;
  }
  return candidate;
}

function clone(ws) {
  return JSON.parse(JSON.stringify(ws));
}

export function addSheetToFolder(ws, folderId, opts) {
  const next = clone(ws);
  const sheet = makeSheet({ kind: "manuscript", title: (opts && opts.title) || "New Sheet", text: (opts && opts.text) || "" });
  next.sheets[sheet.id] = sheet;
  const folder = next.manuscript.folders.find(f => f.id === folderId);
  if (folder) folder.sheetIds.push(sheet.id);
  next.activeSheetId = sheet.id;
  return next;
}

export function addFolder(ws, name) {
  const next = clone(ws);
  next.manuscript.folders.push(makeFolder({ name: name || "New Folder", sheetIds: [] }));
  return next;
}

export function addNote(ws, opts) {
  const next = clone(ws);
  const sheet = makeSheet({ kind: "note", title: (opts && opts.title) || "New Note", text: (opts && opts.text) || "" });
  next.sheets[sheet.id] = sheet;
  next.notes.sheetIds.unshift(sheet.id);
  next.activeSheetId = sheet.id;
  return next;
}

export function deleteSheet(ws, sheetId) {
  const next = clone(ws);
  delete next.sheets[sheetId];
  for (const f of next.manuscript.folders) {
    f.sheetIds = f.sheetIds.filter(id => id !== sheetId);
  }
  next.notes.sheetIds = next.notes.sheetIds.filter(id => id !== sheetId);
  if (next.activeSheetId === sheetId) {
    const firstFolder = next.manuscript.folders[0];
    next.activeSheetId =
      (firstFolder && firstFolder.sheetIds[0]) ||
      next.notes.sheetIds[0] ||
      null;
  }
  return next;
}

export function deleteFolder(ws, folderId) {
  const next = clone(ws);
  const folder = next.manuscript.folders.find(f => f.id === folderId);
  if (!folder) return next;
  for (const sid of folder.sheetIds) {
    const sh = next.sheets[sid];
    if (sh) {
      sh.kind = "note";
      next.notes.sheetIds.unshift(sid);
    }
  }
  next.manuscript.folders = next.manuscript.folders.filter(f => f.id !== folderId);
  return next;
}

export function renameFolder(ws, folderId, name) {
  const next = clone(ws);
  const folder = next.manuscript.folders.find(f => f.id === folderId);
  if (folder) folder.name = name;
  return next;
}

export function renameSheet(ws, sheetId, title) {
  const next = clone(ws);
  if (next.sheets[sheetId]) next.sheets[sheetId].title = title;
  return next;
}

export function setSheetText(ws, sheetId, text) {
  const next = clone(ws);
  if (next.sheets[sheetId]) {
    next.sheets[sheetId].text = text;
    next.sheets[sheetId].updatedAt = nowISO();
  }
  return next;
}

export function setActiveSheet(ws, sheetId) {
  if (ws.activeSheetId === sheetId) return ws;
  const next = clone(ws);
  next.activeSheetId = sheetId;
  return next;
}

export function setManuscriptTitle(ws, title) {
  const next = clone(ws);
  next.manuscript.title = title;
  return next;
}

export function moveSheet(ws, sheetId, toContainerId, toIndex) {
  const next = clone(ws);
  let removed = false;
  for (const f of next.manuscript.folders) {
    const i = f.sheetIds.indexOf(sheetId);
    if (i !== -1) { f.sheetIds.splice(i, 1); removed = true; break; }
  }
  if (!removed) {
    const i = next.notes.sheetIds.indexOf(sheetId);
    if (i !== -1) next.notes.sheetIds.splice(i, 1);
  }
  if (toContainerId === "__notes__") {
    const idx = Math.max(0, Math.min(toIndex, next.notes.sheetIds.length));
    next.notes.sheetIds.splice(idx, 0, sheetId);
    if (next.sheets[sheetId]) next.sheets[sheetId].kind = "note";
  } else {
    const folder = next.manuscript.folders.find(f => f.id === toContainerId);
    if (folder) {
      const idx = Math.max(0, Math.min(toIndex, folder.sheetIds.length));
      folder.sheetIds.splice(idx, 0, sheetId);
      if (next.sheets[sheetId]) next.sheets[sheetId].kind = "manuscript";
    }
  }
  return next;
}

export function moveFolder(ws, folderId, toIndex) {
  const next = clone(ws);
  const i = next.manuscript.folders.findIndex(f => f.id === folderId);
  if (i === -1) return next;
  const [f] = next.manuscript.folders.splice(i, 1);
  const idx = Math.max(0, Math.min(toIndex, next.manuscript.folders.length));
  next.manuscript.folders.splice(idx, 0, f);
  return next;
}

export function compileManuscript(ws) {
  const parts = [];
  for (const folder of ws.manuscript.folders) {
    for (const sid of folder.sheetIds) {
      const sh = ws.sheets[sid];
      if (sh) parts.push(sh.text || "");
    }
  }
  return parts.join("\n\n---\n\n");
}
