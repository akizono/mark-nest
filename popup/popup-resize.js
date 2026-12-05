/**
 * Popup resize handles.
 *
 * A Chrome action popup cannot be resized by the OS, but Chrome re-fits the
 * popup window to the document size whenever it changes (hard limits: 800x600).
 * So resizing works by driving the `--popup-w` / `--popup-h` CSS variables that
 * size <html>/<body>, and persisting the result:
 *   - localStorage  → synchronous cache, read by popup-size-boot.js before paint
 *   - chrome.storage.local → mirror in the normal config namespace
 */
import { CONFIG_KEYS, getConfig, setConfig } from '../scripts/config.js';

const LIMITS = { minW: 320, minH: 360, maxW: 800, maxH: 600 };
const DEFAULT_SIZE = { w: 380, h: 560 };
const CACHE_KEY = 'marknest.popupSize';
const WRITE_THROTTLE = 300;

const root = document.documentElement;

let size = { ...DEFAULT_SIZE };
let drag = null;
let tipEl = null;
let tipTimer = 0;
let pendingWrite = null;
let writeTimer = 0;

const clampW = (w) => Math.min(LIMITS.maxW, Math.max(LIMITS.minW, Math.round(w)));
const clampH = (h) => Math.min(LIMITS.maxH, Math.max(LIMITS.minH, Math.round(h)));

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (Number.isFinite(value?.w) && Number.isFinite(value?.h)) {
      return { w: clampW(value.w), h: clampH(value.h) };
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

function writeCache(value) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(value));
  } catch {
    // ignore quota / private-mode failures
  }
}

/** Applies a size (clamped) to the document and returns the effective value. */
export function applyPopupSize(w, h) {
  size = { w: clampW(w), h: clampH(h) };
  root.style.setProperty('--popup-w', `${size.w}px`);
  root.style.setProperty('--popup-h', `${size.h}px`);
  return { ...size };
}

export function getPopupSize() {
  return { ...size };
}

function flushWrite() {
  if (!pendingWrite) return;
  const value = pendingWrite;
  pendingWrite = null;
  setConfig({ [CONFIG_KEYS.popupSize]: value }).catch(() => {});
}

function persist(immediate = false) {
  writeCache(size);
  pendingWrite = { ...size };
  if (immediate) {
    clearTimeout(writeTimer);
    writeTimer = 0;
    flushWrite();
    return;
  }
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = 0;
    flushWrite();
  }, WRITE_THROTTLE);
}

function showTip() {
  if (!tipEl) return;
  clearTimeout(tipTimer);
  tipEl.textContent = `${size.w} × ${size.h}`;
  tipEl.classList.remove('hidden');
}

function hideTip(delay = 0) {
  if (!tipEl) return;
  clearTimeout(tipTimer);
  if (!delay) {
    tipEl.classList.add('hidden');
    return;
  }
  tipTimer = setTimeout(() => tipEl.classList.add('hidden'), delay);
}

function onPointerMove(e) {
  if (!drag) return;
  const dx = e.clientX - drag.startX;
  const dy = e.clientY - drag.startY;
  let w = drag.startW;
  let h = drag.startH;
  if (drag.dir.includes('e')) w = drag.startW + dx;
  if (drag.dir.includes('w')) w = drag.startW - dx;
  if (drag.dir.includes('s')) h = drag.startH + dy;
  if (drag.dir.includes('n')) h = drag.startH - dy;
  applyPopupSize(w, h);
  showTip();
  persist(false);
}

function endDrag(e) {
  if (!drag) return;
  const { el } = drag;
  el.removeEventListener('pointermove', onPointerMove);
  el.removeEventListener('pointerup', endDrag);
  el.removeEventListener('pointercancel', endDrag);
  el.removeEventListener('lostpointercapture', endDrag);
  if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
  el.classList.remove('active');
  drag = null;
  root.classList.remove('resizing');
  document.body.style.cursor = '';
  persist(true);
  showTip();
  hideTip(700);
}

function startDrag(e, el) {
  if (e.button !== 0) return;
  e.preventDefault();
  drag = {
    dir: el.dataset.resize || '',
    el,
    startX: e.clientX,
    startY: e.clientY,
    startW: size.w,
    startH: size.h
  };
  el.classList.add('active');
  el.setPointerCapture?.(e.pointerId);
  root.classList.add('resizing');
  document.body.style.cursor = getComputedStyle(el).cursor;
  showTip();
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);
  el.addEventListener('lostpointercapture', endDrag);
}

function resetSize() {
  applyPopupSize(DEFAULT_SIZE.w, DEFAULT_SIZE.h);
  persist(true);
  showTip();
  hideTip(700);
}

function bindHandles() {
  const layer = document.getElementById('resizeLayer');
  if (!layer) return;
  layer.querySelectorAll('[data-resize]').forEach((el) => {
    el.addEventListener('pointerdown', (e) => startDrag(e, el));
    el.addEventListener('dblclick', (e) => {
      e.preventDefault();
      resetSize();
    });
  });
}

/**
 * Restores the persisted size and wires the border handles.
 * Safe to call once per popup open, before the gate/unlock views render.
 */
export async function initPopupResize() {
  tipEl = document.getElementById('resizeTip');

  const cached = readCache();
  if (cached) applyPopupSize(cached.w, cached.h);

  try {
    const cfg = await getConfig([CONFIG_KEYS.popupSize]);
    const stored = cfg[CONFIG_KEYS.popupSize];
    const storedValid = Number.isFinite(stored?.w) && Number.isFinite(stored?.h);
    if (!cached && storedValid) {
      applyPopupSize(stored.w, stored.h);
      writeCache(size);
    } else if (cached && storedValid && (stored.w !== size.w || stored.h !== size.h)) {
      // Cache was written synchronously on the last drag; treat it as newer
      // and re-sync the storage mirror.
      pendingWrite = { ...size };
      flushWrite();
    } else if (cached && !storedValid) {
      pendingWrite = { ...size };
      flushWrite();
    }
  } catch {
    // storage unavailable: the localStorage cache still applies
  }

  bindHandles();
  return { ...size };
}
