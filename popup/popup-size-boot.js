/**
 * Restores the persisted popup size before first paint.
 * Classic (blocking) script so the popup never flashes at the default size;
 * the authoritative copy is mirrored by popup-resize.js.
 */
(() => {
  const MIN_W = 320;
  const MIN_H = 360;
  const MAX_W = 800;
  const MAX_H = 600;
  const CACHE_KEY = 'marknest.popupSize';

  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const value = JSON.parse(raw);
    const w = Number(value?.w);
    const h = Number(value?.h);
    if (Number.isFinite(w)) {
      document.documentElement.style.setProperty(
        '--popup-w',
        `${Math.min(MAX_W, Math.max(MIN_W, Math.round(w)))}px`
      );
    }
    if (Number.isFinite(h)) {
      document.documentElement.style.setProperty(
        '--popup-h',
        `${Math.min(MAX_H, Math.max(MIN_H, Math.round(h)))}px`
      );
    }
  } catch {
    // Corrupt or unavailable cache: fall back to the CSS defaults.
  }
})();
