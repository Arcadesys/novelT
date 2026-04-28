// Procedurally synthesized typewriter sound effects via Web Audio.
//
// Latency notes — every choice here exists to keep keystroke->sound under
// one frame:
//  - Web Audio (HTMLAudioElement adds 50–100ms of playback start lag).
//  - Buffers are built once, in memory, on first user gesture; no fetch,
//    no decodeAudioData, no file IO on the hot path.
//  - playClick/playBell only allocate an AudioBufferSourceNode (cheap)
//    and call start(0). No awaits, no setTimeout.
//  - Light per-click pitch jitter so rapid typing doesn't sound robotic.

let ctx = null;
let clickBuf = null;
let bellBuf = null;
let masterGain = null;

function buildClick(ctx) {
  // ~35ms noise burst with a fast exponential decay and a low thunk —
  // approximates the mechanical strike of a typewriter typebar.
  const dur = 0.035;
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * dur);
  const buf = ctx.createBuffer(1, n, sr);
  const data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = Math.exp(-t * 140);
    const noise = (Math.random() * 2 - 1) * env;
    const thunk = Math.sin(2 * Math.PI * 220 * t) * env * 0.6;
    data[i] = (noise * 0.55 + thunk * 0.45) * 0.7;
  }
  return buf;
}

function buildBell(ctx) {
  // Carriage-return bell: a few inharmonic partials with a long decay.
  const dur = 0.7;
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * dur);
  const buf = ctx.createBuffer(1, n, sr);
  const data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = Math.exp(-t * 5.5);
    const sample =
      Math.sin(2 * Math.PI * 1480 * t) * 1.0 +
      Math.sin(2 * Math.PI * 1850 * t) * 0.55 +
      Math.sin(2 * Math.PI * 2400 * t) * 0.30;
    data[i] = sample * env * 0.18;
  }
  return buf;
}

// Idempotent. Call from a user gesture (keydown, click) so the
// AudioContext is allowed to start. After the first call, subsequent
// calls are essentially free.
export function ensureAudio() {
  if (ctx) {
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  masterGain = ctx.createGain();
  masterGain.gain.value = 0.6;
  masterGain.connect(ctx.destination);
  clickBuf = buildClick(ctx);
  bellBuf = buildBell(ctx);
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

export function playClick() {
  if (!ctx || !clickBuf) return;
  const src = ctx.createBufferSource();
  src.buffer = clickBuf;
  src.playbackRate.value = 0.92 + Math.random() * 0.18;
  src.connect(masterGain);
  src.start(0);
}

export function playBell() {
  if (!ctx || !bellBuf) return;
  const src = ctx.createBufferSource();
  src.buffer = bellBuf;
  src.connect(masterGain);
  src.start(0);
}

export function setVolume(v) {
  if (!masterGain) return;
  masterGain.gain.value = Math.max(0, Math.min(1, v));
}
