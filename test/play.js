/* VERDIGRIS - can a person actually play this
   Run: node test/play.js

   Written after Rad played the merged build (2026-11-13) and said, in order:
   the enemies are on top of you before you can shoot, the shooting is hard
   to use, the bullets run out, he could not tell whether you can make more
   or how, healing is hard to grasp, and the bar should cycle.

   Every one of those was true in the numbers, and none of the suites said
   so, because the suites checked rules ("a rusted outruns a walk") and not
   outcomes ("a player who shoots at it wins"). This file runs the fight.

     1. A player who stands and shoots at what noticed them wins, untouched.
     2. Something that sees you looks before it comes, and a hit stops it.
     3. A shot at a thing that is walking across you lands.
     4. The starting rounds are several fights, an empty gun still does
        something, and rounds can be made where you stand.
     5. One key patches you up, and it picks the right dressing.
     6. The bar can be walked, and a weapon you land on is in your hand.
     7. The workbench says what a thing does and where a bench is. */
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
  'src/fx.js', 'src/ui.js', 'src/help.js', 'src/save.js', 'src/main.js'].forEach((f) => {
    if (!load(f)) fail++;
  });

const VG = sandbox.window.VG;
if (!VG) { console.log('FATAL: VG never defined'); process.exit(1); }
VG.itemIndex();

const HP = { rusted: 70, drover: 46, warden: 120 };
const DMG = { rusted: 12, drover: 9, warden: 17 };
const FPS = 60;

function arena() {
  const w = VG.genWorld(4242);
  w.enemies = [];
  const p = VG.newPlayer(w);
  VG.Player = p; VG.World = w;
  p.x = 4000; p.y = 4000;
  VG.state.time = VG.START_TIME;
  VG.state.bullets.length = 0;
  VG.state.fireCd = 0;
  if (VG.state.hits) VG.state.hits.length = 0;
  VG.INT.active = null;
  return { w, p };
}
function foe(p, kind, dist, extra) {
  const e = Object.assign({
    id: 'e_' + kind, x: (p.x + dist) / VG.TILE, y: p.y / VG.TILE, kind: kind,
    hp: HP[kind], maxhp: HP[kind], dmg: DMG[kind], r: 11, aggro: 0, dead: false,
    home: { x: (p.x + dist) / VG.TILE, y: p.y / VG.TILE },
    windup: 0, lunge: 0, lungeT: 0, lungeCd: 0, lungeAng: 0
  }, extra || {});
  return e;
}

/* One fight. The player holds the reticle on the body of the thing - not
   ahead of it; that is what a person does - and holds the button down.
   `retreat` walks them straight back at walking pace. */
function duel(kind, opts) {
  opts = opts || {};
  const { w, p } = arena();
  const e = foe(p, kind, VG.aggroRange(p) - 2);
  w.enemies.push(e);
  let t = 0, closest = 1e9, used = 0;
  for (let i = 0; i < FPS * 20 && !e.dead && p.hp > 0; i++) {
    const dt = 1 / FPS;
    clock += dt * 1000; t += dt;
    if (opts.retreat) p.x -= p.speed * dt;
    VG.mouse.world = { x: e.x * VG.TILE, y: e.y * VG.TILE };
    VG.state.fireCd = Math.max(0, VG.state.fireCd - dt);
    VG.updateEnemies(dt, p, w);
    /* counted shot by shot: a kill can put rounds back in the pack */
    const had = p.ammo['ammo_slug'];
    VG.fire(p, w);
    if (p.ammo['ammo_slug'] < had) used++;
    VG.updateBullets(dt, p, w);
    closest = Math.min(closest, VG.dist(p.x, p.y, e.x * VG.TILE, e.y * VG.TILE));
  }
  return { dead: e.dead, hp: p.hp, t: t, used: used, closest: closest };
}

console.log('\n== a player who stands and shoots wins ==');
{
  VG.fightMode = 'fair'; VG.aimAssist = true;
  const r = duel('rusted');
  ok(r.dead, 'the rusted that noticed you goes down (' + r.t.toFixed(2) + 's, ' + r.used + ' rounds)');
  ok(r.hp === 100, 'and it never touched you (' + r.hp + ' health, it got to ' + Math.round(r.closest) + 'px)');
  ok(r.closest > VG.LUNGE.range, 'it did not even get close enough to lunge');
  const d = duel('drover');
  ok(d.dead && d.hp === 100, 'a drover goes down untouched as well (' + d.used + ' rounds)');
  const wd = duel('warden', { retreat: true });
  ok(wd.dead && wd.hp === 100, 'a warden goes down if you back away while you shoot (' + wd.used + ' rounds, ' + wd.t.toFixed(2) + 's)');
  VG.fightMode = 'gentle';
  const g = duel('warden');
  ok(g.dead, 'on Gentle a warden goes down to a player who just stands there (' + Math.round(g.hp) + ' health left)');
  VG.fightMode = 'fair';
}

console.log('\n== it looks before it comes, and a hit stops it ==');
{
  const { w, p } = arena();
  const e = foe(p, 'rusted', VG.aggroRange(p) - 2);
  w.enemies.push(e);
  const x0 = e.x;
  VG.updateEnemies(1 / FPS, p, w);
  ok(e.aggro > 0 && e.alert > 0, 'a thing that has just seen you is looking, not running');
  for (let i = 0; i < FPS * 0.5; i++) { clock += 1000 / FPS; VG.updateEnemies(1 / FPS, p, w); }
  ok(e.x === x0, 'and it has not moved half a second later');
  for (let i = 0; i < FPS * 1.0; i++) { clock += 1000 / FPS; VG.updateEnemies(1 / FPS, p, w); }
  ok(e.x < x0, 'then it comes');
  ok(VG.FIGHT.gentle.beat > VG.FIGHT.fair.beat && VG.FIGHT.fair.beat > VG.FIGHT.harsh.beat, 'the look is longest on Gentle and shortest on Harsh');

  /* a hit during the windup breaks the lunge */
  const a2 = arena();
  const r = foe(a2.p, 'rusted', 100, { aggro: 2 });
  a2.w.enemies.push(r);
  for (let i = 0; i < 20 && !(r.windup > 0); i++) { clock += 1000 / FPS; VG.updateEnemies(1 / FPS, a2.p, a2.w); }
  ok(r.windup > 0, 'a rusted in range winds up');
  const rx = r.x;
  VG.hitEnemy(r, 5, 0, a2.p, 8);
  ok(r.windup === 0 && r.stun > 0, 'and a hit breaks the windup and stops it');
  ok(r.x > rx, 'and shoves it back');
  const wdn = foe(a2.p, 'warden', 100, { aggro: 2, windup: 0.4 });
  VG.hitEnemy(wdn, 5, 0, a2.p, 8);
  ok(wdn.windup > 0, 'a warden is too heavy for that: its lunge is not broken');
  ok(VG.LUNGE.windup >= 0.7, 'the tell is on the ground long enough to step out of (' + VG.LUNGE.windup + 's)');
}

console.log('\n== a shot at something walking across you lands ==');
{
  const cross = (assist) => {
    VG.aimAssist = assist;
    const { w, p } = arena();
    /* 200px east, walking north at a rusted's old pace */
    const e = foe(p, 'rusted', 200, { hp: 500, maxhp: 500 });
    e.vx = 0; e.vy = -138;
    w.enemies.push(e);
    VG.mouse.world = { x: e.x * VG.TILE, y: e.y * VG.TILE };
    VG.fire(p, w);
    for (let i = 0; i < 40; i++) {
      e.y += e.vy * (1 / FPS) / VG.TILE;
      VG.updateBullets(1 / FPS, p, w);
    }
    return e.hp < 500;
  };
  ok(cross(false) === false, 'without help, a round aimed at the body of a walking thing misses it');
  ok(cross(true) === true, 'with aim help the same shot is led and lands');
  VG.aimAssist = true;
  /* the help does not pick targets for you */
  const { w, p } = arena();
  const e = foe(p, 'rusted', 200);
  w.enemies.push(e);
  ok(VG.assistTarget(p, w, { x: p.x - 200, y: p.y }, 280, 760) === null, 'pointing the other way gets no help');
  ok(VG.assistTarget(p, w, { x: p.x + 200, y: p.y + 30 }, 280, 760) !== null, 'pointing near it does');
  const far = foe(p, 'rusted', 400);
  w.enemies = [far];
  ok(VG.assistTarget(p, w, { x: p.x + 400, y: p.y }, 280, 760) === null, 'and it does not reach past the weapon');
}

console.log('\n== rounds: enough, and more where you stand ==');
{
  const { w, p } = arena();
  const perKill = Math.ceil(HP.rusted / VG.attackDamage(p));
  ok(p.ammo['ammo_slug'] >= perKill * 5, 'the starting rounds are at least five rusted (' + p.ammo['ammo_slug'] + ' rounds, ' + perKill + ' a kill)');
  ok(p.inv['ammo_slug'] === p.ammo['ammo_slug'], 'and the pack and the counter agree');

  const hand = VG.craftRecipes.find((r) => r.out === 'ammo_slug' && r.station !== 'bench');
  ok(!!hand, 'revolver rounds can be made by hand');
  ok(VG.canCraft(p, hand), 'out on the flats, with no bench');
  const before = p.ammo['ammo_slug'];
  const res = VG.craft(p, hand);
  ok(res.ok && p.ammo['ammo_slug'] === before + hand.qty, 'the starting kit affords it: ' + before + ' -> ' + p.ammo['ammo_slug']);
  const bench = VG.craftRecipes.find((r) => r.out === 'ammo_slug' && r.station === 'bench');
  ok(bench && bench.qty > hand.qty, 'a bench still makes more for the copper (' + bench.qty + ' against ' + hand.qty + ')');
  ok(VG.craft(p, bench).ok === false, 'and a bench recipe is refused out here, with nothing taken');
  p.inv['scrap_copper'] = 0;
  ok(VG.craft(p, hand).ok === false, 'no copper, no rounds');

  /* the empty gun */
  const e = foe(p, 'rusted', 30, { aggro: 2 });
  w.enemies.push(e);
  p.ammo['ammo_slug'] = 0;
  VG.state.fireCd = 0; VG.state.bullets.length = 0; VG.state.swing = null;
  VG.mouse.world = { x: e.x * VG.TILE, y: e.y * VG.TILE };
  VG.fire(p, w);
  ok(VG.state.bullets.length === 0, 'an empty gun fires nothing');
  ok(!!VG.state.swing, 'but the click still does something: it is swung');
  ok(e.hp < HP.rusted, 'and it hurts what is in front of you (' + e.hp + ' of ' + HP.rusted + ')');
  ok(p.ammo['ammo_slug'] === 0, 'and the counter does not go below nothing');

  /* things you put down sometimes carry rounds */
  ok(VG.ENEMY_DROP.rusted.some((d) => d[0] === 'ammo_slug') && VG.ENEMY_DROP.drover.some((d) => d[0] === 'ammo_slug'),
    'a rusted and a drover can leave rounds behind');

  /* a gun can be made, and so can what it fires */
  const guns = VG.craftRecipes.filter((r) => VG.item(r.out) && VG.item(r.out).cat === 'weapon' && VG.isRangedWeapon(VG.item(r.out)));
  ok(guns.length >= 2, 'a bench makes guns (' + guns.map((r) => VG.item(r.out).name).join(', ') + ')');
  const orphan = guns.filter((r) => !VG.craftRecipes.some((a) => a.out === VG.item(r.out).ammo));
  ok(orphan.length === 0, 'and every gun you can make takes rounds you can make' + (orphan.length ? ' NOT ' + orphan.map((r) => r.out).join(', ') : ''));
}

console.log('\n== one key patches you up ==');
{
  const { p } = arena();
  ok(VG.healCount(p) >= 3, 'you start with dressings (' + VG.healCount(p) + ')');
  ok(VG.quickHeal(p) === false && VG.healCount(p) >= 3, 'unhurt, the key does nothing and wastes nothing');
  p.hp = 50;
  const n = VG.healCount(p);
  ok(VG.quickHeal(p) === true, 'hurt, it works');
  ok(p.hp === 68 && VG.healCount(p) === n - 1, 'a dressing is +18 and one is gone (' + p.hp + ' health, ' + VG.healCount(p) + ' left)');
  /* it picks the dressing that fits */
  VG.invAdd(p, 'aid_saline_stim', 1);
  p.hp = p.maxhp - 20;
  VG.quickHeal(p);
  ok((p.inv['aid_saline_stim'] || 0) === 1, 'a scratch takes a dressing, not the stim');
  p.hp = 30;
  VG.quickHeal(p);
  ok((p.inv['aid_saline_stim'] || 0) === 0, 'a real wound takes the stim');
  /* nothing left */
  for (const it of VG.healItems(p)) VG.invRemove(p, it.id, p.inv[it.id]);
  p.hp = 30;
  ok(VG.quickHeal(p) === false && p.hp === 30, 'with nothing to use it says so and changes nothing');
  const dress = VG.craftRecipes.find((r) => r.out === 'aid_field_dressing');
  ok(dress && dress.station !== 'bench', 'and a dressing is made by hand, anywhere');
}

console.log('\n== the bar can be walked ==');
{
  const { p } = arena();
  ok(p.weapon === 'wpn_long_horn' && p.sel === 0, 'you start holding the revolver');
  VG.cycleSlot(p, 1);
  ok(p.sel === 1 && p.weapon === 'wpn_scrap_torch', 'one step on is the torch, and it is in your hand without another key');
  const dressings = p.inv['aid_field_dressing'], water = p.water;
  VG.cycleSlot(p, 1);
  VG.cycleSlot(p, 1);
  ok(p.hotbar[p.sel] === 'aid_field_dressing', 'two more is the dressing');
  ok(p.inv['aid_field_dressing'] === dressings && p.water === water, 'landing on something does not use it');
  ok(p.weapon === 'wpn_scrap_torch', 'and what is in your hand is still in your hand');
  VG.cycleSlot(p, 1);
  ok(p.sel === 0 && p.weapon === 'wpn_long_horn', 'the empty slot is skipped and the bar wraps back to the gun');
  VG.cycleSlot(p, -1);
  ok(p.hotbar[p.sel] === 'aid_field_dressing', 'and it walks backwards the same way');
  VG.selectSlot(p, 0);
  ok(p.weapon === 'wpn_long_horn', 'a number key lands on a weapon the same way');
  ok(VG.slotCount(p, 'aid_field_dressing') === dressings, 'a dressing in the bar shows how many are left');
}

console.log('\n== the workbench explains itself ==');
{
  const { w, p } = arena();
  ok(/health/.test(VG.itemEffect(VG.item('aid_field_dressing'), p)), 'a dressing says it is health: "' + VG.itemEffect(VG.item('aid_field_dressing'), p) + '"');
  ok(/Longhorn Revolver/.test(VG.itemEffect(VG.item('ammo_slug'), p)), 'slugs say which gun they are for: "' + VG.itemEffect(VG.item('ammo_slug'), p) + '"');
  ok(/damage \d+/.test(VG.itemEffect(VG.item('wpn_survey_carbine'), p)), 'a gun says what it does: "' + VG.itemEffect(VG.item('wpn_survey_carbine'), p) + '"');
  const nb = VG.nearestBench(p, w);
  ok(!!nb && nb.dist > 0 && !!nb.poi.name, 'and the sheet can name the nearest bench (' + (nb ? nb.poi.name + ', ' + Math.round(nb.dist) + 'm ' + nb.dir : 'none') + ')');
  const ui = fs.readFileSync(path.join(ROOT, 'src/ui.js'), 'utf8');
  const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  ok(/BY HAND/.test(ui) && /AT A WORKBENCH/.test(ui), 'the sheet is in two halves: by hand, and at a bench');
  ok(/data-fight/.test(ui) && /opt-assist/.test(ui), 'Options has the fighting setting and the aim help switch');
  ok(/hbkeys/.test(ui), 'the bar prints its own keys');
  ok(/'wheel'/.test(main) && /quickHeal/.test(main), 'the wheel and the heal key are bound');
}

console.log('\n== a player finds out that things can be made ==');
{
  const { w, p } = arena();
  const F = VG.Help.flags;
  VG.Help.reset();
  F.moved = F.equipped = true;
  const mats = (o) => { for (const k of Object.keys(p.inv)) if (/^scrap_/.test(k)) delete p.inv[k]; Object.assign(p.inv, o); };
  mats({ scrap_copper: 9 });
  ok(VG.Help.next().id === 'searched', 'before a crate is searched the coach says to search one');
  F.searched = true;
  ok(VG.Help.next().id === 'made', 'after it, with copper in the pack, the coach teaches making things');
  ok(/6 rounds from 2 copper/.test(VG.Help.coachText()) && /Press K/.test(VG.Help.coachText()), 'and says exactly what: "' + VG.Help.coachText() + '"');
  mats({ scrap_cloth: 2 });
  ok(/2 dressings from 2 cloth/.test(VG.Help.coachText()), 'with only cloth it offers dressings instead');
  mats({ scrap_copper: 1 });
  ok(VG.Help.next().id !== 'made', 'with nothing to make it from, the coach does not ask');
  const h = VG.handHint(p);
  ok(!h.can && h.make === '6 rounds' && h.cost === '2 copper', 'but the strip under the bar still says what rounds cost');
  mats({ scrap_ceramic: 1, scrap_plastic: 1 });
  ok(VG.handHint(p).make === '1 canteen', 'one canteen is not "1 canteens"');
  mats({ scrap_copper: 2 });
  const rec = VG.craftRecipes.find((r) => r.id === VG.handHint(p).id);
  ok(VG.craft(p, rec).ok && F.made, 'making something ticks the step off');
  VG.Help.reset();

  /* the sheets, drawn into a stand-in for the page */
  const els = {};
  const el = () => ({ innerHTML: '', textContent: '', style: {}, attrs: {}, getAttribute (k) { return this.attrs[k] || null; },
    setAttribute (k, v) { this.attrs[k] = v; }, querySelectorAll: () => [], querySelector: () => null });
  const was = [sandbox.document.querySelector, sandbox.document.getElementById, VG.World];
  sandbox.document.getElementById = (id) => (/^(craft|contracts|help)-/.test(id) ? (els[id] = els[id] || el()) : null);
  sandbox.document.querySelector = (q) => sandbox.document.getElementById(q.slice(1));
  VG.World = w;
  VG.renderCraft();
  const nb = VG.nearestBench(p, w);
  ok(els['craft-station'].textContent.indexOf(nb.poi.name + ', ' + Math.round(nb.dist) + 'm ' + nb.dir) > 0, 'the title of the sheet names the nearest bench: "' + els['craft-station'].textContent + '"');
  mats({ scrap_copper: 1 });
  VG.renderContracts();
  const manifest = els['contracts-body'].innerHTML.split('Manifest Reconciliation')[1].split('listitem')[0];
  ok(/requires Copper Scrap 1\/6/.test(manifest), 'a contract names the material it is short of');
  ok(/NOT READY/.test(manifest) && !/>ready</.test(manifest), 'and is not marked ready until you have it');
  VG.Help.render();
  const man = els['help-body'].innerHTML;
  const jumps = (man.match(/data-jump=/g) || []).length, secs = (man.match(/data-sec=/g) || []).length;
  ok(jumps === secs && secs >= 11, 'the manual lists every section at the top (' + jumps + ')');
  ok(man.indexOf('>Making things</h3>') < man.indexOf('>Walking</h3>'), 'and making things comes before the long read');
  ok(VG.craftRecipes.every((r) => man.indexOf(VG.item(r.out).name + '</td>') > 0 || man.indexOf(VG.item(r.out).name + ' x' + r.qty) > 0), 'with every recipe in it');
  sandbox.document.querySelector = was[0]; sandbox.document.getElementById = was[1]; VG.World = was[2];
}

console.log('\n== a hungry player can eat, and can find food ==');
{
  const { w, p } = arena();
  p.food = 20; p.water = 90; p.sel = 0;
  delete p.inv.aid_ration_tin; delete p.inv.aid_survey_pack;
  p.inv.aid_canteen = 1;
  ok(VG.quickEat(p) === false && p.inv.aid_canteen === 1, 'hungry with only water: G does not waste the canteen');
  ok(/Nearest food: .+, \d+m [NSEW]+/.test(VG.foodAdvice(p)), 'it says where to go: "' + VG.foodAdvice(p) + '"');
  const a = VG.closestFood(p, w);
  ok(VG.foodMark(p, w) === a.poi, 'and the maps ring the same building');
  for (const i of a.poi.containers) { w.containers[i].opened = true; w.containers[i].loot = []; }
  const b = VG.closestFood(p, w);
  ok(!!b && b.poi !== a.poi, 'once that one is emptied it points at the next (the bug)');
  const bc = b.poi.containers.map((i) => w.containers[i]).filter((c) => c.food);
  for (const c of bc) c.loot = [{ id: 'aid_ration_tin', qty: 1 }];
  ok(VG.closestFood(p, w).poi === b.poi, 'a tin left behind by a full pack still counts');
  p.hotbar = ['wpn_long_horn', 'wpn_scrap_torch', 'aid_canteen', 'aid_field_dressing', 'aid_saline_stim'];
  VG.invAdd(p, 'aid_ration_tin', 2);
  ok(p.hotbar.indexOf('aid_ration_tin') < 0 && VG.needCount(p, 'food') === 2, 'food in the pack is seen when the bar is full');
  ok(VG.foodMark(p, w) === null, 'and the map stops pointing while you have some');
  ok(VG.quickEat(p) && p.food === 40 && p.inv.aid_ration_tin === 1 && p.sel === 0, 'G eats it without touching the bar');
  p.food = 80; p.water = 30;
  ok(VG.quickEat(p) && p.water === 55 && p.inv.aid_ration_tin === 1, 'and drinks when water is the lower one');
  p.food = p.water = 100;
  ok(VG.quickEat(p) === false && p.inv.aid_ration_tin === 1, 'full is full');
  p.food = 20;
  ok(/Press G to eat/.test(VG.Help.coachText()), 'the coach names the key');
  delete p.inv.aid_ration_tin;
  ok(/Nearest food/.test(VG.Help.coachText()), 'or the way to the nearest food');
  for (const c of w.containers) { c.opened = true; c.loot = null; }
  ok(VG.closestFood(p, w) === null && /Ration Tin/.test(VG.foodAdvice(p)), 'with every store empty it says how to make some');
  ok(/k === 'g'[^\n]*quickEat/.test(fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8')), 'G is bound');
}

console.log('\n== a workbench can be found, and recognised ==');
{
  const { w, p } = arena();
  const kinds = VG.benchKinds();
  ok(kinds.length >= 4 && kinds.every((n) => n && !/undefined/.test(n)), 'the sheet can say which buildings have one: ' + kinds.join(', '));
  let bad = [];
  for (const key in VG.INTERIOR_BY_KEY) {
    const tpl = VG.INTERIOR_BY_KEY[key];
    const r = VG.INT.benchRect(tpl);
    if (!!r !== !!tpl.bench) { bad.push(key); continue; }
    if (r && !(tpl.bench[0] >= r.x && tpl.bench[0] <= r.x + r.w && tpl.bench[1] >= r.y && tpl.bench[1] <= r.y + r.h)) bad.push(key);
  }
  ok(!bad.length, 'the sign hangs over the bench that works, in every room that has one' + (bad.length ? ': ' + bad.join() : ''));
  for (const type of ['substation', 'market', 'depot', 'gas']) {
    const poi = w.pois.find((x) => x.type === type);
    if (!poi) { console.log('  --   no ' + type + ' on this map'); continue; }
    VG.INT.enter(poi, p);
    const r = VG.INT.benchRect(VG.INT.active.tpl), solids = VG.INT.solids(VG.INT.active.tpl);
    for (const c of VG.INT.active.containers) { c.opened = true; c.clueId = null; }
    /* somewhere a player can stand, right beside it */
    let hit = false;
    for (let x = r.x - 16; x <= r.x + r.w + 16 && !hit; x += 4) for (const y of [r.y - 14, r.y + r.h + 14]) {
      if (solids.some((q) => x > q.x - 10 && x < q.x + q.w + 10 && y > q.y - 10 && y < q.y + q.h + 10)) continue;
      p.x = x; p.y = y; const t = VG.findTarget(p, w);
      if (t && t.kind === 'bench') { hit = true; break; }
    }
    ok(hit, 'standing beside the bench in the ' + type + ', E uses it');
    VG.INT.active = null;
  }
  const src = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  ok(/kind === 'bench'\) \{ if \(!VG\.paused\) VG\.showPanel\('craft'\)/.test(src) && /workbench inside/.test(src), 'and the door says there is one inside');
  const n = VG.nearestBench(p, w);
  ok(VG.hasBench(n.poi), 'the way it shows leads to a building with a bench');
}

console.log('\n== every crate in every room can be opened from somewhere you can stand ==');
{
  /* Rad, playing: "the item on the table is unreachable from either side".
     It was a crate in the middle of the round table in the relay room. The
     table is solid and wider than the reach, so no place a player could
     stand was within reach of it. This walks every room from its door the
     way a player does and asks, for every place a crate can be put, whether
     there is anywhere to stand that opens it. */
  const R = 10, STEP = 6;
  const seen = new Set();
  let rooms = 0, slotsN = 0, oldMiss = 0;
  const stuck = [];
  for (const key in VG.INTERIOR_BY_KEY) {
    const tpl = VG.INTERIOR_BY_KEY[key];
    if (seen.has(tpl)) continue;
    seen.add(tpl); rooms++;
    const solids = VG.INT.solids(tpl);
    const door = VG.INT.doorOf(tpl);
    const sp = VG.INT.spawnFor(tpl);
    /* everywhere you can walk to from the door */
    const cols = Math.ceil(tpl.w / STEP), rows = Math.ceil(tpl.h / STEP);
    const open = new Uint8Array(cols * rows);
    const q = [[Math.round(sp.x / STEP), Math.round(sp.y / STEP)]];
    const stand = [];
    while (q.length) {
      const [cx, cy] = q.pop();
      if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
      if (open[cy * cols + cx]) continue;
      if (VG.INT.blocked(cx * STEP, cy * STEP, R, solids, tpl)) continue;
      open[cy * cols + cx] = 1;
      stand.push({ x: cx * STEP, y: cy * STEP });
      q.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    /* every place a crate can be put, including the second and third crate
       that share a slot */
    const spots = [];
    for (const s of tpl.loot) for (let round = 0; round < 3; round++) spots.push({ ix: s[0] + round * 20, iy: s[1] + round * 16 });
    for (const c of spots) {
      slotsN++;
      let can = false, old = false;
      for (const s of stand) {
        if (VG.dist(s.x, s.y, door.x, door.y) < VG.INT.EXIT_REACH) continue; /* the way out wins there */
        const d = VG.dist(s.x, s.y, c.ix, c.iy);
        if (d < 58) old = true;
        if (VG.INT.canReach(tpl, s, c, d)) { can = true; if (old) break; }
      }
      if (!old) oldMiss++;
      if (!can) stuck.push((tpl.title || key) + ' @' + c.ix + ',' + c.iy);
    }
  }
  ok(rooms > 5 && slotsN > 20, 'walked ' + rooms + ' rooms and ' + slotsN + ' places a crate can be');
  ok(oldMiss > 0, 'the old reach left ' + oldMiss + ' of them out of reach from everywhere (the bug)');
  ok(stuck.length === 0, 'now every one can be opened from somewhere' + (stuck.length ? ' STUCK ' + stuck.slice(0, 8).join(' | ') : ''));

  /* and reaching across a table is not reaching across a room */
  const tpl = VG.INTERIOR_BY_KEY.relay || [...seen][0];
  const big = (tpl.furn || []).filter((g) => !g.ns).sort((a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h))[0];
  if (big) {
    const c = { ix: big.x + big.w / 2, iy: big.y + big.h / 2 };
    ok(VG.INT.canReach(tpl, { x: big.x - 12, y: c.iy }, c), 'standing at the edge of a big table reaches the middle of it');
    ok(!VG.INT.canReach(tpl, { x: big.x - 120, y: c.iy }, c), 'standing well back from it does not');
  }
}

console.log('\n== a step is the same length indoors and out ==');
{
  /* Rad: "movement inside buildings is too fast". A room is drawn at up to
     twice the scale of the flats and the pace was not adjusted for it. */
  const { p } = arena();
  const tpl = VG.INTERIOR_BY_KEY.diner || VG.INTERIOR_BY_KEY[Object.keys(VG.INTERIOR_BY_KEY)[0]];
  const room = { tpl: tpl, solids: [] };
  const walk = (zoom, sprint) => {
    VG.INT.zoom = zoom; VG.sprint = !!sprint; VG.moveMode = 'screen';
    p.x = tpl.w / 2; p.y = tpl.h / 2; p.stam = 100;
    const x0 = p.x;
    for (let i = 0; i < FPS; i++) VG.updatePlayerInterior(p, 1 / FPS, { right: true }, room);
    VG.sprint = false; VG.moveMode = 'pointer';
    return (p.x - x0) * zoom; /* pixels of screen crossed in a second */
  };
  const at2 = walk(2, false), at1 = walk(1, false);
  ok(Math.abs(at2 - at1) < 2, 'the pace on screen is the same at any zoom (' + Math.round(at1) + ' and ' + Math.round(at2) + ' px/s)');
  ok(at2 <= p.speed, 'and it is no faster than walking on the flats (' + Math.round(at2) + ' against ' + p.speed + ')');
  ok(walk(2, true) < p.speed * 1.62, 'a sprint indoors is slower than a sprint outside');
  VG.INT.zoom = 1;
}

console.log('\n== a building is a building ==');
{
  /* The flats had no walls: you walked through the bank. A building you can
     go into is solid now. What matters more than the wall is everything the
     wall must not break - the door, the crates in the yard, the post. */
  let rooms = 0, doorsBad = [], startsBad = 0, cratesBad = 0, crates = 0, postsBad = [];
  for (const seed of [4242, 7, 90210]) {
    const w = VG.genWorld(seed);
    const p = VG.newPlayer(w);
    VG.Player = p; VG.World = w; VG.INT.active = null; VG.INT.doorLock = 0;
    VG.INT.prepare(w);
    const ss = VG.solids(w);
    rooms += ss.length;
    if (VG.blockedOutdoors(p.x, p.y, p.r, w)) startsBad++;
    /* every door can be stood at, and standing there offers the door */
    for (const poi of w.pois) {
      if (!VG.INT.has(poi)) continue;
      const d = VG.INT.doorWorld(poi);
      let ok1 = false;
      for (const off of [10, 14, 18, 24]) {
        p.x = d.x; p.y = d.y + off;
        if (VG.blockedOutdoors(p.x, p.y, p.r, w)) continue;
        const t = VG.findTarget(p, w);
        if (t && t.kind === 'door' && t.obj === poi) { ok1 = true; break; }
      }
      if (!ok1) doorsBad.push(poi.name);
    }
    /* every crate left in a yard can be reached from somewhere you can stand */
    for (const c of w.containers) {
      if (c.inside) continue;
      crates++;
      const cx = c.x * VG.TILE + VG.TILE / 2, cy = c.y * VG.TILE + VG.TILE / 2;
      let can = false;
      for (let r = 0; r <= 58 && !can; r += 6) for (let a = 0; a < 16 && !can; a++) {
        const x = cx + Math.cos(a * Math.PI / 8) * r, y = cy + Math.sin(a * Math.PI / 8) * r;
        if (!VG.blockedOutdoors(x, y, p.r, w)) can = true;
      }
      if (!can) cratesBad++;
    }
    /* every faction's post can be stood at */
    for (const f of VG.FACTIONS) {
      const poi = VG.postPoi(w, f.id);
      if (!poi) continue;
      let can = false;
      const cx = poi.x * VG.TILE, cy = poi.y * VG.TILE;
      for (let r = 0; r <= 140 && !can; r += 6) for (let a = 0; a < 24 && !can; a++) {
        p.x = cx + Math.cos(a * Math.PI / 12) * r; p.y = cy + Math.sin(a * Math.PI / 12) * r;
        if (!VG.blockedOutdoors(p.x, p.y, p.r, w) && VG.postPlace(w, f.id, p).here) can = true;
      }
      if (!can) postsBad.push(f.name + '@' + seed);
    }
  }
  ok(rooms > 60, 'three worlds, ' + rooms + ' buildings with walls');
  ok(startsBad === 0, 'no survey starts inside one');
  ok(doorsBad.length === 0, 'every door can be walked up to and offers the way in' + (doorsBad.length ? ' NOT ' + doorsBad.slice(0, 5).join(', ') : ''));
  ok(crates > 100 && cratesBad === 0, 'every one of the ' + crates + ' crates left outdoors can still be reached');
  ok(postsBad.length === 0, 'and every faction post can still be stood at' + (postsBad.length ? ' NOT ' + postsBad.join(', ') : ''));

  /* walking into one */
  const { w, p } = arena();
  VG.INT.prepare(w);
  const s = VG.solids(w)[0];
  const cy = s.y + s.h / 2;
  p.x = s.x - 60; p.y = cy; p.aim = 0; VG.moveMode = 'screen'; VG.sprint = false;
  for (let i = 0; i < FPS * 3; i++) VG.updatePlayer(p, 1 / FPS, { right: true }, w);
  ok(p.x + p.r <= s.x + 0.01, 'walking at a wall stops you at it (' + (s.x - p.x - p.r).toFixed(1) + 'px short)');
  const y0 = p.y;
  for (let i = 0; i < FPS * 2; i++) VG.updatePlayer(p, 1 / FPS, { right: true, down: true }, w);
  ok(p.y > y0 + 20, 'and walking at it on a slant slides you along it');
  VG.sprint = true; p.stam = 100; p.x = s.x - 30; p.y = cy;
  for (let i = 0; i < 30; i++) VG.updatePlayer(p, 0.05, { right: true }, w);
  ok(!VG.blockedOutdoors(p.x, p.y, p.r, w) && p.x < s.x, 'a sprint on a slow frame does not get through');
  VG.sprint = false;
  /* however you got inside, you are put out */
  p.x = s.x + s.w / 2; p.y = cy;
  VG.updatePlayer(p, 1 / FPS, {}, w);
  ok(!VG.blockedOutdoors(p.x, p.y, p.r, w), 'somebody found inside a wall is put outside it at once');
  /* and so is the thing chasing you */
  const e = foe(p, 'rusted', 0, { aggro: 2 });
  e.x = (s.x + s.w / 2) / VG.TILE; e.y = cy / VG.TILE;
  w.enemies.push(e);
  p.x = s.x - 200; p.y = cy;
  for (let i = 0; i < FPS; i++) { clock += 1000 / FPS; VG.updateEnemies(1 / FPS, p, w); }
  ok(!VG.blockedOutdoors(e.x * VG.TILE, e.y * VG.TILE, 4, w), 'a thing hunting you goes round the building too');
  VG.moveMode = 'pointer';
  /* the things you stand on are not walls */
  const wells = w.pois.filter((q) => VG.isWaterPoi(q));
  ok(wells.length > 0, 'there are ' + wells.length + ' wells and water towers');
  /* some of them have a pump house you can go into, and so have walls. What
     matters is that every one of them can still be drunk from. */
  let dry = 0;
  for (const q of wells) {
    let can = false;
    for (let r = 0; r <= 120 && !can; r += 6) for (let a = 0; a < 24 && !can; a++) {
      p.x = q.x * VG.TILE + Math.cos(a * Math.PI / 12) * r; p.y = q.y * VG.TILE + Math.sin(a * Math.PI / 12) * r;
      if (!VG.blockedOutdoors(p.x, p.y, p.r, w) && VG.nearestWater(p, w) === q) can = true;
    }
    if (!can) dry++;
  }
  ok(dry === 0, 'and every one of them can still be stood at and drunk from');
}

console.log('\n== an account can be squared ==');
{
  /* A refused theory costs a point with the Ledger, the first Ledger
     contract needs nought, and there was no way back from below it. */
  const { w, p } = arena();
  const cse = VG.allCases()[0], d = cse.deductions[0];
  for (const f of d.inputs) p.knownFacts[f] = cse.id;
  for (let i = 0; i < 4; i++) VG.answerQuestion(cse, d.id, 'not_the_answer', d.inputs, p);
  ok(p.rep.ledger === -3 && VG.debtWith(p, 'ledger') === 3, 'four refused theories, the first of them free, put you three in the red');
  ok(VG.settleCost(p, 'ledger') === 3 * VG.SETTLE.per, 'which is ' + VG.settleCost(p, 'ledger') + ' copper to clear');
  ok(VG.debtWith(p, 'choir') === 0 && VG.settleAccount(p, 'choir', w).why === 'none', 'a faction you owe nothing takes nothing');
  p.inv.scrap_copper = 40;
  const far = VG.settleAccount(p, 'ledger', w);
  ok(far.ok === false && far.why === 'away' && p.inv.scrap_copper === 40 && p.rep.ledger === -3, 'away from their post nothing is taken and nothing changes');
  const post = VG.postPoi(w, 'ledger');
  p.x = post.x * VG.TILE; p.y = post.y * VG.TILE;
  p.inv.scrap_copper = VG.SETTLE.per * 2 + 1;
  const part = VG.settleAccount(p, 'ledger', w);
  ok(part.ok && part.points === 2 && p.rep.ledger === -1 && p.inv.scrap_copper === 1, 'at the post, copper for two points squares two and keeps the change');
  ok(VG.settleAccount(p, 'ledger', w).why === 'short' && p.rep.ledger === -1, 'one copper is not a point');
  p.inv.scrap_copper = 100;
  const rest = VG.settleAccount(p, 'ledger', w);
  ok(rest.ok && p.rep.ledger === 0 && p.inv.scrap_copper === 100 - VG.SETTLE.per, 'the rest clears it, and takes only what was owed');
  ok(VG.settleAccount(p, 'ledger', w).why === 'none' && p.rep.ledger === 0, 'and it cannot be used to buy your way above nought');
  const first = VG.QUESTS.find((q) => q.faction === 'ledger' && !(q.repNeeded > 0));
  ok(!!first && p.rep.ledger >= (first.repNeeded || 0), 'so the first Ledger contract is open to you again');
}

console.log('\n== the compass points at the file ==');
{
  /* Mavis's review, 2026-12-28: the compass named the nearest building of
     any kind. Measured over 40 surveys, one the file had no use for in 32. */
  let bad = 0, named = 0, none = 0;
  for (let s = 1; s <= 8; s++) {
    const w = VG.genWorld(s * 7919), p = VG.newPlayer(w);
    VG.INT.prepare(w);
    const l = VG.fileLead(p, w);
    if (!l) { none++; continue; }
    if (VG.wantedTypes(p).indexOf(l.poi.type) < 0) bad++;
    if (!l.charted && l.name.indexOf(l.poi.name) >= 0) named++;
  }
  ok(none === 0 && bad === 0, 'on a fresh survey it always points at a kind of building the file needs');
  ok(named === 0, 'and never gives away the name of one nobody has charted');
  const { w, p } = arena();
  VG.INT.prepare(w);
  const a = VG.fileLead(p, w);
  a.poi.discovered = true;
  ok(VG.fileLead(p, w).name === a.poi.name, 'charted, it is called by its name');
  for (const i of a.poi.containers) { const c = w.containers[i]; c.opened = true; if (c.clueId) p.readClues[c.clueId] = true; }
  const b = VG.fileLead(p, w);
  ok(!b || b.poi !== a.poi, 'emptied, it is not pointed at again');
  /* whatever has been emptied, a building that still holds evidence stays */
  const cse = VG.openCase(p), left = cse.clues.filter((cl) => !p.readClues[cl.id]);
  for (const c of w.containers) if (!c.clueId) c.opened = true;
  const last = VG.fileLead(p, w);
  ok(left.length > 0 && !!last && last.poi.containers.some((i) => w.containers[i].clueId && !p.readClues[w.containers[i].clueId]),
    'with every other crate in the world emptied, it leads to one that holds evidence');
  for (const cl of cse.clues) p.readClues[cl.id] = true;
  ok(VG.fileLead(p, w) === null, 'and with the file read there is nowhere left to send you');
}

console.log('\n== a stuck question says what kind of thing it wants ==');
{
  const { p } = arena();
  const cse = VG.allCases()[0];
  const lead = (d) => VG.questionLead(cse, d, p);
  ok(cse.deductions.every((d) => lead(d) === ''), 'before you have read anything it says nothing');
  for (const cl of cse.clues.slice(0, 2)) { p.readClues[cl.id] = true; p.knownFacts[cl.fact] = cse.id; }
  const stuck = VG.fileQuestions(cse, p).filter((q) => !q.ready && !q.done);
  ok(stuck.length > 0 && stuck.every((q) => /something kept in a|answer to question \d/.test(q.lead)), 'after two, every question still short of facts has a lead: "' + stuck[0].lead + '"');
  const labels = cse.facts.map((f) => f.label);
  ok(stuck.every((q) => labels.every((l) => q.lead.indexOf(l) < 0)), 'and none of them says what the evidence is');
  ok(VG.fileQuestions(cse, p).filter((q) => q.ready).every((q) => q.lead === ''), 'a question you can answer gives no lead: which facts it wants is the puzzle');
  let blank = 0;
  for (const c of VG.allCases()) {
    const q = VG.newPlayer(VG.World);
    for (const cl of c.clues.slice(0, 2)) q.readClues[cl.id] = true;
    for (const d of c.deductions) if (!VG.questionLead(c, d, q)) blank++;
  }
  ok(blank === 0, 'and it works for every question in all ' + VG.allCases().length + ' files');
}

console.log('\n== a grade is felt ==');
{
  const { p } = arena();
  const d1 = VG.attackDamage(p);
  p.level = 5;
  ok(Math.abs(VG.attackDamage(p) / d1 - 1.12) < 1e-9, 'four grades up, you hit 12% harder (' + d1 + ' -> ' + VG.attackDamage(p).toFixed(1) + ')');
}

console.log('\n== the side panels get out of the way ==');
{
  VG.INT.active = null; VG.setHudMode(0);
  ok(VG.hudLook() === 'solid', 'on the flats the side panels are solid');
  VG.INT.active = { tpl: VG.INTERIOR_BY_KEY.diner, poi: { id: 'x' } };
  ok(VG.hudLook() === 'ghost', 'in a room they go see-through on their own');
  VG.INT.active = null;
  ok(VG.setHudMode(1) === 1 && VG.hudLook() === 'ghost', 'U makes them see-through anywhere');
  ok(VG.setHudMode(2) === 2 && VG.hudLook() === 'hidden' && store['verdigris.hud'] === '2', 'again hides them, and that is remembered');
  ok(VG.setHudMode(3) === 0 && VG.hudLook() === 'solid', 'and once more brings them back');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  ok(/#hud\.ghost #comms/.test(html) && !/#hud\.(compact|ghost) #(hotbar|stats|log)/.test(html), 'the bars, the hotbar and the log are never touched');
}

console.log(fail ? '\nFAILED ' + fail + ' check(s)' : '\nall checks passed');
process.exit(fail ? 1 : 0);
