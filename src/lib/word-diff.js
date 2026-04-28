// Word-level diff for inline manuscript change rendering.
//
// Tokenizes "before" and "after" into runs of (word | whitespace | punct),
// computes an LCS-based edit script, and returns a token array suitable for
// rendering as inline <ins>/<del>/text spans.

function tokenize(text) {
  if (!text) return [];
  const re = /(\s+|[A-Za-z0-9_’']+|[^\sA-Za-z0-9_’']+)/g;
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) out.push(m[0]);
  return out;
}

export function diff(beforeText, afterText) {
  const A = tokenize(beforeText || "");
  const B = tokenize(afterText || "");
  const n = A.length, m = B.length;

  if (n * m > 4_000_000) {
    const ops = [];
    if (n) ops.push({ type: "del", text: A.join("") });
    if (m) ops.push({ type: "add", text: B.join("") });
    return ops;
  }

  const dp = new Array(n + 1);
  for (let i = 0; i <= n; i++) dp[i] = new Int32Array(m + 1);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const raw = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { raw.push({ type: "eq", text: A[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { raw.push({ type: "del", text: A[i] }); i++; }
    else { raw.push({ type: "add", text: B[j] }); j++; }
  }
  while (i < n) { raw.push({ type: "del", text: A[i] }); i++; }
  while (j < m) { raw.push({ type: "add", text: B[j] }); j++; }

  const out = [];
  for (const op of raw) {
    const last = out[out.length - 1];
    if (last && last.type === op.type) last.text += op.text;
    else out.push({ ...op });
  }
  return out;
}

export function summarize(ops) {
  let added = 0, removed = 0;
  for (const o of ops) {
    if (o.type === "add") added += o.text.length;
    else if (o.type === "del") removed += o.text.length;
  }
  const wordsAdd = ops.filter(o => o.type === "add").reduce((s, o) => s + (o.text.match(/\S+/g) || []).length, 0);
  const wordsDel = ops.filter(o => o.type === "del").reduce((s, o) => s + (o.text.match(/\S+/g) || []).length, 0);
  return { added, removed, wordsAdded: wordsAdd, wordsRemoved: wordsDel };
}

export { tokenize };
