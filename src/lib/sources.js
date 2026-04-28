// Workspace sources — pluggable backends for reading/writing the manuscript.
// LocalStorage (default), LocalFolder (File System Access API), GitHub (TBD).

import * as S from "./storage.js";

function safeFs(s, fallback) {
  const t = (s || fallback || "untitled").replace(/[^a-z0-9\-_ ]/gi, "").trim();
  return t || (fallback || "untitled");
}

function fileNameForSheet(sheet, index) {
  return `${String(index + 1).padStart(2, "0")} ${safeFs(sheet.title, "Sheet")}.md`;
}

export function compileManuscriptJson(ws) {
  return {
    version: 1,
    title: ws.manuscript.title,
    folders: ws.manuscript.folders.map(f => ({
      id: f.id,
      name: f.name,
      sheets: f.sheetIds.map((sid, i) => {
        const sh = ws.sheets[sid];
        return {
          id: sid,
          title: sh ? sh.title : "Untitled",
          file: `${safeFs(f.name, "Folder")}/${fileNameForSheet(sh || { title: "Untitled" }, i)}`,
        };
      }),
    })),
    notes: ws.notes.sheetIds.map((sid, i) => {
      const sh = ws.sheets[sid];
      return {
        id: sid,
        title: sh ? sh.title : "Untitled",
        file: `notes/${fileNameForSheet(sh || { title: "Untitled" }, i)}`,
      };
    }),
    activeSheetId: ws.activeSheetId,
  };
}

export function workspaceFromJson(json, sheetTextByPath) {
  const ws = {
    manuscript: {
      title: json.title || "Untitled Manuscript",
      folders: (json.folders || []).map(f => ({
        id: f.id || S.uid("fo"),
        name: f.name || "Folder",
        sheetIds: (f.sheets || []).map(s => s.id),
      })),
    },
    notes: { sheetIds: (json.notes || []).map(s => s.id) },
    sheets: {},
    activeSheetId: json.activeSheetId || null,
  };
  (json.folders || []).forEach(f => {
    (f.sheets || []).forEach(s => {
      ws.sheets[s.id] = {
        id: s.id,
        title: s.title || "Untitled",
        text: sheetTextByPath[s.file] || "",
        kind: "manuscript",
        updatedAt: new Date().toISOString(),
      };
    });
  });
  (json.notes || []).forEach(s => {
    ws.sheets[s.id] = {
      id: s.id,
      title: s.title || "Untitled",
      text: sheetTextByPath[s.file] || "",
      kind: "note",
      updatedAt: new Date().toISOString(),
    };
  });
  if (!ws.activeSheetId) {
    const first = ws.manuscript.folders[0];
    ws.activeSheetId = (first && first.sheetIds[0]) || ws.notes.sheetIds[0] || null;
  }
  return ws;
}

export class LocalStorageSource {
  constructor() {
    this.kind = "localStorage";
    this.label = "Local browser storage";
  }
  async load() { return S.loadWorkspace(); }
  async saveAll(ws) { S.saveWorkspace(ws); }
  async saveStructure(ws) { S.saveWorkspace(ws); }
  async saveSheet(ws, _id) { S.saveWorkspace(ws); }
  async saveImage(name, dataUrl) {
    const all = S.loadImages() || {};
    all[name] = dataUrl;
    S.saveImages(all);
  }
  async loadImages() { return S.loadImages() || {}; }
  isWritable() { return true; }
  describe() { return "Browser storage"; }
}

export function fsaSupported() {
  return typeof window.showDirectoryPicker === "function";
}

async function ensureRWPermission(handle) {
  const opts = { mode: "readwrite" };
  if ((await handle.queryPermission(opts)) === "granted") return true;
  return (await handle.requestPermission(opts)) === "granted";
}

async function readTextFile(dirHandle, name) {
  try {
    const fh = await dirHandle.getFileHandle(name);
    const file = await fh.getFile();
    return await file.text();
  } catch (e) { return null; }
}
async function writeTextFile(dirHandle, name, text) {
  const fh = await dirHandle.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
}
async function writeBlobFile(dirHandle, name, blob) {
  const fh = await dirHandle.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
}
async function readBlobFile(dirHandle, name) {
  try {
    const fh = await dirHandle.getFileHandle(name);
    return await fh.getFile();
  } catch (e) { return null; }
}
async function getOrCreateDir(parent, name) {
  return await parent.getDirectoryHandle(name, { create: true });
}
async function tryGetDir(parent, name) {
  try { return await parent.getDirectoryHandle(name); } catch (e) { return null; }
}

async function readFolderRecursive(dir, prefix, out) {
  for await (const entry of dir.values()) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === "file") {
      if (/\.md$/i.test(entry.name)) {
        const f = await entry.getFile();
        out[path] = await f.text();
      }
    } else if (entry.kind === "directory") {
      await readFolderRecursive(entry, path, out);
    }
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

export class LocalFolderSource {
  constructor(rootHandle) {
    this.kind = "localFolder";
    this.rootHandle = rootHandle;
    this.label = rootHandle.name;
    this._lastWrittenFiles = new Set();
  }
  isWritable() { return true; }
  describe() { return `Folder · ${this.rootHandle.name}`; }

  static async pick() {
    if (!fsaSupported()) throw new Error("Your browser doesn't support opening local folders. Try Chrome or Edge.");
    const handle = await window.showDirectoryPicker({ mode: "readwrite" });
    return new LocalFolderSource(handle);
  }

  async permission() { return await ensureRWPermission(this.rootHandle); }

  async load() {
    await this.permission();
    const root = this.rootHandle;
    const jsonText = await readTextFile(root, "manuscript.json");
    const allText = {};
    await readFolderRecursive(root, "", allText);

    let json = null;
    if (jsonText) {
      try { json = JSON.parse(jsonText); } catch (e) { console.warn("manuscript.json parse failed", e); }
    }
    if (!json) json = await this._scaffoldFromMarkdown(allText);
    return workspaceFromJson(json, allText);
  }

  async _scaffoldFromMarkdown(allText) {
    const folders = {};
    const notes = [];
    for (const path of Object.keys(allText)) {
      const parts = path.split("/");
      if (parts.length === 1) {
        notes.push({
          id: S.uid("sh"),
          title: parts[0].replace(/\.md$/i, ""),
          file: parts[0],
        });
      } else {
        const top = parts[0];
        if (top === "notes") {
          notes.push({
            id: S.uid("sh"),
            title: parts.slice(1).join("/").replace(/\.md$/i, ""),
            file: path,
          });
        } else {
          (folders[top] || (folders[top] = [])).push({
            id: S.uid("sh"),
            title: parts.slice(1).join("/").replace(/\.md$/i, ""),
            file: path,
          });
        }
      }
    }
    const folderList = Object.keys(folders).map(name => ({
      id: S.uid("fo"),
      name,
      sheets: folders[name],
    }));
    if (folderList.length === 0 && notes.length === 0) {
      const fresh = S.defaultWorkspace();
      return compileManuscriptJson(fresh);
    }
    const first = (folderList[0] && folderList[0].sheets[0]) || notes[0];
    return {
      version: 1,
      title: this.rootHandle.name,
      folders: folderList,
      notes,
      activeSheetId: first ? first.id : null,
    };
  }

  _planPaths(ws) {
    const plan = [];
    ws.manuscript.folders.forEach(folder => {
      const folderName = safeFs(folder.name, "Folder");
      folder.sheetIds.forEach((sid, i) => {
        const sh = ws.sheets[sid];
        if (!sh) return;
        plan.push({ sheetId: sid, path: `${folderName}/${fileNameForSheet(sh, i)}`, text: sh.text || "" });
      });
    });
    ws.notes.sheetIds.forEach((sid, i) => {
      const sh = ws.sheets[sid];
      if (!sh) return;
      plan.push({ sheetId: sid, path: `notes/${fileNameForSheet(sh, i)}`, text: sh.text || "" });
    });
    return plan;
  }

  async _writeJson(ws) {
    const json = compileManuscriptJson(ws);
    const plan = this._planPaths(ws);
    json.folders.forEach((f) => {
      f.sheets.forEach((s) => {
        const p = plan.find(x => x.sheetId === s.id);
        if (p) s.file = p.path;
      });
    });
    json.notes.forEach(s => {
      const p = plan.find(x => x.sheetId === s.id);
      if (p) s.file = p.path;
    });
    await writeTextFile(this.rootHandle, "manuscript.json", JSON.stringify(json, null, 2));
    return json;
  }

  async saveAll(ws) {
    await this.permission();
    const json = await this._writeJson(ws);
    const plan = this._planPaths(ws);
    const desired = new Set(plan.map(p => p.path));

    for (const item of plan) {
      const [sub, ...rest] = item.path.split("/");
      const fname = rest.join("/");
      const dir = await getOrCreateDir(this.rootHandle, sub);
      await writeTextFile(dir, fname, item.text);
    }

    const topDirs = new Set(plan.map(p => p.path.split("/")[0]));
    for (const dirName of topDirs) {
      const dir = await tryGetDir(this.rootHandle, dirName);
      if (!dir) continue;
      for await (const entry of dir.values()) {
        if (entry.kind !== "file") continue;
        if (!/\.md$/i.test(entry.name)) continue;
        const path = `${dirName}/${entry.name}`;
        if (!desired.has(path)) {
          try { await dir.removeEntry(entry.name); } catch (e) {}
        }
      }
    }

    for await (const entry of this.rootHandle.values()) {
      if (entry.kind !== "directory") continue;
      if (entry.name === "images" || entry.name === "notes") continue;
      if (!topDirs.has(entry.name)) {
        let hasMd = false;
        for await (const e of entry.values()) {
          if (e.kind === "file" && /\.md$/i.test(e.name)) { hasMd = true; break; }
        }
        if (!hasMd) {
          try { await this.rootHandle.removeEntry(entry.name, { recursive: false }); } catch (e) {}
        }
      }
    }

    this._lastWrittenFiles = desired;
    return json;
  }

  async saveStructure(ws) { return this.saveAll(ws); }

  async saveSheet(ws, sheetId) {
    await this.permission();
    const plan = this._planPaths(ws);
    const item = plan.find(p => p.sheetId === sheetId);
    if (!item) return;
    const [sub, ...rest] = item.path.split("/");
    const fname = rest.join("/");
    const dir = await getOrCreateDir(this.rootHandle, sub);
    await writeTextFile(dir, fname, item.text);
    await this._writeJson(ws);
  }

  async saveImage(name, dataUrl) {
    await this.permission();
    const dir = await getOrCreateDir(this.rootHandle, "images");
    const blob = S.dataUrlToBlob(dataUrl);
    await writeBlobFile(dir, name, blob);
  }

  async loadImages() {
    try {
      await this.permission();
      const dir = await tryGetDir(this.rootHandle, "images");
      if (!dir) return {};
      const out = {};
      for await (const entry of dir.values()) {
        if (entry.kind !== "file") continue;
        const blob = await readBlobFile(dir, entry.name);
        if (blob) out[entry.name] = await blobToDataUrl(blob);
      }
      return out;
    } catch (e) {
      console.warn("loadImages from folder failed", e);
      return {};
    }
  }
}
