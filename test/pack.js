/* VERDIGRIS - a full pack can be sorted, emptied and made bigger
   Run: node test/pack.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const store = {};
/* the clock is ours: a fight is stepped frame by frame, and the engine's
   "was I hit in the last 900ms" has to see the same time the fight does */
let clock = 1e6;
const sandbox = {
  window: {},
  console,
  performance: { now: () => clock },
  Math, JSON, Date,
  setTimeout: (fn) => { fn(); return 0; },
  clearTimeout: () => { },
  document: {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => { },
    createElement: () => ({
      style: {}, appendChild: () => { }, removeChild: () => { },
      set innerHTML (v) { }, get innerHTML () { return ''; }, children: []
    })
  },
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  }
};
sandbox.window.addEventListener = () => { };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

function load(rel) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) { console.log('  MISSING ' + rel); return false; }
  vm.runInContext(fs.readFileSync(p, 'utf8'), sandbox, { filename: p });
  return true;
}

let fail = 0;
const ok = (cond, msg) => { if (!cond) { console.log('  FAIL ' + msg); fail++; } else console.log('  ok   ' + msg); };

console.log('== loading modules ==');
['src/core.js', 'src/items.js', 'src/factions.js', 'src/cases.js', 'src/cases_b.js',
  'src/world.js', 'src/case_questions.js', 'src/caseflow.js', 'src/interiors.js', 'src/loot.js', 'src/player.js', 'src/pack.js',
  'src/fx.js', 'src/ui.js', 'src/help.js', 'src/ask.js', 'src/save.js', 'src/main.js'].forEach((f) => {
    if (!load(f)) fail++;
  });

const VG = sandbox.window.VG;
VG.itemIndex();
VG.genWorld(1234);
const fresh = () => { const p = VG.newPlayer(VG.World); p.xp = 0; p.level = 1; return p; };
const kg = (x) => Math.round(x * 10) / 10;

console.log('\n== nothing in the pack is dead weight ==');
{
  const used = {};
  for (const r of VG.craftRecipes) for (const k in r.need) used[k] = 1;
  for (const q of VG.QUESTS) for (const k of ((q.requires || {}).items || [])) used[k] = 1;
  const dead = VG.ITEMS.filter((i) => i.cat === 'mat' && !used[i.id] && !VG.salvageOf(i.id));
  ok(!dead.length, 'every material is used by something or comes apart' + dead.map((i) => ' ' + i.id).join(''));
  const load = (m) => Object.keys(m).reduce((a, k) => a + VG.item(k).w * m[k], 0);
  const heavy = VG.ITEMS.filter((i) => VG.salvageOf(i.id) && load(VG.salvageOf(i.id)) > i.w);
  ok(!heavy.length, 'nothing weighs more broken down than whole' + heavy.map((i) => ' ' + i.id).join(''));
  const loops = VG.craftRecipes.filter((r) => { const s = VG.salvageOf(r.out); return s && Object.keys(s).some((k) => s[k] * r.qty > (r.need[k] || 0)); });
  ok(!loops.length, 'making a thing and breaking it never pays' + loops.map((r) => ' ' + r.id).join(''));
}

console.log('\n== sorting ==');
{
  const p = fresh();
  p.inv.mat_oil_drum = 2; p.inv.scrap_cloth = 30; p.inv.wpn_sodium_lance = 1;
  const w = VG.packList(p, 'all', 'load').map((i) => i.w * p.inv[i.id]);
  ok(w.every((x, i) => !i || w[i - 1] >= x) && w[0] === 30, 'heaviest puts the biggest stack first');
  ok(VG.packList(p, 'all', 'rare')[0].id === 'wpn_sodium_lance', 'rarest puts the best thing first');
  ok(VG.packList(p, 'all', 'kind')[0].cat === 'weapon', 'kind starts with weapons');
  ok(VG.packList(p, 'all').length === Object.keys(p.inv).length, 'the ALL tab leaves nothing out');
  VG.setPackSort('load');
  ok(store['verdigris.sort'] === 'load', 'the choice is remembered');
}

console.log('\n== making room ==');
{
  const p = fresh();
  p.inv.mat_oil_drum = 2; p.inv.scrap_cloth = 9;
  const w0 = VG.invWeight(p), was = JSON.stringify([p.inv, p.ammo, p.hotbar]);
  ok(VG.packDrop(p, 'scrap_cloth') === 1 && p.inv.scrap_cloth === 8, 'put down one');
  ok(VG.packDrop(p, 'scrap_cloth', true) === 8 && !p.inv.scrap_cloth, 'put down all');
  ok(VG.packUndo(p) && p.inv.scrap_cloth === 8 && !VG.packUndo(p), 'and take the last one back, once');
  p.inv.scrap_cloth = 9;
  ok(VG.packBreakAll(p) > 0 && !p.inv.mat_oil_drum && p.inv.scrap_gear === 8 && VG.invWeight(p) < w0, 'heavy materials break down (' + kg(w0) + ' to ' + kg(VG.invWeight(p)) + ')');
  ok(VG.packUndo(p) && JSON.stringify([p.inv, p.ammo, p.hotbar]) === was, 'and that can be taken back exactly');
  VG.packDrop(p, 'scrap_cloth');
  VG.invRemove(p, 'aid_field_dressing', 1);
  ok(!VG.packUndoText(p) && !VG.packUndo(p), 'once something is used, there is nothing to take back');
  const g = p.weapon;
  ok(VG.packDrop(p, g, true) === 0 && VG.packBreak(p, g) === 0 && p.inv[g] === 1, 'the gun in your hand stays');
  p.inv[g] = 3;
  ok(VG.packBreak(p, g, true) === 2 && p.inv[g] === 1, 'but the spares come apart');
  const n = p.ammo.ammo_slug;
  VG.packDrop(p, 'ammo_slug', true); VG.packUndo(p);
  ok(p.ammo.ammo_slug === n, 'rounds put down and taken back still fire');
}

console.log('\n== a fired round is gone ==');
{
  const p = fresh(); VG.Player = p; VG.INT.active = null;
  const n = p.inv.ammo_slug, w = VG.invWeight(p);
  VG.fire(p, VG.World);
  ok(p.ammo.ammo_slug === n - 1 && p.inv.ammo_slug === n - 1 && VG.invWeight(p) < w, 'firing makes the pack lighter');
  p.inv.ammo_slug = 90; p.ammo.ammo_slug = 7; p.inv.ammo_coin = 6; p.ammo.ammo_coin = 0;
  VG.saveGame(true);
  const q = VG.loadGame();
  ok(q.inv.ammo_slug === 7 && !q.inv.ammo_coin, 'and an older save sheds the rounds it already fired');
}

console.log('\n== a bigger pack ==');
{
  const p = fresh();
  const R = VG.craftRecipes.filter((r) => r.pack), base = VG.carryCap(p);
  const give = (r) => { for (const k in r.need) p.inv[k] = r.need[k]; };
  give(R[1]);
  ok(VG.craft(p, R[1]).why === 'locked', 'the frame needs the straps first');
  give(R[0]);
  ok(VG.canCraft(p, R[0]) && VG.craft(p, R[0]).ok, 'the straps are made where you stand');
  ok(VG.carryCap(p) === base + 30 && !p.inv.pack_straps, 'you carry 30 more and they weigh nothing');
  give(R[0]);
  ok(VG.craft(p, R[0]).why === 'made' && p.inv.scrap_cloth === R[0].need.scrap_cloth, 'a second set is refused and costs nothing');
  give(R[1]);
  ok(VG.craft(p, R[1]).why === 'bench', 'the frame needs a bench');
  const at = VG.benchAt; VG.benchAt = () => ({ name: 'x' });
  give(R[1]); ok(VG.craft(p, R[1]).ok, 'and is made at one');
  give(R[2]); ok(VG.craft(p, R[2]).ok && VG.carryCap(p) === base + 120 && !VG.nextPack(p), 'the rig is the last (' + VG.carryCap(p) + ')');
  VG.benchAt = at;
  VG.Player = p; VG.saveGame(true);
  ok(VG.carryCap(VG.loadGame()) === base + 120, 'a save keeps it');
  const d = JSON.parse(store['verdigris.save.v1']); delete d.player.pack; store['verdigris.save.v1'] = JSON.stringify(d);
  ok(VG.carryCap(VG.loadGame()) === base, 'an older save loads with the plain pack');
  const rng = VG.makeRng(9); let leaked = false;
  for (let i = 0; i < 4000; i++) {
    if (VG.rollLoot(i % 4, rng).some((l) => /^pack_/.test(l.id)) || /^pack_/.test(VG.SURPRISE.pick(rng).id)) leaked = true;
  }
  ok(!leaked, 'packs are never found in a crate');
}

console.log('\n== the sheet and the Office say so ==');
{
  const p = fresh(); VG.Player = p; VG.INT.active = null;
  p.inv.mat_steel_beam = 3; p.inv.scrap_cloth = 4; p.inv.scrap_plastic = 2;
  const els = {};
  const get = (i) => (els[i] = els[i] || { style: {}, querySelectorAll: () => [], textContent: '', innerHTML: '' });
  const D = sandbox.document, was = [D.getElementById, D.querySelector];
  D.getElementById = get; D.querySelector = (q) => get(q.slice(1));
  VG.renderInv();
  const h = els['inv-body'].innerHTML;
  ok(/data-sort="load"/.test(h) && /data-breakall/.test(h) && /data-drop="mat_steel_beam" data-all/.test(h), 'the kit has sorting, break down and put down all');
  ok(/data-pack="c_pack_straps"/.test(h), 'and makes the straps right there when you have the scrap');
  VG.renderCraft();
  ok(/A BIGGER PACK/.test(els['craft-body'].innerHTML), 'the making sheet has them too');
  D.getElementById = was[0]; D.querySelector = was[1];
  const a = VG.Ask.answer('pack', 0, p, VG.World).t;
  ok(/TAB/.test(a) && /Steel|Beam/i.test(a) && /You have what it takes/.test(a), 'the Office: "' + a + '"');
}

console.log(fail ? '\nFAILED ' + fail + ' check(s)' : '\nall checks passed');
process.exit(fail ? 1 : 0);
