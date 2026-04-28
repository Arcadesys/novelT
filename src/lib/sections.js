// Pure functions for splitting and reassembling a markdown document on `---`
// section breaks. Each section keeps a stable id across edits when possible.

const HR_RE = /^[ \t]*-{3,}[ \t]*$/gm;

export function splitSections(text) {
  if (text == null) text = "";
  const breaks = [];
  let m;
  HR_RE.lastIndex = 0;
  while ((m = HR_RE.exec(text)) !== null) {
    breaks.push({ start: m.index, end: m.index + m[0].length });
  }

  const sections = [];
  let cursor = 0;
  for (let i = 0; i <= breaks.length; i++) {
    const sectionEnd = i < breaks.length ? breaks[i].start : text.length;
    const body = text.slice(cursor, sectionEnd);
    sections.push({
      index: i,
      body,
      startOffset: cursor,
      endOffset: sectionEnd,
    });
    cursor = i < breaks.length ? breaks[i].end : text.length;
  }
  return sections;
}

export function wordCount(text) {
  if (!text) return 0;
  const stripped = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]\([^)]*\)/g, (m) => m.replace(/\([^)]*\)/, " "));
  const matches = stripped.match(/[A-Za-z0-9'’\-]+/g);
  return matches ? matches.length : 0;
}

export function firstNonEmptyLine(body) {
  const lines = body.split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    return line.replace(/^#{1,6}\s+/, "").replace(/^[>*\-+]\s+/, "");
  }
  return "";
}

export function summarize(body, maxLen = 80) {
  const first = firstNonEmptyLine(body);
  if (first.length <= maxLen) return first;
  return first.slice(0, maxLen - 1).trimEnd() + "…";
}

export function joinSections(bodies) {
  const cleaned = bodies.map((b, i) => {
    let s = b == null ? "" : String(b);
    if (i === 0) s = s.replace(/^\n+/, "");
    s = s.replace(/\s+$/g, "");
    return s;
  });
  return cleaned.join("\n\n---\n\n");
}

export function reorderSections(bodies, from, to) {
  if (from === to) return bodies.slice();
  const next = bodies.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
