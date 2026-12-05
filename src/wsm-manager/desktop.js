"use strict";
// The whole macOS screen inside WSM Manager: frames from wsmd, mouse and keyboard sent back.
const canvas = document.getElementById("screen");
const statusText = document.getElementById("desk-status");

// Same mapping as app windows: Windows Ctrl is Command, the Windows key is Control.
const KEYS = {
  Enter: "ret", NumpadEnter: "kp_enter", Tab: "tab", Space: "spc", Backspace: "backspace", Escape: "esc",
  Delete: "delete", Insert: "insert", Home: "home", End: "end", PageUp: "pgup", PageDown: "pgdn",
  ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", CapsLock: "caps_lock",
  ControlLeft: "meta_l", ControlRight: "meta_r", MetaLeft: "ctrl", MetaRight: "ctrl_r",
  ShiftLeft: "shift", ShiftRight: "shift_r", AltLeft: "alt", AltRight: "alt_r",
  Semicolon: "semicolon", Equal: "equal", Comma: "comma", Minus: "minus", Period: "dot", Slash: "slash",
  Backquote: "grave_accent", BracketLeft: "bracket_left", Backslash: "backslash",
  BracketRight: "bracket_right", Quote: "apostrophe", IntlBackslash: "less",
  NumpadMultiply: "kp_multiply", NumpadAdd: "kp_add", NumpadSubtract: "kp_subtract",
  NumpadDecimal: "kp_decimal", NumpadDivide: "kp_divide",
};
function qcode(code) {
  if (/^Key[A-Z]$/.test(code)) return code[3].toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code[5];
  if (/^F([1-9]|1[0-2])$/.test(code)) return code.toLowerCase();
  if (/^Numpad[0-9]$/.test(code)) return "kp_" + code[6];
  return KEYS[code];
}

// Input goes out in order, one request at a time; pointer moves that pile up are merged.
let queue = [], sending = false;
function send(line) {
  if (line[0] === "m" && queue.length && queue[queue.length - 1][0] === "m") queue.pop();
  queue.push(line);
  flush();
}
async function flush() {
  if (sending || !queue.length) return;
  sending = true;
  const body = queue.join("\n"); queue = [];
  try { await fetch("/api/desktop/input", { method: "POST", body }); }
  catch { statusText.textContent = "Couldn't send input to macOS."; }
  sending = false;
  flush();
}

// ---------- keyboard ----------
const held = new Set();
function key(code, down) {
  if (down) held.add(code); else held.delete(code);
  send(`k ${code} ${down ? 1 : 0}`);
}
addEventListener("keydown", (e) => {
  const code = qcode(e.code);
  if (!code) return;
  e.preventDefault();
  // AltGr arrives as Ctrl then right Alt: drop the Ctrl (Command in macOS).
  if (e.key === "AltGraph" && held.has("meta_l")) key("meta_l", false);
  key(code, true);
});
addEventListener("keyup", (e) => {
  const code = qcode(e.code);
  if (!code) return;
  e.preventDefault();
  if (held.has(code)) key(code, false);
});

// ---------- mouse ----------
const BUTTONS = ["left", "middle", "right"];
const pressed = new Set();
let pointer = "0 0";
// The canvas is letterboxed (object-fit: contain); map to 0..32767 across the Mac screen.
function position(e) {
  const r = canvas.getBoundingClientRect();
  const scale = Math.min(r.width / canvas.width, r.height / canvas.height);
  const w = canvas.width * scale, h = canvas.height * scale;
  const clamp = (v) => Math.round(Math.max(0, Math.min(1, v)) * 32767);
  return `${clamp((e.clientX - r.left - (r.width - w) / 2) / w)} ${clamp((e.clientY - r.top - (r.height - h) / 2) / h)}`;
}
canvas.addEventListener("pointermove", (e) => { pointer = position(e); send(`m ${pointer}`); });
canvas.addEventListener("pointerdown", (e) => {
  const b = BUTTONS[e.button];
  if (!b) return;
  e.preventDefault(); canvas.focus(); canvas.setPointerCapture(e.pointerId);
  pointer = position(e); pressed.add(b); send(`d ${pointer} ${b}`);
});
canvas.addEventListener("pointerup", (e) => {
  const b = BUTTONS[e.button];
  if (!b || !pressed.delete(b)) return;
  pointer = position(e); send(`u ${pointer} ${b}`);
});
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
let wheel = 0;
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  wheel += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
  while (Math.abs(wheel) >= 100) {
    send(`w ${position(e)} ${wheel < 0 ? "up" : "down"}`);
    wheel -= Math.sign(wheel) * 100;
  }
}, { passive: false });

// Nothing may stay held down in macOS when this window loses focus or the page closes.
function releaseAll() {
  for (const code of [...held]) key(code, false);
  for (const b of [...pressed]) { pressed.delete(b); send(`u ${pointer} ${b}`); }
}
addEventListener("blur", releaseAll);
addEventListener("pagehide", () => {
  const lines = [...queue, ...[...held].map((c) => `k ${c} 0`), ...[...pressed].map((b) => `u ${pointer} ${b}`)];
  if (lines.length) fetch("/api/desktop/input", { method: "POST", body: lines.join("\n"), keepalive: true });
});

for (const button of document.querySelectorAll("[data-combo]")) {
  button.onclick = () => {
    const codes = button.dataset.combo.split(" ");
    for (const c of codes) send(`k ${c} 1`);
    for (const c of [...codes].reverse()) send(`k ${c} 0`);
    canvas.focus();
  };
}

// ---------- screen ----------
const context = canvas.getContext("2d");
async function frame() {
  if (!document.hidden) {
    try {
      const r = await fetch("/api/desktop/frame", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const image = await createImageBitmap(await r.blob());
      if (canvas.width !== image.width || canvas.height !== image.height) {
        canvas.width = image.width; canvas.height = image.height;
      }
      context.drawImage(image, 0, 0);
      image.close();
      statusText.textContent = "macOS desktop · click the screen to type";
    } catch {
      statusText.textContent = "Waiting for macOS…";
      await new Promise((done) => setTimeout(done, 1500));
    }
  }
  setTimeout(frame, 100);
}

fetch("/api/vm/start", { method: "POST" }).catch(() => {});   // wake a sleeping runtime
canvas.focus();
frame();
