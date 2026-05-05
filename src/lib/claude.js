const KEY_STORAGE = "wp::claude-api-key::v1";

export function getApiKey() {
  try { return localStorage.getItem(KEY_STORAGE) || ""; } catch { return ""; }
}

export function setApiKey(key) {
  try { localStorage.setItem(KEY_STORAGE, key); } catch {}
}

export function clearApiKey() {
  try { localStorage.removeItem(KEY_STORAGE); } catch {}
}

export async function complete({ messages, system, model, max_tokens }) {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error("No API key set. Open Settings (⚙) to add your Anthropic API key.");

  const body = { messages };
  if (system) body.system = system;
  if (model) body.model = model;
  if (max_tokens) body.max_tokens = max_tokens;

  const res = await fetch("/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.text ?? "";
}
