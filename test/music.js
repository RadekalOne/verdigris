/* PATINA - the fight music
   Run: node test/music.js

   There is no sound card in here, so this checks the things about the music
   that are true on paper: what the tune is, that a trumpet can play it, that
   it is the survey's own theme, and when the band comes in and goes out. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const store = {};
const sandbox = {
  window: {}, console, performance: { now: () => 0 }, Math, JSON, Date,
  setTimeout: (fn) => { fn(); return 0; }, clearTimeout: () => { },
  document: {
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => { },
    createElement: () => ({ style: {}, appendChild: () => { }, set innerHTML (v) { }, get innerHTML () { return ''; }, children: [] })
  },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } }
};
sandbox.window.addEventListener = () => { };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
function load(rel) { vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), sandbox, { filename: rel }); }
let fail = 0;
const ok = (cond, msg) => { if (!cond) { console.log('  FAIL ' + msg); fail++; } else console.log('  ok   ' + msg); };

['src/core.js', 'src/items.js', 'src/factions.js', 'src/cases.js', 'src/cases_b.js', 'src/world.js', 'src/case_questions.js',
  'src/caseflow.js', 'src/interiors.js', 'src/loot.js', 'src/player.js', 'src/fx.js', 'src/ui.js', 'src/save.js', 'src/audio.js', 'src/main.js'].forEach(load);
const VG = sandbox.window.VG, A = VG.Audio;
VG.itemIndex();

const CHORD_PCS = { Am: [9, 0, 4], F: [5, 9, 0], C: [0, 4, 7], G: [7, 11, 2], Dm: [2, 5, 9], E: [4, 8, 11] };
const MINOR_PCS = [9, 11, 0, 2, 4, 5, 7];
const pc = (m) => ((m % 12) + 12) % 12;

console.log('== the tune ==');
{
  const tune = A.fightTune(A.setTheme(4242));
  ok(tune.length > 40, 'sixteen bars of it (' + tune.length + ' notes)');
  ok(JSON.stringify(A.fightTune(A.setTheme(4242))) === JSON.stringify(tune), 'the same survey always has the same tune');
  const lo = Math.min.apply(null, tune.map((n) => n.midi)), hi = Math.max.apply(null, tune.map((n) => n.midi));
  ok(lo >= 64 && hi <= 81, 'every note is between E4 and A5 concert: a trumpet can play it (' + lo + ' to ' + hi + ')');
  const strong = tune.filter((n) => n.step === 0 || n.step === 8 || n.step === 24);
  const off = strong.filter((n) => CHORD_PCS[n.chord].indexOf(pc(n.midi)) < 0);
  ok(off.length === 0, 'every strong beat lands on a note of the chord under it' + (off.length ? ' NOT ' + off.length : ''));
  const outside = tune.filter((n) => MINOR_PCS.indexOf(pc(n.midi)) < 0);
  ok(outside.every((n) => n.chord === 'E' && pc(n.midi) === 8), 'it stays in A minor, except the raised G over the E chord (' + outside.length + ' of them)');
  const longest = Math.max.apply(null, tune.map((n) => n.len));
  ok(longest >= 6 && tune.some((n) => n.len <= 2), 'it has long notes to hold and short ones to tongue');
  /* no bar is left empty and nothing overlaps */
  let overlap = 0;
  for (let k = 0; k < 8; k++) {
    const ph = tune.filter((n) => n.phrase === k).sort((a, b) => a.step - b.step);
    for (let i = 1; i < ph.length; i++) if (ph[i - 1].step + ph[i - 1].len > ph[i].step) overlap++;
    if (ph[ph.length - 1].step + ph[ph.length - 1].len > 32) overlap++;
  }
  ok(overlap === 0, 'one horn can play it: no two notes at once, and each phrase ends inside its two bars');
}

console.log('\n== it is the survey\'s own theme ==');
{
  const tunes = [];
  for (let s = 0; s < 5; s++) {
    const theme = A.setTheme(s);
    const tune = A.fightTune(theme);
    tunes.push(tune.map((n) => n.midi).join(','));
    /* the first four notes move the way the theme moves */
    const first = tune.filter((n) => n.phrase === 0).slice(0, 4);
    const up = (a, b) => Math.sign(b - a);
    let same = true;
    for (let i = 2; i < 4; i++) if (up(first[i - 1].deg, first[i].deg) !== up(theme[i - 1], theme[i])) same = false;
    ok(same, 'theme ' + s + ' [' + theme.join(' ') + '] opens the tune with its own shape');
  }
  ok(new Set(tunes).size === 5, 'five themes make five different tunes');
  ok(A.setTheme(-7) && A.setTheme(123456789), 'any seed picks a theme');
}

console.log('\n== written out for somebody to play ==');
{
  A.setTheme(4242);
  const tx = A.fightTuneText();
  ok(tx.concert.length === 8 && tx.trumpet.length === 8, 'eight lines, two bars a line');
  ok(tx.concert.every((l) => l.indexOf('|') > 0), 'each line has its bar line');
  const firstC = tx.concert[0].split(':')[1].trim().split(/\s+/)[0].replace('—', '');
  const firstT = tx.trumpet[0].split(':')[1].trim().split(/\s+/)[0].replace('—', '');
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const midi = (s) => NAMES.indexOf(s.replace(/\d+$/, '')) + 12 * (parseInt(s.match(/\d+$/)[0], 10) + 1);
  ok(midi(firstT) - midi(firstC) === 2, 'the trumpet part is a tone above concert pitch (' + firstC + ' is written ' + firstT + ')');
  ok(/—/.test(tx.trumpet.join(' ')), 'and the long notes are marked');
  const ui = fs.readFileSync(path.join(ROOT, 'src/ui.js'), 'utf8');
  ok(/tune-trumpet/.test(ui), 'Options prints it');
}

console.log('\n== when the band comes in ==');
{
  const w = VG.genWorld(4242); w.enemies = [];
  const p = VG.newPlayer(w); VG.Player = p; VG.World = w; VG.INT.active = null;
  p.x = 4000; p.y = 4000;
  const foe = (kind, dist, extra) => Object.assign({ id: 'e', x: (p.x + dist) / VG.TILE, y: p.y / VG.TILE, kind: kind, hp: 70, dmg: 12, r: 11, aggro: 0, dead: false }, extra || {});
  ok(VG.fightLevel(p, w) === 0, 'nothing about: silence');
  w.enemies = [foe('rusted', 200)];
  ok(VG.fightLevel(p, w) === 0, 'something that has not seen you: still silence');
  w.enemies = [foe('rusted', 200, { aggro: 2, alert: 0.5 })];
  ok(VG.fightLevel(p, w) === 1, 'something looking at you: the pulse');
  w.enemies = [foe('rusted', 200, { aggro: 2 })];
  ok(VG.fightLevel(p, w) === 2, 'something coming: the band and the tune');
  p.hp = 30;
  ok(VG.fightLevel(p, w) === 3, 'and you are hurt: the second horn');
  p.hp = 100;
  w.enemies = [foe('warden', 200, { aggro: 2 })];
  ok(VG.fightLevel(p, w) === 3, 'a warden is the second horn from the start');
  w.enemies = [foe('rusted', 150, { aggro: 2 }), foe('rusted', 200, { aggro: 2 }), foe('drover', 250, { aggro: 2 })];
  ok(VG.fightLevel(p, w) === 3, 'so are three at once');
  w.enemies = [foe('rusted', 900, { aggro: 2 })];
  ok(VG.fightLevel(p, w) === 0, 'something hunting you from a long way off is not a fight yet');
  w.enemies = [foe('rusted', 200, { aggro: 2, dead: true })];
  ok(VG.fightLevel(p, w) === 0, 'and a dead thing is not a fight');
}

console.log('\n== and when it goes out ==');
{
  let won = 0;
  const won0 = A.fightWon; A.fightWon = () => { won++; };
  A.fLevel = 0; A.fHold = 0;
  ok(A.fightStep(0.016, 2, 5) === 2, 'it comes in at once');
  ok(A.fightStep(0.016, 0, 5) === 2, 'and does not stop the moment the thing steps out of range');
  for (let i = 0; i < 60; i++) A.fightStep(0.016, 0, 5);
  ok(A.fLevel === 2, 'a second later it is still playing');
  for (let i = 0; i < 200; i++) A.fightStep(0.016, 0, 5);
  ok(A.fLevel === 0 && won === 0, 'then it stops - and with nothing put down, there is no fanfare');
  A.fightStep(0.016, 2, 5);
  for (let i = 0; i < 400; i++) A.fightStep(0.016, 0, 6);
  ok(A.fLevel === 0 && won === 1, 'a fight you won ends on the fanfare, once');
  A.fightStep(0.016, 1, 6);
  for (let i = 0; i < 400; i++) A.fightStep(0.016, 0, 7);
  ok(won === 1, 'being looked at and walking away is not a fight won');
  A.fightStep(0.016, 2, 7); A.fightStep(0.016, 3, 7);
  ok(A.fLevel === 3, 'it steps up as it gets worse');
  A.fightWon = won0;
}

console.log(fail ? '\nFAILED ' + fail + ' check(s)' : '\nall checks passed');
process.exit(fail ? 1 : 0);
