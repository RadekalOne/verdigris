/* VERDIGRIS - ask the Office
   Run: node test/ask.js

   Rad, playing: "the game overall forces the player to guess a lot, with no
   one to ask". So there is somebody to ask, and this file checks that the
   Office is never wrong: it plays all eight files on three maps by doing
   nothing except what the Office says. If an answer is a lie, or leads
   nowhere, a file does not close. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const store = {};
const sandbox = {
  window: {}, console, performance: { now: () => 1e6 }, Math, JSON, Date,
  setTimeout: () => 0, clearTimeout: () => { },
  document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => { },
    createElement: () => ({ style: {}, appendChild: () => { }, removeChild: () => { }, innerHTML: '', children: [] }) },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } }
};
sandbox.window.addEventListener = () => { };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
let fail = 0;
const ok = (c, msg) => { if (!c) { console.log('  FAIL ' + msg); fail++; } else console.log('  ok   ' + msg); };
['core', 'items', 'factions', 'cases', 'cases_b', 'world', 'case_questions', 'caseflow', 'interiors', 'loot', 'player', 'pack',
  'fx', 'dyn_content', 'dynamic', 'ui', 'help', 'ask', 'save', 'main'].forEach((f) => {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/' + f + '.js'), 'utf8'), sandbox, { filename: f });
});
const VG = sandbox.window.VG;
VG.itemIndex();
const say = (id, step) => VG.Ask.answer(id, step, VG.Player, VG.World);
function start(seed) {
  const w = VG.genWorld(seed); VG.World = w;
  const p = VG.newPlayer(w); VG.Player = p;
  VG.INT.active = null; VG.track = null;
  VG.placeClues(w, VG.openCase(p));
  VG.INT.prepare(w);
  return { w, p };
}
const feed = (p) => { p.hp = p.maxhp; p.food = p.water = p.stam = 100; p.dose = 0; };

console.log('\n== a survey played by asking, and doing only what the Office says ==');
for (const seed of [4242, 7, 1985]) {
  const { w, p } = start(seed);
  let steps = 0, last = '', stuck = '';
  while (VG.openCase(p) && steps++ < 1500) {
    feed(p);
    const cse = VG.openCase(p), a = say('now', 0);
    if (/undefined|NaN|null/.test(a.t)) { stuck = 'nonsense: ' + a.t; break; }
    if (/You have what it takes to close/.test(a.t)) {
      const o = VG.conclusionOptions(cse, p).find((x) => x.ready && !x.filed);
      if (!o || !VG.fileConclusion(cse, o.sol.id, p)) { stuck = 'could not close'; break; }
    } else if (/evidence to answer question/.test(a.t)) {
      const q = VG.fileQuestions(cse, p).filter((x) => !x.done).sort((x, y) => x.missing - y.missing)[0];
      const full = say('question', 2).t, lab = (id) => '"' + cse.facts.find((f) => f.id === id).label + '"';
      const bits = full.split(' answer ');
      const ans = VG.caseAnswers(cse, p).find((x) => bits[bits.length - 1].indexOf(lab(x.id)) === 0);
      const cited = Object.keys(p.knownFacts).filter((id) => cse.facts.some((f) => f.id === id) && full.slice(0, full.lastIndexOf('and answer')).split('Cite ')[1].indexOf(lab(id)) >= 0);
      const r = VG.answerQuestion(cse, q.id, ans && ans.id, cited, p);
      if (!r.ok) { stuck = 'the Office gave a wrong answer: ' + full; break; }
    } else if (/Search this room first/.test(a.t)) {
      const c = VG.INT.active.containers.find((x) => VG.crateUnseen(x, p));
      for (const k of Object.keys(p.inv)) if (/^(scrap|wpn|armor|misc|intel)/.test(k)) delete p.inv[k];
      VG.openContainer(c, p);
    } else if (a.go) {
      VG.INT.active = null;
      const b = say('where', 1), poi = w.pois.find((x) => 'poi:' + x.id === (b.go || a.go));
      if (poi && !(p.inv.aid_filter > 0) && VG.doseRateAt(w, p, poi.x * VG.TILE, poi.y * VG.TILE) >= 1) { stuck = 'sent into bad air with no filter: ' + poi.name; break; }
      if (!poi) { stuck = 'pointed at nothing: ' + (b.go || a.go); break; }
      p.x = poi.x * VG.TILE; p.y = poi.y * VG.TILE;
      if (VG.INT.has(poi)) VG.INT.enter(poi, p);
      else for (const i of poi.containers) if (VG.crateSearchable(w.containers[i], p)) VG.openContainer(w.containers[i], p);
      const key = poi.id + '|' + Object.keys(p.readClues).length;
      if (key === last) { stuck = 'sent back to ' + poi.name + ' for nothing: ' + b.t; break; }
      last = key;
    } else { stuck = 'no way forward: ' + a.t; break; }
  }
  ok(!VG.openCase(p) && !stuck, 'map ' + seed + ': all ' + VG.allCases().length + ' files closed in ' + steps + ' answers' + (stuck ? ' - ' + stuck : ''));
}

console.log('\n== every answer, at every step, makes sense ==');
{
  const { w, p } = start(4242);
  const check = (when) => {
    const bad = [];
    for (const t of VG.Ask.topics) for (let s = 0; s < 4; s++) {
      const a = say(t.id, s);
      if (!a || !a.t || a.t.length < 12 || /undefined|NaN|null|\[object/.test(a.t)) bad.push(t.id + '/' + s + ': ' + (a && a.t));
      if (a && a.go) { VG.track = a.go; const r = VG.trackTarget(p, w); if (!r && !/^poi/.test(a.go)) { /* already there */ } if (r && !(r.dist >= 0 && r.dir)) bad.push(t.id + ' points nowhere'); VG.track = null; }
    }
    ok(!bad.length, when + ': ' + VG.Ask.topics.length + ' questions' + (bad.length ? ' - ' + bad.join(' | ') : ''));
  };
  check('at the start');
  p.food = p.water = 10; p.hp = 20; check('starving and hurt');
  ok(/badly hurt/.test(say('now').t), 'hurt comes before everything else');
  p.hp = 100; p.inv = {};
  ok(/Nearest water/.test(say('now').t) && say('now').go === 'water', 'then thirst, with the way to a well');
  VG.INT.enter(w.pois.find((x) => x.type === 'depot'), p); check('inside a building');
  ok(/in this room/.test(say('bench').t), 'in a room with a bench it says so');
  VG.INT.active = null;
  feed(p);
  ok(!/What should|building$/.test(say('where', 0).t) && say('where', 0).more && !say('where', 0).go, 'the first answer about evidence is a nudge, not a map reference');
  ok(!!say('where', 1).go, 'and the second is the building');
}

console.log('\n== the Office never sends anybody to be poisoned ==');
{
  const { w, p } = start(4242);
  p.dose = 70; p.x = (w.yard.x + 6) * VG.TILE; p.y = w.yard.y * VG.TILE;
  const a = say('now');
  ok(/poisoned/.test(a.t) && /Walk [NSEW]+:/.test(a.t) && !a.go, 'poisoned in bad air: ' + a.t);
  p.inv.aid_chalk_draught = 1;
  ok(/click/.test(say('now').t), 'and told what to take when it is in the pack');
  VG.INT.enter(w.pois.find((x) => x.type === 'depot'), p);
  ok(/Stay in here/.test(say('now').t), 'indoors, told to wait it out');
}

console.log('\n== being shown the way ends when you get there ==');
{
  const { w, p } = start(4242);
  VG.track = 'bench';
  const t = VG.trackTarget(p, w);
  ok(t && VG.hasBench(t.poi) && t.label === 'workbench', 'it points at a workbench: ' + t.poi.name + ', ' + Math.round(t.dist) + 'm ' + t.dir);
  VG.INT.enter(t.poi, p);
  ok(VG.trackTarget(p, w) === null && VG.track === null, 'and stops when you are in the building');
  VG.INT.active = null;
  VG.track = 'food'; p.inv.aid_ration_tin = 1;
  ok(VG.trackTarget(p, w) === null, 'the way to food ends when you are carrying some');
}

console.log('\n== a message that matters is seen and heard ==');
{
  const { p } = start(4242);
  const shown = [], played = [];
  const wasAlert = VG.FX.radioAlert, wasAudio = VG.Audio;
  VG.FX.radioAlert = (head, who, text, kind) => shown.push(kind);
  VG.Audio = { radio: (k) => played.push(k), notice: () => played.push('notice') };
  for (const k of ['call', 'raid', 'warn', 'ambient', 'system']) VG.DYN.push(k, 'WREN', 'words for ' + k);
  ok(shown.join() === 'call,raid,warn', 'calls, raids and warnings come up on the screen, and chatter does not: ' + shown.join());
  ok(played.join() === 'call,warn,warn,chatter,chatter', 'and everything said on the band makes a sound: ' + played.join());
  const back = say('heard').t;
  ok(/words for warn/.test(back) && /words for call/.test(back) && !/ambient/.test(back), 'the Office reads back the ones that mattered');
  VG.FX.radioAlert = wasAlert; VG.Audio = wasAudio;
  ok(VG.FX.alertHold('short') >= 4000 && VG.FX.alertHold('x'.repeat(120)) >= 9000, 'a long message stays up longer than a short one');
}

console.log('\n== a crate left half full is not a lead ==');
{
  const { w, p } = start(4242);
  const poi = w.pois.find((x) => x.type === 'depot');
  const c = w.containers[poi.containers[0]];
  c.clueId = null;
  ok(VG.crateUnseen(c, p), 'a crate nobody has opened is worth looking in');
  c.partial = true;
  ok(!VG.crateUnseen(c, p) && VG.crateSearchable(c, p), 'one you left things in can be opened again, but is not a place to look for evidence');
}

console.log(fail ? '\n' + fail + ' FAILED' : '\nThe Office is telling the truth.');
process.exit(fail ? 1 : 0);
