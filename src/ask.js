/* VERDIGRIS - ask the Office
   ------------------------------------------------------------------
   Rad, playing: "the game overall forces the player to guess a lot, with no
   one to ask it can become a frustrating process". There was a radio on the
   screen and an Office on the end of it, and no way to ask either of them
   anything.

   T opens the line. Every answer is worked out from the survey as it stands
   at that moment - what is in the pack, what has been read, which building
   is nearest - so it can never tell you to do something you cannot do.

   The mystery is answered in steps. The first answer is a nudge; the button
   under it says more, and the last step says it outright. Nothing is told
   that was not asked for, and asking is free: a player who is stuck is
   already paying. */
window.VG = window.VG || {};
(function (VG) {
  'use strict';

  const m = (d) => Math.round(d) + 'm';
  /* not done by replacing the last comma: evidence has commas in its name */
  const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

  /* ---------------------------------------------------------------- */
  /* showing the way: one thing at a time, on the strip and small map  */
  /* ---------------------------------------------------------------- */
  VG.track = null;
  VG.trackTarget = function (p, world) {
    if (!VG.track || !p || !world) return null;
    const room = VG.INT && VG.INT.active ? VG.INT.active.poi : null;
    const done = () => { VG.track = null; return null; };
    let r = null, label = '';
    if (VG.track === 'bench') {
      if (room && VG.hasBench(room)) return done();
      r = VG.nearestBench(p, world); label = 'workbench';
    } else if (VG.track === 'food') {
      if (VG.needCount(p, 'food')) return done();
      r = VG.closestFood(p, world); label = 'food';
    } else if (VG.track === 'water') {
      if (!room && VG.nearestWater(p, world)) return done();
      r = VG.closestWater(p, world); label = 'water';
    } else {
      const poi = world.pois.find((x) => 'poi:' + x.id === VG.track);
      if (!poi || room === poi) return done();
      const px = room && typeof p.wx === 'number' ? p.wx : p.x, py = room && typeof p.wy === 'number' ? p.wy : p.y;
      const dx = poi.x * VG.TILE - px, dy = poi.y * VG.TILE - py;
      r = { poi: poi, dist: Math.hypot(dx, dy), dir: VG.compassDir(dx, dy) }; label = 'go to';
    }
    if (!r) return done();
    return { poi: r.poi, dist: r.dist, dir: r.dir, label: label };
  };

  /* ---------------------------------------------------------------- */
  /* what the Office knows about the open file                         */
  /* ---------------------------------------------------------------- */
  /* evidence not read yet, with the building it is really in, nearest first */
  function unread(p, world) {
    const cse = VG.openCase(p);
    if (!cse) return [];
    const room = VG.INT && VG.INT.active;
    const px = room && typeof p.wx === 'number' ? p.wx : p.x, py = room && typeof p.wy === 'number' ? p.wy : p.y;
    const out = [];
    for (const cl of (world.clues || [])) {
      if (cl.caseId !== cse.id || p.readClues[cl.id] || VG.clueTaken(cl.id)) continue;
      const box = world.containers[cl.container];
      const poi = box ? world.pois.find((x) => x.id === box.poi) : null;
      if (!poi) continue;
      const dx = poi.x * VG.TILE - px, dy = poi.y * VG.TILE - py;
      out.push({ id: cl.id, poi: poi, box: box, dist: Math.hypot(dx, dy), dir: VG.compassDir(dx, dy) });
    }
    return out.sort((a, b) => a.dist - b.dist);
  }
  const readyToClose = (cse, p) => VG.conclusionOptions(cse, p).some((o) => o.ready && !o.filed);
  const cratesHere = (p) => (VG.INT && VG.INT.active ? VG.INT.active.containers.filter((c) => VG.crateUnseen(c, p)).length : 0);

  const HOW_CLOSE = 'Press J, open CASES, pick the file, and choose the conclusion to put on it.';

  /* ---------------------------------------------------------------- */
  /* bad air                                                           */
  /* ---------------------------------------------------------------- */
  /* The first version of this sent a poisoned surveyor with no filter into a
     reactor yard, because that was where the evidence was. The Office does
     not send anybody anywhere the walk would kill them. */
  const DEADLY = 1;
  const spot = (p) => {
    const inside = VG.INT && VG.INT.active;
    return { x: inside && typeof p.wx === 'number' ? p.wx : p.x, y: inside && typeof p.wy === 'number' ? p.wy : p.y };
  };
  const deadly = (p, w, poi) => !((p.inv.aid_filter || 0) > 0) && VG.doseRateAt(w, p, poi.x * VG.TILE, poi.y * VG.TILE) >= DEADLY;

  /* where to get a filter, as an answer */
  function filterFirst(p, w, why) {
    const me = spot(p);
    let best = null, bd = Infinity;
    for (const c of w.containers) {
      if (c.kit !== 'aid_filter' || (c.opened && !(c.loot || []).some((l) => l.id === 'aid_filter'))) continue;
      const poi = w.pois.find((x) => x.id === c.poi);
      if (!poi || deadly(p, w, poi)) continue;
      const d = VG.dist(me.x, me.y, poi.x * VG.TILE, poi.y * VG.TILE);
      if (d < bd) { bd = d; best = poi; }
    }
    if (best && VG.INT && VG.INT.active && VG.INT.active.poi === best) return { t: why + ' There is a dust filter in a crate in this room. Take it before you go.' };
    if (best) return { t: why + ' Get a dust filter first. The nearest is in a crate in ' + best.name + ', ' + m(bd) + ' ' + VG.compassDir(best.x * VG.TILE - me.x, best.y * VG.TILE - me.y) + '. Keep it in your pack and it works by itself.', go: 'poi:' + best.id };
    return { t: why + ' Make a dust filter first, at a workbench: three cloth, one glass, one ceramic (K).', go: 'bench' };
  }

  /* the nearest air that lets dose drain, looking outward in eight directions */
  function cleanAir(p, w) {
    for (let r = 200; r <= 6000; r += 200) for (let i = 0; i < 8; i++) {
      const dx = Math.cos(i * Math.PI / 4) * r, dy = Math.sin(i * Math.PI / 4) * r, x = p.x + dx, y = p.y + dy;
      if (x < 0 || y < 0 || x >= VG.WORLD_W * VG.TILE || y >= VG.WORLD_H * VG.TILE) continue;
      if (VG.doseRateAt(w, p, x, y) < VG.NEED_RATE.doseDecay) return { dist: r, dir: VG.compassDir(dx, dy) };
    }
    return null;
  }
  function poisoned(p, w) {
    const cure = Object.keys(p.inv).find((id) => { const it = VG.item(id); return p.inv[id] > 0 && it && it.stats && it.stats.rad <= -20; });
    const t = 'You are poisoned: dose ' + Math.round(p.dose) + ' of 100, and above 48 it hurts you. ' + (cure ? 'Press TAB, open AIDS and click ' + VG.item(cure).name + '. ' : '');
    if (VG.INT && VG.INT.active) return { t: t + 'Stay in here: dose falls indoors. Go on when it is under 40.' };
    const air = VG.doseRateAt(w, p, p.x, p.y) >= VG.NEED_RATE.doseDecay ? cleanAir(p, w) : { dist: 0 };
    if (air && !air.dist) return { t: t + 'The air here is clean enough. Wait for it to drain, or go into any building.' };
    return { t: t + (air ? 'Walk ' + air.dir + ': the air is clean about ' + m(air.dist) + ' that way. ' : '') + 'Any building stops it too: dose falls indoors.' };
  }

  /* The question worth asking about: one that can be answered now, or
     failing that the one that is closest to it. */
  function hardQuestion(cse, p) {
    const qs = VG.fileQuestions(cse, p).filter((q) => !q.done);
    qs.sort((a, b) => a.missing - b.missing);
    return qs[0] || null;
  }

  /* ---------------------------------------------------------------- */
  /* the one that matters most                                         */
  /* ---------------------------------------------------------------- */
  function now(p, world) {
    if (p.hp < (p.maxhp || 100) * 0.5) {
      return { t: VG.healCount(p) ? 'You are badly hurt. Press Q to patch up.' : 'You are badly hurt and have no dressings. Press K: two cloth makes two, anywhere.' };
    }
    if (p.dose >= 45) return poisoned(p, world);
    if (p.water <= 30) return VG.needCount(p, 'thirst') ? { t: 'You are thirsty. Press G to drink.' } : { t: VG.waterAdvice(p), go: 'water' };
    if (p.food <= 30) return VG.needCount(p, 'food') ? { t: 'You are hungry. Press G to eat.' } : { t: VG.foodAdvice(p), go: 'food' };
    const cse = VG.openCase(p);
    if (!cse) return { t: 'Every file is closed. The survey is finished. The flats are yours to walk.' };
    if (readyToClose(cse, p)) return { t: 'You have what it takes to close "' + cse.title + '". ' + HOW_CLOSE };
    const qs = VG.fileQuestions(cse, p), i = qs.findIndex((q) => q.ready && !q.done);
    if (i >= 0) {
      return { t: 'You have the evidence to answer question ' + (i + 1) + ': "' + qs[i].question + '" Press J, open QUESTIONS, pick what you believe and tick the evidence for it.' };
    }
    const n = cratesHere(p);
    if (n) return { t: 'Search this room first. ' + (n === 1 ? 'One crate is' : n + ' crates are') + ' still unsearched: walk up to each and press E.' };
    const lead = VG.fileLead(p, world);
    if (!lead) return { t: 'Read back over the evidence. Press J and look at QUESTIONS.' };
    if (lead.camp) return { t: 'Raiders took evidence you need. Their camp is ' + lead.far + ' ' + lead.dir + ', guarded by three of them. Put them down and search the crate (E).' };
    if (deadly(p, world, lead.poi)) return filterFirst(p, world, 'The file leads to ' + lead.name + ' next, and the air there will kill you.');
    return {
      t: 'Find more evidence for "' + cse.title + '". The nearest place it could be is ' + lead.name + ', ' + lead.far + ' ' + lead.dir +
        '. Walk there, go in by the marked door (E), and press E at every crate.', go: 'poi:' + lead.poi.id
    };
  }

  /* ---------------------------------------------------------------- */
  /* the list                                                          */
  /* ---------------------------------------------------------------- */
  /* a(p, world, step) -> { t: what the Office says, go: what to point at,
     more: the label of the next step, if there is one } */
  const TOPICS = [
    { id: 'now', q: 'What should I do now?', a: now },
    {
      id: 'where', q: 'Where is the evidence?',
      a: function (p, w, step) {
        const cse = VG.openCase(p);
        if (!cse) return { t: 'There is no open file. You have read everything there was.' };
        const left = unread(p, w), lead = VG.fileLead(p, w);
        if (lead && lead.camp && (!left.length || step === 0)) return { t: 'Raiders have a piece of it. Their camp is ' + lead.far + ' ' + lead.dir + ' and is marked on your map (M).', more: left.length ? 'AND THE REST?' : '' };
        if (!left.length) return { t: 'You have read all the evidence on this file. What is left is the questions (J).' };
        const kinds = left.map((c) => VG.poiTypeName(c.poi.type)).filter((x, i, a) => a.indexOf(x) === i);
        if (step === 0) {
          return { t: left.length + (left.length === 1 ? ' piece is' : ' pieces are') + ' still out there. Look in: ' + list(kinds) + '. It is always in a crate, and a crate that holds it says "something labelled" when you stand by it.', more: 'TELL ME WHICH BUILDING' };
        }
        const c = left[0], here = VG.INT && VG.INT.active && VG.INT.active.poi === c.poi;
        if (here) return { t: 'It is in this room. Try every crate: the one you want says "something labelled".' };
        if (deadly(p, w, c.poi)) return filterFirst(p, w, 'The nearest piece is in ' + c.poi.name + ', ' + m(c.dist) + ' ' + c.dir + ', and the air there will kill you.');
        return { t: 'The nearest piece is in ' + c.poi.name + ', ' + m(c.dist) + ' ' + c.dir + '.', go: 'poi:' + c.poi.id };
      }
    },
    {
      id: 'heard', q: 'What did the radio just say?',
      a: function (p, w) {
        const D = VG.DYN, said = D ? D.recent(80).filter((x) => D.LOUD[x.kind]).slice(-3).reverse() : [];
        if (!said.length) return { t: 'Nothing you need to act on. The rest is chatter.' };
        const call = (D.calls || []).filter((c) => !c.answered).pop();
        return {
          t: said.map((x) => x.at + '  ' + (x.who ? x.who + ': ' : '') + x.text).join('  |  ') +
            (call ? '  |  ' + call.who + ' is still calling, from ' + call.poi.name + '. Go there and press E to answer. You do not have to.' : ''),
          go: call ? 'poi:' + call.poi.id : ''
        };
      }
    },
    {
      id: 'question', q: 'I am stuck on a question',
      a: function (p, w, step) {
        const cse = VG.openCase(p);
        const q = cse ? hardQuestion(cse, p) : null;
        if (!q) return { t: cse ? 'You have answered every question on this file. ' + HOW_CLOSE : 'There is no open file.' };
        const known = p.knownFacts, name = (id) => { const f = (cse.facts || []).find((x) => x.id === id); return '"' + (f ? f.label : id) + '"'; };
        const n = VG.fileQuestions(cse, p).findIndex((x) => x.id === q.id) + 1;
        const head = 'Question ' + n + ': "' + q.question + '" ';
        const need = q.ded.inputs || [];
        if (q.ready) {
          if (step === 0) return { t: head + 'You already hold everything it needs. It rests on ' + need.length + ' pieces of evidence, no more and no fewer. Your first wrong try is free.', more: 'WHICH EVIDENCE?' };
          if (step === 1) return { t: head + 'Cite ' + list(need.map(name)) + '. What do those say when you put them together?', more: 'JUST TELL ME' };
          return { t: head + 'Cite ' + list(need.map(name)) + ', and answer ' + name(q.ded.output) + '.' };
        }
        const missing = need.filter((id) => !known[id]);
        const says = missing.map((id) => {
          const cl = (cse.clues || []).find((x) => x.fact === id);
          if (cl) return VG.clueTaken(cl.id) ? 'something the raiders took to their camp' : 'something kept in a ' + VG.poiTypeName(cl.poi);
          const k = (cse.deductions || []).findIndex((x) => x.output === id);
          return k >= 0 ? 'the answer to question ' + (k + 1) : 'something you have not read yet';
        }).filter((x, i, a) => a.indexOf(x) === i);
        if (step === 0) return { t: head + 'You cannot answer it yet. It still needs ' + list(says) + '.', more: 'WHERE IS THAT?' };
        const at = unread(p, w).find((c) => { const cl = (cse.clues || []).find((x) => x.id === c.id); return cl && missing.indexOf(cl.fact) >= 0; });
        if (at && deadly(p, w, at.poi)) return filterFirst(p, w, 'It is in ' + at.poi.name + ', ' + m(at.dist) + ' ' + at.dir + ', and the air there will kill you.');
        if (at) return { t: 'Look in ' + at.poi.name + ', ' + m(at.dist) + ' ' + at.dir + '.', go: 'poi:' + at.poi.id };
        return { t: head + 'It still needs ' + list(says) + '. Do that first.' };
      }
    },
    {
      id: 'close', q: 'How do I close the file?',
      a: function (p) {
        const cse = VG.openCase(p);
        if (!cse) return { t: 'They are all closed.' };
        if (readyToClose(cse, p)) return { t: 'You can close it now. ' + HOW_CLOSE };
        const read = (cse.clues || []).filter((c) => p.readClues[c.id]).length, qs = VG.fileQuestions(cse, p);
        return { t: 'Three steps. Find evidence in buildings: ' + read + ' of ' + cse.clues.length + ' read. Answer the questions in the journal (J): ' + qs.filter((q) => q.done).length + ' of ' + qs.length + ' answered. Then a conclusion opens in CASES and you put it on the file. You do not always need every piece.' };
      }
    },
    {
      id: 'eat', q: 'How do I eat and drink?',
      a: function (p) {
        const f = VG.needCount(p, 'food'), d = VG.needCount(p, 'thirst');
        const t = 'Press G. It uses whatever is in your pack. You carry ' + f + ' to eat and ' + d + ' to drink. ';
        if (!f) return { t: t + VG.foodAdvice(p), go: 'food' };
        return { t: t + VG.waterAdvice(p), go: 'water' };
      }
    },
    {
      id: 'heal', q: 'How do I heal?',
      a: function (p) {
        const n = VG.healCount(p);
        return { t: (n ? 'Press Q. You have ' + n + (n === 1 ? ' dressing.' : ' dressings.') : 'You have no dressings. Press K: two cloth makes two, anywhere.') + ' You also mend slowly on your own while food and water are above a quarter and dose is under 40.' };
      }
    },
    {
      id: 'rounds', q: 'How do I get more rounds?',
      a: function (p) {
        const c = p.inv.scrap_copper || 0;
        return { t: 'Press K anywhere: two copper makes six revolver rounds. You have ' + c + ' copper' + (c >= 2 ? ', enough for ' + Math.floor(c / 2) * 6 + '.' : '. It comes out of crates and off the Rusted.') + ' A workbench makes fourteen for two copper and a gear, and makes every other kind.' };
      }
    },
    {
      id: 'pack', q: 'My pack is full. What can I do?',
      a: function (p, w) {
        const junk = VG.breakable(p), nx = VG.nextPack(p);
        const top = VG.packList(p, 'all', 'load').filter((i) => VG.spare(p, i.id) > 0)[0];
        let t = 'You carry ' + Math.round(VG.invWeight(p)) + ' of ' + VG.carryCap(p) + '. Press TAB. ';
        if (junk.length) t += 'BREAK DOWN HEAVY MATERIALS turns what nothing is made from into scrap, and weighs less. ';
        if (top) t += 'The most weight you could shed is ' + top.name + ', ' + Math.round((top.w || 1) * VG.spare(p, top.id)) + '. ';
        if (!nx) return { t: t + 'You already wear the biggest pack there is.' };
        const short = Object.keys(nx.need).filter((k) => (p.inv[k] || 0) < nx.need[k]).map((k) => (nx.need[k] - (p.inv[k] || 0)) + ' more ' + VG.item(k).name.replace(/ Scrap$/, '').toLowerCase());
        t += 'You can also make a bigger pack (K): ' + VG.item(nx.out).name + ' adds ' + VG.PACKS[nx.pack - 1].carry + '. ' +
          (short.length ? 'You need ' + list(short) + '.' : 'You have what it takes.');
        const away = !short.length && nx.station === 'bench' && !VG.benchAt(p, w);
        return { t: t + (away ? ' It is made at a workbench.' : ''), go: away && VG.nearestBench(p, w) ? 'bench' : '' };
      }
    },
    {
      id: 'bench', q: 'Where is a workbench?',
      a: function (p, w) {
        if (VG.benchAt(p, w)) return { t: 'You are standing at one. Press K.' };
        if (VG.INT && VG.INT.active && VG.hasBench(VG.INT.active.poi)) return { t: 'There is one in this room, under the WORKBENCH sign.' };
        const b = VG.nearestBench(p, w);
        return { t: 'Inside every ' + list(VG.benchKinds()) + '. They have a hammer on a board by the door.' + (b ? ' The nearest is ' + b.poi.name + ', ' + m(b.dist) + ' ' + b.dir + '.' : ''), go: b ? 'bench' : '' };
      }
    },
    {
      id: 'hunted', q: 'Who is after me, and how do I lose them?',
      a: function () {
        const t = VG.DYN ? VG.DYN.threat() : null;
        if (!t || VG.DYN.profile().call[0] <= 0) return { t: 'Nobody is hunting you. Things on the flats attack if they see you: back away while you shoot, and step out of the lane drawn on the ground.' };
        return { t: 'You are ' + t.label + '. ' + t.detail + ' Searching, reading evidence and fighting raise it. It falls on its own, and falls faster if you put down a whole patrol, break a raid or answer an honest call. They never come to the field trailer.' };
      }
    },
    {
      id: 'post', q: 'What are contracts, and where do I hand them in?',
      a: function (p, w) {
        const at = (VG.FACTIONS || []).map((f) => { const x = VG.postPlace(w, f.id, p); return x ? f.name + ' at ' + x.name + ' (' + m(x.dist) + ' ' + x.dir + ')' : ''; }).filter(Boolean);
        return { t: 'Jobs for the three factions, and they are optional. Press B to see what each wants. Bring it to that faction\'s post and press B there: ' + list(at) + '.' };
      }
    },
    {
      id: 'dose', q: 'What is dose, and how do I get rid of it?',
      a: function (p, w) {
        if (p.dose >= 45) return poisoned(p, w);
        const has = (p.inv.aid_filter || 0) > 0;
        return { t: 'Poison from the reactor yard, the refinery and bad weather. Yours is ' + Math.round(p.dose) + ' of 100, and it hurts you above 48. Get out of the bad air and it drains away. ' + (has ? 'You carry a dust filter, so it builds a third as fast.' : 'Every substation keeps a dust filter in a crate: carry it and dose builds a third as fast.') };
      }
    },
    {
      id: 'save', q: 'Is my game saved?',
      a: function () { return { t: 'Yes. Every minute, at every door, when a file closes and when you close the tab. F saves by hand.' }; }
    }
  ];

  VG.Ask = {
    topics: TOPICS,
    cur: 'now',
    step: 0,
    /* what the Office says, as data. The panel only draws it. */
    answer: function (id, step, p, world) {
      const t = TOPICS.find((x) => x.id === id);
      return t ? t.a(p || VG.Player, world || VG.World, step || 0) : null;
    }
  };

  VG.renderAsk = function () {
    const body = document.getElementById('ask-body');
    if (!body || !VG.Player || !VG.World) return;
    const A = VG.Ask;
    let h = '<p class="muted" style="font-size:11px;line-height:1.6;margin:0 0 8px">Channel three, the Survey Office. Ask what you like, as often as you like. It costs nothing.</p>';
    for (const t of TOPICS) {
      const on = t.id === A.cur;
      h += '<div class="listitem' + (on ? ' sel' : '') + '" data-ask="' + t.id + '"><div class="n">' + VG.htmlEscape(t.q) + '</div>';
      if (on) {
        const r = A.answer(t.id, A.step);
        h += '<div class="d" style="color:var(--ink);font-size:12px;line-height:1.65;margin-top:5px">' + VG.htmlEscape(r.t) + '</div>';
        if (r.go || r.more) {
          h += '<div style="margin-top:8px">' +
            (r.go ? '<span class="btn prim" data-go="' + VG.htmlEscape(r.go) + '">SHOW ME THE WAY</span> ' : '') +
            (r.more ? '<span class="btn" data-more="1">' + VG.htmlEscape(r.more) + '</span>' : '') + '</div>';
        }
      }
      h += '</div>';
    }
    body.innerHTML = h;
    body.querySelectorAll('[data-ask]').forEach((e) => {
      e.onclick = () => {
        const id = e.getAttribute('data-ask');
        if (id === A.cur) return;
        A.cur = id; A.step = 0; VG.renderAsk();
      };
    });
    body.querySelectorAll('[data-more]').forEach((e) => { e.onclick = (ev) => { ev.stopPropagation(); A.step++; VG.renderAsk(); }; });
    body.querySelectorAll('[data-go]').forEach((e) => {
      e.onclick = (ev) => {
        ev.stopPropagation();
        VG.track = e.getAttribute('data-go');
        VG.log('The strip at the top of the screen points the way, and the small map marks it.', 'good');
        VG.closePanel();
      };
    });
  };
})(window.VG);
