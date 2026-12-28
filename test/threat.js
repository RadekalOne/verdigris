/* VERDIGRIS - do the threats bite, and are they fair
   Run: node test/threat.js

   Mavis's review (2026-12-28) found that being noticed, raids and going
   down cost the player nothing. Rad: "Make threats bite."

     1. A normal session is Noticed and then Hunted; a quiet one never is.
     2. Each band sends what it says, to where you were, and putting a
        patrol down eases it.
     3. A raid you break pays. A raid you ignore costs.
     4. Evidence raiders take can always be got back, live and after a save,
        and where later evidence lands does not depend on it.
     5. Going down costs scrap and nothing else, and cannot loop. */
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
  'src/world.js', 'src/case_questions.js', 'src/caseflow.js', 'src/interiors.js', 'src/loot.js', 'src/player.js',
  'src/dyn_content.js', 'src/dynamic.js', 'src/fx.js', 'src/ui.js', 'src/save.js', 'src/main.js'].forEach((f) => {
    if (!load(f)) fail++;
  });

const VG = sandbox.window.VG;
if (!VG) { console.log('FATAL: VG never defined'); process.exit(1); }
VG.itemIndex();
const NIGHT = 49824;

function survey(seed, mode) {
  const w = VG.genWorld(seed), p = VG.newPlayer(w);
  VG.World = w; VG.Player = p;
  VG.INT.active = null; VG.INT.prepare(w);
  VG.state.time = NIGHT; VG.state.bullets.length = 0;
  VG.DYN.setIntensity(mode || 'alive');
  VG.DYN.init(w, seed);
  VG.DYN.nextRaid = VG.DYN.nextCall = VG.DYN.nextConvoy = Infinity;
  p.x = 4600; p.y = 4600; VG.pushOut(p, p.r, w);
  return { w, p, D: VG.DYN };
}
const run = (s, secs, each) => { for (let i = 0; i < secs * 10; i++) { clock += 100; VG.DYN.update(0.1, s.p, s.w); if (each) each(i / 10); } };
const px = (e) => ({ x: e.x * VG.TILE, y: e.y * VG.TILE });
const far = (p, e) => VG.dist(p.x, p.y, px(e).x, px(e).y);

console.log('\n== a normal session is noticed, then hunted ==');
{
  const at = {};
  const s = survey(11);
  s.w.start = { x: s.p.x / VG.TILE, y: s.p.y / VG.TILE };   // at the refuge, so no patrol muddies the count
  const H = VG.DYN.HEAT;
  for (let sec = 0; sec < 60 * 60; sec++) {
    if (sec % 30 === 0) VG.DYN.addHeat(H.crate);
    if (sec % 240 === 0) VG.DYN.addHeat(H.evidence);
    if (sec % 120 === 60) VG.DYN.onKill({});
    VG.DYN.update(1, s.p, s.w);
    const l = VG.DYN.threat().level;
    if (l && !at[l]) at[l] = sec / 60;
  }
  ok(at[1] > 5 && at[1] < 15, 'noticed after ' + (at[1] || 0).toFixed(1) + ' minutes');
  ok(at[2] > 15 && at[2] < 35, 'hunted after ' + (at[2] || 0).toFixed(1) + ' minutes');
  const q = survey(11, 'quiet');
  VG.DYN.addHeat(100); VG.DYN.onKill({});
  run(q, 300);
  ok(VG.DYN.heat === 0 && !VG.DYN.patrols.length, 'and on Quiet nobody ever looks for you');
}

console.log('\n== each band sends what it says ==');
{
  let s = survey(21);
  let n0 = s.w.enemies.length;
  VG.DYN.addHeat(22);
  ok(VG.DYN.nextPatrol <= 20, 'crossing a band is felt within twenty seconds');
  run(s, 21);
  let pt = VG.DYN.patrols[0];
  ok(pt && pt.kind === 'scout' && pt.members.length === 1 && s.w.enemies.length === n0 + 1, 'Noticed: one scout');
  ok(far(s.p, pt.members[0]) > 900, 'from well off the screen (' + Math.round(far(s.p, pt.members[0])) + 'px)');
  /* it walks to where you were, through the real movement code */
  let near = 1e9;
  s.w.enemies = pt.members.slice();
  const was = { x: s.p.x, y: s.p.y };
  s.p.x += 3000;
  for (let i = 0; i < 40 * 30; i++) { VG.updateEnemies(1 / 30, s.p, s.w); near = Math.min(near, VG.dist(was.x, was.y, px(pt.members[0]).x, px(pt.members[0]).y)); }
  ok(near < 120, 'and it walks to where you were, not to where you went (' + Math.round(near) + 'px)');

  s = survey(22);
  VG.DYN.addHeat(50); run(s, 21);
  pt = VG.DYN.patrols[0];
  ok(pt && pt.kind === 'hunt' && pt.members.length === 3, 'Hunted: a patrol of three');
  s.p.x += 900; run(s, 13);
  ok(VG.dist(pt.members[1].goal.x, pt.members[1].goal.y, s.p.x, s.p.y) < 80, 'that learns where you have got to');
  run(s, 60);
  ok(VG.DYN.patrols.length === 1, 'never two at once');
  const h = VG.DYN.heat;
  for (const e of pt.members) VG.killEnemy(e, s.p);
  ok(Math.abs(VG.DYN.heat - h) < 1e-9, 'killing them is not more noise');
  run(s, 1);
  ok(VG.DYN.patrols.length === 0 && VG.DYN.heat < h - 11, 'and the last one down eases the pressure (' + h.toFixed(0) + ' -> ' + VG.DYN.heat.toFixed(0) + ')');
  /* the next one waits where the file is going */
  let waits = 0;
  for (let k = 1; k <= 6; k++) {
    s = survey(k * 311); VG.DYN.heat = 50; VG.DYN.huntSeq = 1;
    const lead = VG.fileLead(s.p, s.w);
    if (!lead || lead.dist <= 700) continue;
    pt = VG.DYN.sendPatrol(s.w, s.p);
    if (pt.kind === 'wait' && VG.wantedTypes(s.p).indexOf(pt.poi.type) >= 0) waits++; else waits = -99;
  }
  ok(waits > 0, 'every other patrol waits at a building the file needs (' + waits + ' surveys)');

  s = survey(23);
  VG.DYN.addHeat(80); run(s, 21);
  pt = VG.DYN.patrols[0];
  ok(pt && pt.members.filter((e) => e.kind === 'warden').length === 1 && pt.members.length === 4, 'Marked: three and a Warden');

  s = survey(24);
  s.p.x = s.w.start.x * VG.TILE; s.p.y = s.w.start.y * VG.TILE;
  VG.DYN.addHeat(90); run(s, 120);
  ok(VG.DYN.patrols.length === 0, 'nothing is sent to the trailer');
  let inWall = 0, made = 0;
  for (let k = 1; k <= 5; k++) {
    s = survey(k * 97);
    for (const poi of s.w.pois) for (const e of VG.DYN.spawnHostiles(s.w, poi.x * VG.TILE, poi.y * VG.TILE, 6, 'rusted')) { made++; if (VG.blockedOutdoors(px(e).x, px(e).y, 11, s.w)) inWall++; }
  }
  ok(inWall === 0, 'and nobody is put inside a wall (' + made + ' placed)');
}

/* a raid on a chosen building, by a chosen template */
function raidAt(s, poi, tmpl) {
  const all = VG.DYN_CONTENT.raids, w = s.w.pois;
  VG.DYN_CONTENT.raids = [tmpl || all[0]];
  s.w.pois = [poi];
  const r = VG.DYN.spawnRaid(s.w, s.p);
  VG.DYN_CONTENT.raids = all; s.w.pois = w;
  VG.DYN.nextRaid = Infinity;
  return r;
}
const evidence = (s) => {
  const cse = VG.openCase(s.p);
  return s.w.containers.filter((c) => c.clueId && c.poi && !s.p.readClues[c.clueId] && cse.clues.some((cl) => cl.id === c.clueId));
};

console.log('\n== a raid you break pays ==');
{
  const s = survey(31), t = VG.DYN_CONTENT.raids.find((x) => x.rep && x.rep.free_line);
  const poi = s.w.pois.find((q) => q.type === 'depot') || s.w.pois[5];
  const r = raidAt(s, poi, t);
  ok(/^they arrive in 1:10$/.test(VG.DYN.raidClock(r)), 'the marker counts down to when they arrive (' + VG.DYN.raidClock(r) + ')');
  run(s, t.warn + 1);
  ok(r.spawned && r.members.length === t.size && r.life > 200, 'they arrive when it said, and there are ' + Math.round(r.life) + ' seconds to deal with it');
  s.p.x = r.x + 200; s.p.y = r.y + 200;
  r.life = 5; run(s, 30);
  ok(!r.done, 'it is not stripped while you are standing there');
  const c0 = s.p.inv.scrap_copper || 0, x0 = s.p.xp, f0 = s.p.rep.free_line || 0;
  for (const e of r.members) e.dead = true;
  run(s, 1);
  ok(r.done && VG.DYN.raidsWon === 1 && !VG.DYN.raids.length, 'the last one down breaks it');
  ok(s.p.inv.scrap_copper - c0 === 2 + t.size && s.p.xp > x0 && s.p.rep.free_line === f0 + 1, 'and pays copper, experience and a point of standing');
}

console.log('\n== a raid you ignore costs ==');
{
  const s = survey(32), t = VG.DYN_CONTENT.raids.find((x) => x.rep && x.rep.ledger);
  const held = evidence(s).map((c) => c.poi);
  const poi = s.w.pois.find((q) => q.containers.length > 1 && held.indexOf(q.id) < 0);
  s.p.rep.ledger = 2;
  raidAt(s, poi, t); run(s, t.warn + t.fight + 2);
  ok(VG.DYN.raidsLost === 1 && poi.containers.every((i) => s.w.containers[i].opened), poi.name + ' is stripped');
  ok(s.p.rep.ledger === 1, 'and standing you had earned slips by one');
  ok(!(s.w.camps || []).length, 'with no evidence in it there is no camp');
  s.p.rep.ledger = 0; raidAt(s, poi, t); run(s, t.warn + t.fight + 2);
  ok(s.p.rep.ledger === 0, 'but a raid never puts you in the red');
  ok(!s.w.enemies.some((e) => e.raid && !e.dead), 'and the raiders go away again');
}

console.log('\n== stolen evidence can always be got back ==');
{
  let camps = 0, bad = [], stood = 0;
  for (let k = 1; k <= 12; k++) {
    const s = survey(k * 7919), ev = evidence(s);
    const c = ev[k % ev.length], clue = c.clueId, poi = s.w.pois.find((q) => q.id === c.poi);
    raidAt(s, poi); run(s, 380);
    const camp = (s.w.camps || [])[0];
    if (!camp || camp.clue !== clue) { bad.push('no camp ' + k); continue; }
    camps++;
    const box = s.w.containers.find((x) => x.camp);
    const X = (camp.x + 0.5) * VG.TILE, Y = (camp.y + 0.5) * VG.TILE;
    if (!VG.blockedOutdoors(X, Y + 20, s.p.r, s.w)) stood++;
    s.p.x = X; s.p.y = Y + 20;
    const lead = VG.fileLead(s.p, s.w);
    if (!lead || !lead.camp) bad.push('no lead ' + k);
    if (!VG.DYN.markers(s.w).some((m) => m.kind === 'camp')) bad.push('no marker ' + k);
    if (s.w.enemies.filter((e) => e.guardPoi === 'camp').length !== 3) bad.push('watch ' + k);
    /* saved and loaded, it is all still there */
    VG.saveGame(true);
    const p2 = VG.loadGame(), w2 = VG.World;
    const b2 = w2.containers.find((x) => x.camp);
    if (!b2 || b2.id !== box.id || b2.x !== box.x || w2.containers.some((x) => x.clueId === clue && !x.camp)) bad.push('save ' + k);
    if (w2.enemies.filter((e) => e.guardPoi === 'camp').length !== 3) bad.push('saved watch ' + k);
    /* and the E key gets it back */
    const t = VG.findTarget(p2, w2);
    if (!t || t.obj !== b2) { bad.push('E ' + k); continue; }
    VG.openContainer(t.obj, p2);
    if (!p2.readClues[clue] || VG.openCamps(w2, p2).length || VG.DYN.markers(w2).some((m) => m.kind === 'camp')) bad.push('read ' + k);
  }
  ok(camps === 12 && stood === 12, 'in 12 surveys an ignored raid on evidence makes a camp on open ground (' + camps + ', ' + stood + ')');
  ok(!bad.length, 'the lead, the map, the watch, the save and the E key all agree' + (bad.length ? ': ' + bad.join(', ') : ''));
}
{
  /* every later file lands in the same crates whether or not a camp exists */
  const seed = 5150;
  const place = (steal) => {
    const s = survey(seed);
    if (steal) { const c = evidence(s)[0]; VG.placeCamp(s.w, c.clueId, 40, 40, 'x'); }
    for (const c of VG.allCases()) VG.placeClues(s.w, c);
    return s.w.clues.filter((c) => c.caseId !== VG.allCases()[0].id).map((c) => c.id + '@' + s.w.containers[c.container].id).join();
  };
  ok(place(false) === place(true), 'and later evidence lands in the same crates either way');
  const s = survey(33), ev = evidence(s);
  for (const c of ev.slice(0, 2)) { raidAt(s, s.w.pois.find((q) => q.id === c.poi)); run(s, 380); }
  ok(VG.openCamps(s.w, s.p).length === 1, 'only one piece is ever missing at a time');
  const left = ev[1].clueId === s.w.camps[0].clue ? null : ev[1];
  ok(!left || VG.crateSearchable(left, s.p), 'the other is left behind in the stripped building');
}

{
  /* the camp has to be something a player actually meets */
  const named = new Set(VG.DYN_CONTENT.raids.flatMap((r) => r.poiTypes));
  const never = VG.allCases().flatMap((c) => c.clues).filter((cl) => !named.has(cl.poi)).map((cl) => cl.poi);
  ok(!never.length, 'there is a raid for every kind of building that keeps evidence' + (never.length ? ': ' + never.join() : ''));
  let hot = 0, n = 0;
  for (let k = 1; k <= 6; k++) {
    const s = survey(k * 71), held = new Set(evidence(s).map((c) => c.poi));
    for (let i = 0; i < 40; i++) {
      const q = s.w.pois[(i * 7) % s.w.pois.length];
      s.p.x = q.x * VG.TILE; s.p.y = q.y * VG.TILE;
      if (held.has(VG.DYN.spawnRaid(s.w, s.p).poi.id)) hot++;
      n++; VG.DYN.raids = [];
    }
  }
  ok(hot / n > 0.15 && hot / n < 0.5, 'and in the first file ' + Math.round(100 * hot / n) + '% of raids are after your evidence');
}

console.log('\n== closing the tab does not get you out of a raid ==');
{
  const s = survey(34), poi = s.w.pois.find((q) => q.containers.length > 1);
  const r = raidAt(s, poi); run(s, r.warn + 5);
  r.members[0].dead = true;
  VG.saveGame(true);
  const p = VG.loadGame();
  VG.DYN.init(VG.World, VG.World.seed); VG.DYN.load(VG.loadedDyn);
  const r2 = VG.DYN.raids[0];
  ok(r2 && r2.poi.id === poi.id && r2.spawned && Math.abs(r2.life - r.life) < 0.01 && r2.members.length === r.members.length - 1, 'it is still going, with the ones you left standing');
  ok(!!p, 'and the survey loads');
}

console.log('\n== going down costs scrap and nothing else ==');
{
  const s = survey(35), p = s.p;
  p.inv.scrap_copper = 30; p.inv.scrap_cloth = 2; p.inv.wpn_long_horn = 1;
  const keep = {}; for (const k in p.inv) if (VG.item(k).cat !== 'mat') keep[k] = p.inv[k];
  VG.DYN.addHeat(80); run(s, 21);
  ok(VG.DYN.patrols.length === 1, 'hunted, with a patrol out');
  p.hp = 0; VG.onDeath('exposure');
  ok(p.inv.scrap_copper === 20 && p.inv.scrap_cloth === 2, 'a third of each pile, rounded your way (30 -> ' + p.inv.scrap_copper + ', 2 -> ' + p.inv.scrap_cloth + ')');
  ok(Object.keys(keep).every((k) => p.inv[k] === keep[k]), 'every weapon, round and dressing is still there');
  ok(VG.DYN.threat().level === 0 && !VG.DYN.patrols.length && !s.w.enemies.some((e) => e.raid && !e.dead), 'they think you are dead, and the patrol is called off');
  ok(p.downs === 1, 'and it is counted');
  VG.saveGame(true);
  ok(/went down once/.test(VG.saveSummary()), 'and the title screen says so');
  p.inv = {}; p.hp = 0; VG.onDeath('exposure');
  ok(p.hp > 0, 'with nothing to lose, nothing is lost');
}

console.log(fail ? '\nFAILED ' + fail + ' check(s)' : '\nall checks passed');
process.exit(fail ? 1 : 0);
