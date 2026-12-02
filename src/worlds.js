/* shared motion helpers (observatory and water column).
   play(key) eases progress 0 → 1 for a keyed drawing; arm(key, el) plays it the first time el is on
   screen; settle(root) lets a world's panels ease into place as they enter view. Under
   prefers-reduced-motion every progress reads 1, so each drawing appears in its final state at once. */
(function (root) {
  'use strict';
  const RM = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const calm = () => !!(RM && RM.matches);
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const progress = new Map();   // key → 0..1; absent means "not shown yet"
  const tokens = new Map();     // key → id of the run allowed to write progress
  const prog = (key) => calm() ? 1 : (progress.has(key) ? progress.get(key) : 0);
  const has = (key) => progress.has(key);
  function stop(key) { tokens.set(key, (tokens.get(key) || 0) + 1); progress.set(key, 1); }
  function reset(key) { tokens.set(key, (tokens.get(key) || 0) + 1); progress.delete(key); }
  function play(key, dur, draw, { restart = false } = {}) {
    if (calm()) { progress.set(key, 1); draw(); return; }
    const busy = progress.has(key) && progress.get(key) < 1;
    if (!restart && (busy || progress.get(key) === 1)) { draw(); return; }
    const tok = (tokens.get(key) || 0) + 1; tokens.set(key, tok);
    progress.set(key, 0);
    const t0 = performance.now();
    const tick = (now) => {
      if (tokens.get(key) !== tok) return;
      const x = Math.min(1, (now - t0) / dur);
      progress.set(key, easeOut(x)); draw();
      if (x < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  const hasIO = 'IntersectionObserver' in root;
  const seenFns = new WeakMap();
  const seenIO = hasIO ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      seenIO.unobserve(e.target);
      const fn = seenFns.get(e.target); seenFns.delete(e.target);
      if (fn) fn();
    }
  }, { threshold: 0.3 }) : null;
  const armed = new Map();      // key → element waiting to be seen
  // play `key` the first time `el` is actually on screen (a hidden world tab is not)
  function arm(key, el, dur, draw) {
    if (!el || progress.has(key)) return;
    const prev = armed.get(key);
    if (prev === el) return;
    if (prev && seenIO) { seenIO.unobserve(prev); seenFns.delete(prev); }
    armed.set(key, el);
    const go = () => { armed.delete(key); play(key, dur, draw); };
    if (!seenIO || calm()) { go(); return; }
    seenFns.set(el, go); seenIO.observe(el);
  }
  const panelIO = (hasIO && !calm()) ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('seen'); panelIO.unobserve(e.target); }
  }, { threshold: 0.06 }) : null;
  // panels of a world ease into place as they enter view (CSS: .motion-settle .panel)
  function settle(rootEl, selector) {
    if (!panelIO || !rootEl) return;
    rootEl.classList.add('motion-settle');
    rootEl.querySelectorAll(selector).forEach(p => panelIO.observe(p));
  }
  root.GenesisMotion = { calm, easeOut, prog, has, play, stop, reset, arm, settle, hasIO };
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* world switcher: Origins (cells → organisms) and Herd (quantitative genetics) */
(function () {
  'use strict';
  let w = 'column';
  try { w = localStorage.getItem('genesis.world') || 'column'; } catch (e) {}
  const h = (location.hash || '').slice(1);
  if (['herd', 'origins', 'column', 'obs'].includes(h)) w = h;
  function set(world) {
    document.body.dataset.world = world;
    document.querySelectorAll('#worlds button').forEach(b => b.classList.toggle('on', b.dataset.world === world));
    try { localStorage.setItem('genesis.world', world); } catch (e) {}
    // canvases in the newly shown world need a fresh layout pass
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }
  set(w);
  document.getElementById('worlds').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-world]');
    if (b) set(b.dataset.world);
  });
})();
