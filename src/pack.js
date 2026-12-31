/* VERDIGRIS - managing what you carry
   ------------------------------------------------------------------
   Rad, playing: "storage bag is full and I don't see a way to sort and
   manage inventory, also there should be a way to craft storage increase".

   The Field Kit was a list in one fixed order, spread over four tabs, that
   could put things down one at a time. And a good part of what filled it was
   dead weight: a steel beam weighs ten, an oil drum twelve, and nothing in
   the game took either of them.

   So: the kit sorts, puts down one or all, and breaks things down into the
   scrap that recipes and contracts do take. Anything done here can be taken
   back until the pack changes again. The bigger packs are recipes, in
   loot.js; what they add is VG.PACKS, in player.js. */
window.VG = window.VG || {};
(function (VG) {
  'use strict';

  const one = (it) => (it && it.w) || 1;

  VG.PACK_TABS = {
    all: null,
    gear: ['weapon', 'armor', 'misc', 'key', 'ammo'],
    mat: ['mat'], aid: ['aid'], intel: ['intel']
  };
  VG.tabLoad = function (p, tab) {
    const cats = VG.PACK_TABS[tab];
    let w = 0;
    for (const id in p.inv) {
      const it = VG.item(id);
      if (it && (!cats || cats.indexOf(it.cat) >= 0)) w += one(it) * p.inv[id];
    }
    return Math.round(w);
  };

  /* ---------- sorting ---------- */
  const KINDS = ['weapon', 'ammo', 'armor', 'aid', 'mat', 'intel', 'key', 'misc'];
  const byName = (a, b) => a.name.localeCompare(b.name);
  VG.PACK_SORTS = {
    load: { label: 'Heaviest', f: (p) => (a, b) => one(b) * p.inv[b.id] - one(a) * p.inv[a.id] || byName(a, b) },
    kind: { label: 'Kind', f: () => (a, b) => KINDS.indexOf(a.cat) - KINDS.indexOf(b.cat) || b.rarity - a.rarity || byName(a, b) },
    rare: { label: 'Rarest', f: () => (a, b) => b.rarity - a.rarity || byName(a, b) },
    name: { label: 'Name', f: () => byName }
  };
  VG.packSort = 'kind';
  try { const v = localStorage.getItem('verdigris.sort'); if (VG.PACK_SORTS[v]) VG.packSort = v; } catch (e) { /* private mode */ }
  VG.setPackSort = function (k) {
    if (!VG.PACK_SORTS[k]) return;
    VG.packSort = k;
    try { localStorage.setItem('verdigris.sort', k); } catch (e) { /* private mode */ }
  };
  VG.packList = function (p, tab, sort) {
    const cats = VG.PACK_TABS[tab];
    return Object.keys(p.inv).filter((id) => p.inv[id] > 0).map((id) => VG.item(id))
      .filter((it) => it && (!cats || cats.indexOf(it.cat) >= 0))
      .sort((VG.PACK_SORTS[sort || VG.packSort] || VG.PACK_SORTS.kind).f(p));
  };

  /* ---------- breaking down ---------- */
  /* What each heavy or odd material comes apart into. It never weighs more
     than what went in, so breaking down can only make room. */
  VG.SALVAGE = {
    mat_copper_wire: { scrap_copper: 1 },
    mat_copper_ingot: { scrap_copper: 3 },
    mat_sodium_glass: { scrap_glass: 1 },
    mat_ceramic_tile: { scrap_ceramic: 1 },
    mat_steel_beam: { scrap_gear: 5 },
    mat_lead_shield: { scrap_gear: 4 },
    mat_solder_ingot: { scrap_copper: 1 },
    mat_repair_tape: { scrap_cloth: 1 },
    mat_oil_drum: { scrap_gear: 4, scrap_plastic: 2 },
    mat_gasket_rubber: { scrap_plastic: 1 },
    mat_antenna_copper: { scrap_copper: 1 },
    mat_fuel_tablet: { scrap_ceramic: 1 }
  };
  VG.salvageOf = function (id) {
    if (VG.SALVAGE[id]) return VG.SALVAGE[id];
    const it = VG.item(id);
    if (it && it.cat === 'weapon') return { scrap_gear: Math.ceil(one(it) / 3) };
    if (it && it.cat === 'armor') return { scrap_cloth: Math.ceil(one(it) / 3) };
    return null;
  };
  VG.salvageWords = function (id, n) {
    const s = VG.salvageOf(id);
    if (!s) return '';
    return Object.keys(s).map((k) => s[k] * (n || 1) + ' ' + VG.item(k).name.replace(/ Scrap$/, '').toLowerCase()).join(' and ');
  };

  /* ---------- acting on it ---------- */
  /* How many can go: the gun in your hand and the coat on your back stay. */
  VG.spare = function (p, id) {
    return Math.max(0, (p.inv[id] || 0) - (p.weapon === id || p.armor === id ? 1 : 0));
  };

  let last = null;
  const stamp = (p) => JSON.stringify([p.inv, p.ammo, p.hotbar, p.weapon, p.armor]);
  const act = (p, text, fn) => {
    const before = stamp(p);
    fn();
    last = { p: p, before: before, after: stamp(p), text: text };
  };
  /* Good only while the pack is exactly as that action left it, so it can
     never hand back something that has since been eaten or spent. */
  VG.packUndoText = function (p) { return last && last.p === p && last.after === stamp(p) ? last.text : ''; };
  VG.packUndo = function (p) {
    if (!VG.packUndoText(p)) return false;
    const b = JSON.parse(last.before);
    p.inv = b[0]; p.ammo = b[1]; p.hotbar = b[2];
    last = null;
    return true;
  };

  VG.packDrop = function (p, id, all) {
    const n = Math.min(VG.spare(p, id), all ? Infinity : 1);
    if (n <= 0) return 0;
    act(p, 'Put down ' + VG.item(id).name + (n > 1 ? ' x' + n : ''), () => VG.invDrop(p, id, n));
    return n;
  };
  const breakUp = (p, id, n) => {
    const s = VG.salvageOf(id);
    VG.invRemove(p, id, n);
    for (const k in s) VG.invAdd(p, k, s[k] * n);
  };
  VG.packBreak = function (p, id, all) {
    const n = VG.salvageOf(id) ? Math.min(VG.spare(p, id), all ? Infinity : 1) : 0;
    if (n <= 0) return 0;
    act(p, 'Broke down ' + VG.item(id).name + (n > 1 ? ' x' + n : '') + ' into ' + VG.salvageWords(id, n), () => breakUp(p, id, n));
    return n;
  };
  /* every material that is only good for scrap, in one go. Never a gun or a
     coat: those are a decision. */
  VG.breakable = function (p) { return Object.keys(VG.SALVAGE).filter((id) => p.inv[id] > 0); };
  VG.packBreakAll = function (p) {
    const ids = VG.breakable(p);
    if (!ids.length) return 0;
    const w = VG.invWeight(p);
    act(p, '', () => ids.forEach((id) => breakUp(p, id, p.inv[id])));
    const freed = Math.round(w - VG.invWeight(p));
    last.text = 'Broke down the heavy materials: ' + freed + ' load lighter';
    return freed;
  };
})(window.VG);
