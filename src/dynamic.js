/* VERDIGRIS — the living flats
   ------------------------------------------------------------------
   The flats are not scenery. Traffic crosses them, people call for help,
   the rusted raid at night, convoys run the road whether or not anyone
   is watching, and the pressure builds the longer you stay out.

   Everything runs off a profile, so one build can be a lonely survey or
   a dangerous one. The dial lives in Options: Quiet / Alive / Dangerous.
   Quiet is not emptiness — weather, light and radio ambience still run —
   it just means nobody needs you and nothing is hunting you.

   The engine owns the rules. The words live in dyn_content.js, and the
   pictures live in gfx_live.js. Neither is allowed to reach in here:
   this file decides what happens, when, and what it costs. */
window.VG = window.VG || {};
(function (VG) {
  'use strict';

  /* ---------- profiles ---------- */
  /* radio/call are [min, max] seconds between events, on the game clock.
     The game runs sixty times real time, so a 30 second radio gap is
     about half a minute of story time. */
  const PROFILES = {
    quiet: {
      radio: [78, 150], call: [0, 0], raid: [0, 0], convoy: [0, 0],
      heat: 0, reward: 1.0, label: 'Quiet',
      blurb: 'Nobody needs you and nothing is hunting you. The flats keep their own weather and their own voices.'
    },
    alive: {
      radio: [17, 34], call: [95, 205], raid: [190, 430], convoy: [150, 340],
      heat: 1.0, reward: 1.0, label: 'Alive',
      blurb: 'Traffic on the band, people who need help, convoys on the road, and pressure that follows you.'
    },
    danger: {
      radio: [8, 17], call: [55, 118], raid: [95, 210], convoy: [80, 170],
      heat: 2.6, reward: 1.75, label: 'Dangerous',
      blurb: 'The band is crowded, the calls come fast, and everything you take is being counted by somebody.'
    }
  };
  VG.DYN_PROFILES = PROFILES;

  const INTENSITY_KEY = 'verdigris.intensity.v1';

  /* ---------- state ---------- */
  VG.DYN = {
    intensity: 'alive',
    heat: 0,
    messages: [],        // radio log, newest last
    calls: [],           // live distress calls
    raids: [],           // live raid events
    convoys: [],         // live convoy runs
    nextRadio: 20,
    nextCall: 110,
    nextRaid: 260,
    nextConvoy: 200,
    nextPatrol: 120,
    patrols: [],         // the people sent to find you
    huntSeq: 0,
    raidsWon: 0,
    raidsLost: 0,
    rng: null,
    seed: 0,
    helped: 0,           // survivors helped
    lured: 0,            // calls that were traps
    raidsSeen: 0,
    convoysSeen: 0,
    lastRadioKind: '',
    raidSeq: 0,
    callSeq: 0,
    convoySeq: 0,
    /* how much has actually happened. The radio log is capped, so the count
       has to live somewhere else — otherwise a busy world and a louder world
       look identical from the outside. */
    stats: { radio: 0, calls: 0, raids: 0, convoys: 0, answered: 0, lured: 0 }
  };

  /* What draws attention, and what eases it. A normal session - searching
     steadily, a fight every couple of minutes - is Noticed in about eight
     minutes and Hunted in about seventeen. Putting a patrol down is what
     brings it back: a patrol that does not report in is a patrol nobody
     can follow up. */
  VG.DYN.HEAT = { crate: 0.6, evidence: 2, kill: 3, file: 8, call: -5, raid: -6, scout: -6, patrol: -12, reported: 4, decay: 0.012, afterDown: 12 };

  function prof() { return PROFILES[VG.DYN.intensity] || PROFILES.alive; }
  VG.DYN.profile = prof;

  function content() {
    const c = VG.DYN_CONTENT || {};
    return {
      radio: c.radio || {},
      calls: c.calls || [],
      raids: c.raids || [],
      convoys: c.convoys || [],
      survivors: c.survivors || []
    };
  }
  VG.DYN.content = content;

  /* ---------- clock ---------- */
  function clock() {
    try { return VG.timeOfDay(VG.state.time).label; } catch (e) { return '--:--'; }
  }
  function hour() {
    try { return VG.timeOfDay(VG.state.time).h; } catch (e) { return 12; }
  }
  function isNight() {
    try { if (VG.isNight) return !!VG.isNight(VG.state.time); } catch (e) { /* fall through */ }
    const h = hour();
    return h >= 20 || h < 6;
  }

  /* ---------- radio log ---------- */
  VG.DYN.LOUD = { call: 'SOMEBODY IS CALLING', raid: 'RAID', warn: 'WARNING' };
  VG.DYN.push = function (kind, who, text, extra) {
    const m = { kind: kind || 'ambient', who: who || '', text: text || '', at: clock() };
    if (extra) for (const k in extra) m[k] = extra[k];
    VG.DYN.messages.push(m);
    while (VG.DYN.messages.length > 80) VG.DYN.messages.shift();
    /* Rad: "easy to miss since there is no sound or any type of alert". The
       ones that ask something of the player come up under the compass with a
       sound of their own. The rest is the band talking, and gets a breath of
       static and a lit card. */
    const loud = VG.DYN.LOUD[kind];
    if (loud) {
      if (VG.FX && VG.FX.radioAlert) VG.FX.radioAlert(loud, who, text, kind);
      else if (VG.log) VG.log('[RADIO] ' + (who ? who + ': ' : '') + text, kind === 'raid' ? 'bad' : 'clue');
    }
    if (VG.Audio && VG.Audio.radio) VG.Audio.radio(!loud ? 'chatter' : kind === 'call' ? 'call' : 'warn');
    return m;
  };

  VG.DYN.recent = function (n) {
    const msgs = VG.DYN.messages;
    const out = [];
    for (let i = msgs.length - 1; i >= 0 && out.length < n; i--) out.push(msgs[i]);
    return out.reverse();
  };

  /* ---------- intensity ---------- */
  VG.DYN.setIntensity = function (v) {
    if (!PROFILES[v]) return false;
    VG.DYN.intensity = v;
    try { localStorage.setItem(INTENSITY_KEY, v); } catch (e) { /* ignore */ }
    const P = prof();
    VG.DYN.nextRadio = Math.min(VG.DYN.nextRadio, P.radio[0]);
    if (!P.call[0]) VG.DYN.nextCall = Infinity;
    else VG.DYN.nextCall = Math.min(VG.DYN.nextCall, P.call[0]);
    if (!P.raid[0]) VG.DYN.nextRaid = Infinity;
    else VG.DYN.nextRaid = Math.min(VG.DYN.nextRaid, P.raid[0]);
    if (!P.convoy[0]) VG.DYN.nextConvoy = Infinity;
    else VG.DYN.nextConvoy = Math.min(VG.DYN.nextConvoy, P.convoy[0]);
    if (VG.log) VG.log('The flats are set to ' + P.label.toLowerCase() + '.', '');
    return true;
  };

  VG.DYN.loadIntensity = function () {
    let v = null;
    try { v = localStorage.getItem(INTENSITY_KEY); } catch (e) { v = null; }
    if (PROFILES[v]) VG.DYN.intensity = v;
    return VG.DYN.intensity;
  };

  /* ---------- init ---------- */
  VG.DYN.init = function (world, seed) {
    const D = VG.DYN;
    D.seed = seed >>> 0;
    D.rng = VG.makeRng(D.seed ^ 0x5bd1e995);
    D.messages = [];
    D.calls = [];
    D.raids = [];
    D.convoys = [];
    D.heat = 0;
    D.patrols = []; D.huntSeq = 0; D.raidsWon = 0; D.raidsLost = 0;
    D.helped = 0; D.lured = 0; D.raidsSeen = 0; D.convoysSeen = 0;
    D.raidSeq = 0; D.callSeq = 0; D.convoySeq = 0;
    D.stats = { radio: 0, calls: 0, raids: 0, convoys: 0, answered: 0, lured: 0 };
    const P = prof();
    D.nextRadio = 10 + D.rng() * 12;
    D.nextCall = P.call[0] ? P.call[0] * (0.6 + D.rng() * 0.6) : Infinity;
    D.nextRaid = P.raid[0] ? P.raid[0] * (0.6 + D.rng() * 0.6) : Infinity;
    D.nextConvoy = P.convoy[0] ? P.convoy[0] * (0.6 + D.rng() * 0.6) : Infinity;
    D.nextPatrol = 140;
    if (D.rng.chance(0.7)) {
      D.push('ambient', 'BAND', 'Copper Mesa relay is up. Anything on three, say again.');
    }
    return D;
  };

  /* ---------- picking a place ---------- */
  /* A call needs a place with a reason to be called from. Prefer the
     template's preferred POI types, then fall back to anything that is
     not where the player is standing. */
  function pickPoi(rng, world, p, types, minD, maxD) {
    const pois = world.pois || [];
    if (!pois.length) return null;
    const px = p ? p.x : 0, py = p ? p.y : 0;
    let pool = pois;
    if (types && types.length) {
      const typed = pois.filter((q) => types.indexOf(q.type) >= 0);
      if (typed.length) pool = typed;
    }
    const scored = [];
    for (const q of pool) {
      const d = VG.dist(px, py, q.x * VG.TILE, q.y * VG.TILE);
      if (minD !== undefined && d < minD) continue;
      if (maxD !== undefined && d > maxD) continue;
      scored.push({ q: q, d: d });
    }
    if (!scored.length) {
      for (const q of pool) scored.push({ q: q, d: VG.dist(px, py, q.x * VG.TILE, q.y * VG.TILE) });
    }
    if (!scored.length) return null;
    /* not the nearest one — spread the calls out around the map */
    scored.sort((a, b) => b.d - a.d);
    const take = scored.slice(0, Math.max(1, Math.min(6, scored.length)));
    return rng.pick(take).q;
  }

  /* ---------- radio ambience ---------- */
  function pickLine(rng, list) {
    if (!list || !list.length) return null;
    return rng.pick(list);
  }

  VG.DYN.radioLine = function () {
    const rng = VG.DYN.rng;
    const C = content();
    const night = isNight();
    const wk = (VG.weather && VG.weather.kind) || 'clear';
    const buckets = [];
    if (night && C.radio.night && C.radio.night.length) buckets.push(C.radio.night);
    if (C.radio.weather && C.radio.weather[wk] && C.radio.weather[wk].length) buckets.push(C.radio.weather[wk]);
    if (C.radio.ambient && C.radio.ambient.length) buckets.push(C.radio.ambient);
    if (!buckets.length) return null;
    /* the day bucket is the common case, so weight it higher */
    for (let i = 0; i < 3; i++) buckets.push(C.radio.ambient || []);
    const pool = [];
    for (const b of buckets) for (const l of b) pool.push(l);
    if (!pool.length) return null;
    let line = rng.pick(pool);
    /* do not repeat the last thing you heard */
    let guard = 0;
    while (line && line.text === VG.DYN.lastRadioKind && guard < 6) {
      line = rng.pick(pool);
      guard++;
    }
    if (line) VG.DYN.lastRadioKind = line.text;
    return line;
  };

  /* ---------- distress calls ---------- */
  VG.DYN.spawnCall = function (world, p) {
    const D = VG.DYN;
    const C = content();
    if (!C.calls.length) return null;
    const rng = D.rng;
    const tmpl = rng.pick(C.calls);
    const poi = pickPoi(rng, world, p, tmpl.poiTypes, 500, 3200);
    if (!poi) return null;
    const maxLife = tmpl.life || 420;
    const who = tmpl.who || (C.survivors.length ? rng.pick(C.survivors) : 'SURVIVOR');
    const call = {
      id: 'call' + (D.callSeq++),
      who: who,
      text: tmpl.text,
      poi: poi,
      x: poi.x * VG.TILE,
      y: poi.y * VG.TILE,
      life: maxLife,
      maxLife: maxLife,
      hostile: !!tmpl.hostile,
      reward: tmpl.reward || null,
      caseId: tmpl.caseId || null,
      clueHint: tmpl.clue || null,
      answered: false
    };
    D.calls.push(call);
    D.stats.calls++;
    if (D.calls.length > 3) D.calls.shift();
    D.push('call', who, call.text, { callId: call.id });
    if (D.nextCall !== Infinity) {
      const P = prof();
      D.nextCall = P.call[0] + rng() * (P.call[1] - P.call[0]);
    }
    return call;
  };

  /* the call you are standing next to, if any */
  VG.DYN.nearestCall = function (p, reach) {
    const D = VG.DYN;
    let best = null, bd = reach || 110;
    for (const c of D.calls) {
      if (c.answered) continue;
      const d = VG.dist(p.x, p.y, c.x, c.y);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  };

  /* ---------- reward ---------- */
  function giveItems(p, items, mult) {
    const got = [];
    for (const entry of (items || [])) {
      const id = entry[0], qty = entry[1] || 1;
      /* a ghost id here would eat the reward and produce nothing, so the
         catalog is checked before anything is handed over */
      if (!VG.item(id)) continue;
      const n = Math.max(1, Math.round(qty * mult));
      VG.invAdd(p, id, n);
      const it = VG.item(id);
      got.push((it ? it.name : id) + (n > 1 ? ' x' + n : ''));
    }
    return got;
  }

  /* A survivor's testimony accelerates a case you have already opened.
     It never opens a new one: the mystery stays the spine of the game,
     the living world just shortens the walk. */
  function giveTestimony(p, call) {
    if (!call.caseId || !VG.allCases) return null;
    const cases = VG.allCases();
    const cse = cases.find((c) => c.id === call.caseId);
    if (!cse) return null;
    const started = (p.foundClues[cse.id] || []).length > 0;
    if (!started) return null;
    const candidates = (cse.clues || []).filter((cl) => cl.fact && !p.knownFacts[cl.fact]);
    if (!candidates.length) return null;
    let cl = null;
    if (call.clueHint) cl = candidates.find((c) => c.id === call.clueHint) || null;
    if (!cl) cl = candidates[candidates.length - 1];
    if (!cl) return null;
    p.readClues[cl.id] = true;
    p.knownFacts[cl.fact] = cse.id;
    p.foundClues[cse.id] = p.foundClues[cse.id] || [];
    if (p.foundClues[cse.id].indexOf(cl.id) < 0) p.foundClues[cse.id].push(cl.id);
    return { case: cse, clue: cl };
  }

  VG.DYN.answerCall = function (call, p, world) {
    if (!call || call.answered) return false;
    const D = VG.DYN;
    call.answered = true;
    const P = prof();
    const mult = P.reward;

    if (call.hostile) {
      D.lured++;
      D.stats.lured++;
      D.heat = Math.min(100, D.heat + 4 * P.heat);
      if (VG.log) VG.log('The voice was a loop. Something moves behind you.', 'bad');
      D.push('system', 'BAND', 'No further traffic from ' + call.who + '.');
      spawnHostiles(world, call.x, call.y, 3, 'rusted');
      removeCall(D, call);
      return false;
    }

    D.helped++;
    D.stats.answered++;
    const got = giveItems(p, call.reward && call.reward.items, mult);
    const xp = Math.round((call.reward && call.reward.xp ? call.reward.xp : 40) * mult);
    if (VG.addXp) VG.addXp(p, xp, true);
    else p.xp += xp;
    if (call.reward && call.reward.rep) {
      for (const k in call.reward.rep) p.rep[k] = (p.rep[k] || 0) + call.reward.rep[k];
    }
    if (VG.log) {
      VG.log(call.who + ' is alive. ' + (got.length ? got.join(', ') + '.' : 'They have nothing to give but the time.'), 'good');
      VG.log('Survey XP +' + xp + '.', '');
    }
    const t = giveTestimony(p, call);
    if (t) {
      if (VG.log) VG.log('TESTIMONY — ' + t.clue.name + ': ' + t.clue.text, 'clue');
      if (VG.Audio && VG.Audio.clue) VG.Audio.clue();
    }
    if (VG.Help) VG.Help.mark('helped');
    VG.DYN.addHeat(VG.DYN.HEAT.call);
    D.push('call', call.who, 'I am still here. Thank you. Keep the lights off.', { callId: call.id });
    removeCall(D, calls_contains(call));
    return true;
  };

  function calls_contains(c) { return c; }

  function removeCall(D, call) {
    const i = D.calls.indexOf(call);
    if (i >= 0) D.calls.splice(i, 1);
  }

  /* ---------- hostiles ---------- */
  function spawnHostiles(world, wx, wy, n, kind, reach) {
    if (!world || !world.enemies) return [];
    const made = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * VG.TAU + Math.random() * 0.6;
      const r = 90 + Math.random() * 140;
      /* nobody is put inside a wall */
      const at = { x: wx + Math.cos(a) * r, y: wy + Math.sin(a) * r };
      if (VG.pushOut) VG.pushOut(at, 12, world);
      const tx = at.x / VG.TILE;
      const ty = at.y / VG.TILE;
      if (world.inb && !world.inb(Math.floor(tx), Math.floor(ty))) continue;
      const k = kind || 'rusted';
      const id = 'raid' + VG.DYN.raidSeq + '_' + i;
      VG.DYN.raidSeq++;
      const e = {
        id: id, x: tx, y: ty, kind: k,
        hp: k === 'warden' ? 120 : k === 'drover' ? 46 : 70,
        dmg: k === 'warden' ? 17 : k === 'drover' ? 9 : 12,
        r: 11, aggro: 0, dead: false, raid: true,
        home: { x: tx, y: ty }, loot: null,
        windup: 0, lunge: 0, lungeT: 0, lungeCd: 0, lungeAng: 0
      };
      e.maxhp = e.hp;
      if (reach) e.reach = reach;
      world.enemies.push(e);
      made.push(e);
    }
    return made;
  }
  VG.DYN.spawnHostiles = spawnHostiles;

  /* They leave. Anybody close enough to be seen going stays, and is just
     another thing on the flats from then on. */
  function disperse(world, members, p, all) {
    for (const e of members) {
      e.goal = null;
      if (e.dead) continue;
      const near = p && VG.dist(p.x, p.y, e.x * VG.TILE, e.y * VG.TILE) < 700;
      if (near && !all) { e.home = { x: e.x, y: e.y }; e.reach = 300; continue; }
      const i = world.enemies.indexOf(e);
      if (i >= 0) world.enemies.splice(i, 1);
    }
  }

  /* ---------- the raider camp ---------- */
  /* Evidence that raiders carried off is not gone. It is in a crate by a
     fire somewhere out on the flats, the fire is on the map, and there are
     three of them round it. So an ignored raid costs a walk and a fight,
     and it can never cost the file. */
  VG.placeCamp = function (world, clueId, x, y, from) {
    if (!world || !world.containers) return null;
    if (!world.camps) world.camps = [];
    if (world.camps.some((k) => k.clue === clueId)) return null;
    /* The crate it came out of remembers what it held (takenClue), so where
       the next file's evidence lands does not depend on whether this was
       stolen - see VG.placeClues. */
    for (const c of world.containers) {
      if (c.clueId === clueId && !c.camp) { c.takenClue = clueId; c.clueId = null; }
    }
    world.containers.push({
      id: 'rc_' + clueId, x: x, y: y, poi: null, tier: 2,
      opened: false, loot: null, name: 'Raider crate', clueId: clueId, camp: true
    });
    const slot = world.containers.length - 1;
    for (const cl of (world.clues || [])) {
      if (cl.id === clueId) { cl.x = x; cl.y = y; cl.container = slot; }
    }
    /* whoever was guarding the building has nothing left to guard */
    for (let i = world.enemies.length - 1; i >= 0; i--) {
      if (world.enemies[i].guardOf === clueId && !world.enemies[i].dead) world.enemies.splice(i, 1);
    }
    for (let i = 0; i < 3; i++) {
      const a = 0.5 + i * VG.TAU / 3;
      const hx = x + 0.5 + Math.cos(a) * 3.6, hy = y + 0.5 + Math.sin(a) * 3.6;
      world.enemies.push({
        id: 'rc_' + clueId + '_' + i, x: hx, y: hy, kind: 'rusted', hp: 70, maxhp: 70, dmg: 12,
        r: 11, aggro: 0, dead: false, loot: null, home: { x: hx, y: hy },
        guardPoi: 'camp', guardHome: { x: hx, y: hy },
        windup: 0, lunge: 0, lungeT: 0, lungeCd: 0, lungeAng: 0
      });
    }
    const camp = { clue: clueId, x: x, y: y, from: from || '' };
    world.camps.push(camp);
    return camp;
  };

  /* the camps that still hold something the open file wants */
  VG.openCamps = function (world, p) {
    if (!world || !world.camps || !p) return [];
    const cse = VG.openCase ? VG.openCase(p) : null;
    return world.camps.filter((k) => !(p.readClues && p.readClues[k.clue]) &&
      !!cse && cse.clues.some((cl) => cl.id === k.clue));
  };

  /* open ground, away from any building, the reactor and the trailer */
  function campSpot(rng, world, poi) {
    for (let t = 0; t < 200; t++) {
      const a = rng() * VG.TAU, r = 24 + rng() * (24 + t * 0.4);
      const x = Math.round(poi.x + Math.cos(a) * r), y = Math.round(poi.y + Math.sin(a) * r);
      if (x < 8 || y < 8 || x > world.W - 8 || y > world.H - 8) continue;
      if (world.yard && VG.dist(x, y, world.yard.x, world.yard.y) < 50) continue;
      if (world.start && VG.dist(x, y, world.start.x, world.start.y) < 20) continue;
      if (world.biomeAt && VG.BIOME && VG.BIOME[world.biomeAt(x, y)].key === 'refinery') continue;
      if (world.pois.some((q) => VG.dist(x, y, q.x, q.y) < 9)) continue;
      return { x: x, y: y };
    }
    return null;
  }

  /* the open file's unread evidence in this building, if there is any */
  function evidenceAt(world, poi, p) {
    const cse = p && VG.openCase ? VG.openCase(p) : null;
    if (!cse) return null;
    for (const i of (poi.containers || [])) {
      const c = world.containers[i];
      if (!c || !c.clueId || (p.readClues && p.readClues[c.clueId])) continue;
      if (cse.clues.some((cl) => cl.id === c.clueId)) return c.clueId;
    }
    return null;
  }

  /* Raiders go where there is something to take, and near enough that a
     player who sets off when the band speaks can be there in time. */
  function raidTarget(rng, world, p, types) {
    const open = [];
    for (const q of (world.pois || [])) {
      if (types && types.length && types.indexOf(q.type) < 0) continue;
      if (p) {
        const d = VG.dist(p.x, p.y, q.x * VG.TILE, q.y * VG.TILE);
        if (d < 700 || d > 2800) continue;
      }
      if (!(q.containers || []).some((i) => VG.crateSearchable(world.containers[i], p))) continue;
      open.push(q);
    }
    if (open.length) return rng.pick(open);
    return pickPoi(rng, world, p, types, 400, 4200);
  }

  /* About a third of raids are after what the open file is after, when any of
     it is in reach. Left to chance that was three raids in a hundred, and the
     camp was a thing nobody would ever see. */
  VG.DYN.PAPER = 0.35;
  function paperRaid(rng, world, p, raids) {
    if (!p || (VG.openCamps(world, p)).length || rng() >= VG.DYN.PAPER) return null;
    const out = [];
    for (const q of (world.pois || [])) {
      const d = VG.dist(p.x, p.y, q.x * VG.TILE, q.y * VG.TILE);
      if (d < 700 || d > 2800 || !evidenceAt(world, q, p)) continue;
      for (const t of raids) if ((t.poiTypes || []).indexOf(q.type) >= 0) out.push({ tmpl: t, poi: q });
    }
    return out.length ? rng.pick(out) : null;
  }

  function makeRaid(tmpl, poi) {
    const warn = tmpl.warn || 55, fight = tmpl.fight || 320;
    return {
      id: 'raid' + (VG.DYN.raidSeq++),
      tmpl: tmpl.id,
      name: tmpl.name || (poi.name + ' raid'),
      text: tmpl.text || 'They are coming.',
      poi: poi,
      x: poi.x * VG.TILE,
      y: poi.y * VG.TILE,
      size: tmpl.size || 4,
      warn: warn,          // seconds before they arrive
      fight: fight,        // seconds after that until the place is stripped
      life: warn + fight,
      spawned: false,
      done: false,
      members: [],
      rep: tmpl.rep || null
    };
  }

  /* what the marker says about the time left */
  VG.DYN.raidClock = function (r) {
    if (!r || typeof r.fight !== 'number') return '';
    const s = Math.max(0, Math.ceil(r.spawned ? r.life : r.life - r.fight));
    const t = Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
    return r.spawned ? t + ' until it is stripped' : 'they arrive in ' + t;
  };

  function factionName(id) {
    const f = (VG.FACTIONS || []).find((x) => x.id === id);
    return f ? f.name : id;
  }

  /* everybody who came is down */
  function raidWon(r, p, world) {
    const D = VG.DYN, mult = prof().reward;
    r.done = true;
    D.raidsWon++;
    const got = giveItems(p, [['scrap_copper', 2 + r.size], ['ammo_slug', 4]], mult);
    const xp = Math.round((40 + 10 * r.size) * mult);
    if (VG.addXp) VG.addXp(p, xp, true); else p.xp += xp;
    const said = [];
    for (const k in (r.rep || {})) {
      const n = Math.abs(r.rep[k]);
      p.rep[k] = (p.rep[k] || 0) + n;
      said.push(factionName(k) + ' +' + n);
    }
    VG.DYN.addHeat(VG.DYN.HEAT.raid);
    if (VG.log) VG.log(r.poi.name + ' held. ' + got.join(', ') + '. Survey XP +' + xp + (said.length ? '. ' + said.join(', ') : '') + '.', 'good');
    D.push('system', 'BAND', r.poi.name + ' is still standing. Whoever that was, thank you.');
    if (VG.FX) VG.FX.banner('RAID BROKEN', r.poi.name, { sub: said.length ? 'Standing: ' + said.join(', ') : 'They will not try that one again tonight.', color: '#93b45a', hold: 2800 });
  }

  /* nobody came, or nobody stayed */
  function raidLost(r, p, world) {
    const D = VG.DYN;
    r.done = true;
    D.raidsLost++;
    let took = null;
    const clue = VG.openCamps && !VG.openCamps(world, p).length ? evidenceAt(world, r.poi, p) : null;
    if (clue) {
      const at = campSpot(D.rng, world, r.poi);
      if (at) took = VG.placeCamp(world, clue, at.x, at.y, r.poi.name);
    }
    let emptied = 0;
    for (const i of (r.poi.containers || [])) {
      const c = world.containers[i];
      if (!c || c.opened) continue;
      c.opened = true; c.loot = []; c.surprise = null; c.partial = false;
      emptied++;
    }
    /* Standing you have earned can be lost this way. It never puts you in
       the red: nobody blames a surveyor for a raid they did not start. */
    const said = [];
    for (const k in (r.rep || {})) {
      if (p && p.rep && p.rep[k] > 0) { p.rep[k] -= 1; said.push(factionName(k) + ' -1'); }
    }
    disperse(world, r.members, p, false);
    const tail = said.length ? ' ' + said.join(', ') + '.' : '';
    if (took) {
      const dir = VG.compassDir ? VG.compassDir(took.x - r.poi.x, took.y - r.poi.y) : '';
      if (VG.log) VG.log('Raiders stripped ' + r.poi.name + ' and carried off evidence your file needs.' + tail, 'bad');
      D.push('warn', 'BAND', 'They have a fire going ' + dir + ' of ' + r.poi.name + '. They took paper. Who takes paper.');
      if (VG.FX) VG.FX.banner('EVIDENCE TAKEN', 'Raider camp, ' + dir + ' of ' + r.poi.name, { sub: 'It is marked on your map. Go and get it back.', color: '#d06a4a', hold: 3600 });
    } else {
      if (VG.log) VG.log('Raiders stripped ' + r.poi.name + '. ' + (emptied ? 'Nothing is left in the crates.' : 'There was little left to take.') + tail, 'bad');
      D.push('system', 'BAND', 'The shooting at ' + r.poi.name + ' has stopped. They took what was there.');
    }
  }

  VG.DYN.spawnRaid = function (world, p) {
    const D = VG.DYN;
    const C = content();
    if (!C.raids.length) return null;
    const rng = D.rng;
    const paper = paperRaid(rng, world, p, C.raids);
    const tmpl = paper ? paper.tmpl : rng.pick(C.raids);
    const poi = paper ? paper.poi : raidTarget(rng, world, p, tmpl.poiTypes);
    if (!poi) return null;
    const raid = makeRaid(tmpl, poi);
    D.raids.push(raid);
    D.raidsSeen++;
    D.stats.raids++;
    D.push('warn', 'BAND', raid.name + '. ' + raid.text + ' That is ' + poi.name + '.', { raidId: raid.id });
    const P = prof();
    D.nextRaid = P.raid[0] + rng() * (P.raid[1] - P.raid[0]);
    return raid;
  };

  /* ---------- convoys ---------- */
  VG.DYN.spawnConvoy = function (world, p) {
    const D = VG.DYN;
    const C = content();
    if (!C.convoys.length) return null;
    const rng = D.rng;
    const tmpl = rng.pick(C.convoys);
    const w = world;
    const from = tmpl.from === 'west' ? { x: 3, y: Math.round(w.H * 0.88) }
      : tmpl.from === 'north' ? { x: Math.round(w.W * 0.94), y: 4 }
        : { x: Math.round(w.W * 0.5), y: 4 };
    const yard = w.yard || { x: w.W >> 1, y: w.H >> 1 };
    const town = w.town || yard;
    const mine = w.mine || yard;
    const to = tmpl.to === 'yard'
      ? { x: yard.x, y: yard.y }
      : tmpl.to === 'town' ? { x: town.x, y: town.y }
        : { x: mine.x, y: mine.y };
    const conv = {
      id: 'convoy' + (D.convoySeq++),
      name: tmpl.name || 'Convoy',
      text: tmpl.text || '',
      from: from, to: to,
      t: 0,
      dur: tmpl.duration || 300,
      trucks: tmpl.trucks || 3,
      alerted: false,
      done: false
    };
    D.convoys.push(conv);
    D.convoysSeen++;
    D.stats.convoys++;
    D.push('system', 'BAND', conv.name + ' is on the road. ' + conv.text, { convoyId: conv.id });
    const P = prof();
    D.nextConvoy = P.convoy[0] + rng() * (P.convoy[1] - P.convoy[0]);
    return conv;
  };

  VG.DYN.convoyPos = function (conv) {
    const t = Math.max(0, Math.min(1, conv.t / conv.dur));
    return {
      x: VG.lerp(conv.from.x, conv.to.x, t) * VG.TILE,
      y: VG.lerp(conv.from.y, conv.to.y, t) * VG.TILE,
      t: t
    };
  };

  /* ---------- pressure ---------- */
  VG.DYN.addHeat = function (n) {
    const D = VG.DYN;
    const P = prof();
    if (!P.heat) return;
    const before = D.heat;
    D.heat = Math.max(0, Math.min(100, D.heat + n * P.heat));
    const band = (v) => (v >= 75 ? 3 : v >= 45 ? 2 : v >= 20 ? 1 : 0);
    if (band(D.heat) > band(before)) {
      const msgs = [
        'Somebody has written your tag down. They have sent one out to look.',
        'You have been counted twice this week. Patrols are out, and they know what you are looking for.',
        'They know your name. A Warden is walking with them now.'
      ];
      D.push('warn', 'BAND', msgs[band(D.heat) - 1]);
      /* the first one is not long coming */
      D.nextPatrol = Math.min(D.nextPatrol, 20);
    }
  };

  /* A kill is noise. Putting down the thing that was sent to find you is
     not: that is one less pair of eyes, and it is paid when the last of
     them is down. */
  VG.DYN.onKill = function (e) {
    if (e && e.raid) return;
    VG.DYN.addHeat(VG.DYN.HEAT.kill);
  };

  /* You went down. As far as anybody out there knows, that is the end of it. */
  VG.DYN.onDown = function (world) {
    const D = VG.DYN;
    for (const pt of D.patrols) disperse(world, pt.members, null, true);
    D.patrols = [];
    D.heat = Math.min(D.heat, VG.DYN.HEAT.afterDown);
    D.nextPatrol = 120;
  };

  /* ---------- patrols ---------- */
  /* Noticed: one scout walks to where you were when it was sent.
     Hunted:  three or four. Every other one walks you down, and learns
              where you have got to every few seconds. The rest wait at the
              nearest building your file still needs.
     Marked:  the same, faster, with a Warden.
     Never more than one patrol at a time, and never at the trailer. */
  VG.DYN.REFUGE = 420;
  VG.DYN.sendPatrol = function (world, p) {
    const D = VG.DYN, rng = D.rng, lv = VG.DYN.threat().level;
    if (!lv || !p || !world || !world.enemies) return null;
    let kind = 'scout', reach = 420;
    let at = null, poi = null;
    if (lv >= 2) {
      kind = 'hunt'; reach = 620;
      if (D.huntSeq++ % 2 === 1) {
        const lead = VG.fileLead ? VG.fileLead(p, world) : null;
        if (lead && !lead.camp && lead.dist > 700) {
          kind = 'wait'; reach = 300; poi = lead.poi;
          at = { x: poi.x * VG.TILE, y: poi.y * VG.TILE };
        }
      }
    }
    for (let i = 0; i < 12 && !at; i++) {
      const a = rng() * VG.TAU, r = 1000 + rng() * 250;
      const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
      if (world.inb && !world.inb(Math.floor(x / VG.TILE), Math.floor(y / VG.TILE))) continue;
      at = { x: x, y: y };
    }
    if (!at) return null;
    const n = lv === 1 ? 1 : lv === 2 && D.heat < 60 ? 3 : lv === 2 ? 4 : 3;
    let members = spawnHostiles(world, at.x, at.y, n, 'rusted', reach);
    if (lv === 3) members = members.concat(spawnHostiles(world, at.x, at.y, 1, 'warden', reach));
    if (!members.length) return null;
    const pt = { kind: kind, level: lv, members: members, poi: poi, seen: false, look: 0, life: kind === 'scout' ? 70 : kind === 'wait' ? 260 : 110 };
    D.patrols.push(pt);
    if (kind !== 'wait') point(pt, p);
    const dir = VG.compassDir ? VG.compassDir(at.x - p.x, at.y - p.y) : '';
    const say = kind === 'scout' ? 'One of them is walking this way from the ' + dir + '.'
      : kind === 'wait' ? 'A patrol has gone to wait at a ' + (VG.poiTypeName ? VG.poiTypeName(poi.type) : poi.name) + ' your file needs.'
        : 'A patrol is coming for you from the ' + dir + (lv === 3 ? ', with a Warden.' : '.');
    if (VG.log) VG.log(say, 'bad');
    D.push('warn', 'BAND', kind === 'wait' ? 'They are not looking any more. They are waiting.' : 'Movement on the flats, ' + dir + ' of the surveyor.');
    return pt;
  };

  /* tell them where you are, spread out a little so they do not stack */
  function point(pt, p) {
    pt.look = pt.level >= 3 ? 6 : 12;
    pt.members.forEach((e, i) => { e.goal = { x: p.x + (i - 1) * 46, y: p.y + (i % 2 ? 30 : -30) }; });
  }

  function updatePatrols(dt, p, world) {
    const D = VG.DYN;
    for (let i = D.patrols.length - 1; i >= 0; i--) {
      const pt = D.patrols[i];
      const alive = pt.members.filter((e) => !e.dead);
      let over = false;
      if (!alive.length) {
        over = true;
        VG.DYN.addHeat(pt.kind === 'scout' ? VG.DYN.HEAT.scout : VG.DYN.HEAT.patrol);
        if (VG.log) VG.log(pt.kind === 'scout' ? 'The scout will not be reporting in.' : 'That patrol will not be reporting in. The pressure eases.', 'good');
      } else {
        pt.life -= dt; pt.look -= dt;
        const chasing = alive.some((e) => e.aggro > 0);
        if (chasing) pt.seen = true;
        if (pt.kind === 'hunt' && pt.look <= 0) point(pt, p);
        if (pt.life <= 0 && !chasing) {
          over = true;
          disperse(world, alive, p, false);
          if (pt.seen) {
            VG.DYN.addHeat(VG.DYN.HEAT.reported);
            D.push('warn', 'BAND', 'They lost the surveyor. They know which way, though.');
          }
        }
      }
      if (over) {
        D.patrols.splice(i, 1);
        const lv = VG.DYN.threat().level;
        D.nextPatrol = lv >= 3 ? 55 : lv === 2 ? 80 : 100;
      }
    }
    D.nextPatrol -= dt;
    if (D.nextPatrol > 0 || D.patrols.length || !VG.DYN.threat().level) return;
    /* the trailer is the one place they do not come, and one fight at a time */
    const home = world.start && VG.dist(p.x, p.y, world.start.x * VG.TILE, world.start.y * VG.TILE) < VG.DYN.REFUGE;
    const busy = D.raids.some((r) => r.spawned && VG.dist(p.x, p.y, r.x, r.y) < 900);
    if (home || busy || !VG.DYN.sendPatrol(world, p)) D.nextPatrol = 10;
  }

  VG.DYN.threat = function () {
    const D = VG.DYN;
    const h = D.heat;
    let level = 0, label = 'Unwatched', detail = 'Nobody is looking for you.', color = '#8a8578';
    if (h >= 20) { level = 1; label = 'Noticed'; detail = 'A scout is out looking for you.'; color = '#cfcabb'; }
    if (h >= 45) { level = 2; label = 'Hunted'; detail = 'Patrols hunt you. Put one down to ease it.'; color = '#d09a4a'; }
    if (h >= 75) { level = 3; label = 'Marked'; detail = 'A Warden leads them. Fight, or get clear.'; color = '#d06a4a'; }
    return { level: level, label: label, detail: detail, color: color, heat: h };
  };

  /* ---------- markers for the map ---------- */
  VG.DYN.markers = function (world) {
    const D = VG.DYN;
    const out = [];
    for (const c of D.calls) {
      if (c.answered) continue;
      out.push({ x: c.x, y: c.y, kind: 'call', label: c.who, sub: 'distress call' });
    }
    for (const r of D.raids) {
      if (r.done) continue;
      out.push({ x: r.x, y: r.y, kind: 'raid', label: r.name, sub: VG.DYN.raidClock(r) || (r.spawned ? 'under attack' : 'incoming') });
    }
    for (const k of VG.openCamps(world, VG.Player)) {
      out.push({ x: (k.x + 0.5) * VG.TILE, y: (k.y + 0.5) * VG.TILE, kind: 'camp', label: 'Raider camp', sub: 'holds stolen evidence' });
    }
    for (const v of D.convoys) {
      if (v.done) continue;
      const pos = VG.DYN.convoyPos(v);
      out.push({ x: pos.x, y: pos.y, kind: 'convoy', label: v.name, sub: 'on the road' });
    }
    return out;
  };

  /* ---------- the update ---------- */
  VG.DYN.update = function (dt, p, world) {
    const D = VG.DYN;
    if (!D.rng) D.init(world, world ? world.seed : 1);
    const P = prof();
    const rng = D.rng;

    /* --- radio --- */
    D.nextRadio -= dt;
    if (D.nextRadio <= 0) {
      const line = VG.DYN.radioLine();
      if (line) { D.push(line.kind || 'ambient', line.who || 'BAND', line.text); D.stats.radio++; }
      D.nextRadio = P.radio[0] + rng() * (P.radio[1] - P.radio[0]);
    }

    /* --- calls --- */
    D.nextCall -= dt;
    if (D.nextCall <= 0 && P.call[0]) {
      VG.DYN.spawnCall(world, p);
      if (D.nextCall === Infinity) D.nextCall = P.call[0];
    }
    for (let i = D.calls.length - 1; i >= 0; i--) {
      const c = D.calls[i];
      c.life -= dt;
      if (c.life <= 0) {
        if (VG.log) VG.log('The carrier for ' + c.who + ' has gone quiet.', 'bad');
        D.push('system', 'BAND', 'No further traffic from ' + c.who + '.');
        D.calls.splice(i, 1);
      }
    }

    /* --- raids --- */
    D.nextRaid -= dt;
    if (D.nextRaid <= 0 && P.raid[0]) {
      /* the rusted come out after dark. In daylight the timer rolls over
         again, so the first raid of the night lands soon after dusk. */
      if (D.raids.length) {
        /* one at a time: a raid you cannot reach because you are at the
           other one is not a choice */
        D.nextRaid = 20;
      } else if (isNight()) {
        VG.DYN.spawnRaid(world, p);
        if (D.nextRaid === Infinity) D.nextRaid = P.raid[0];
      } else {
        D.nextRaid = 20;
      }
    }
    for (let i = D.raids.length - 1; i >= 0; i--) {
      const r = D.raids[i];
      r.life -= dt;
      if (!r.spawned && r.life <= r.fight) {
        r.spawned = true;
        const made = r.members = spawnHostiles(world, r.x, r.y, r.size, 'rusted');
        if (VG.log) VG.log('Raiders hit ' + r.poi.name + '. ' + made.length + ' of them.', 'bad');
        D.push('raid', 'BAND', r.poi.name + ' is under attack. ' + made.length + ' hostiles.', { raidId: r.id });
        if (VG.Audio && VG.Audio.hurt) VG.Audio.hurt();
      }
      if (p && r.spawned && r.members.length && r.members.every((e) => e.dead)) raidWon(r, p, world);
      /* they do not strip a place somebody is still standing in front of */
      else if (p && r.spawned && r.life < 20 && VG.dist(p.x, p.y, r.x, r.y) < 560) r.life = 20;
      else if (r.life <= 0) raidLost(r, p, world);
      if (r.done) D.raids.splice(i, 1);
    }

    /* --- convoys --- */
    D.nextConvoy -= dt;
    if (D.nextConvoy <= 0 && P.convoy[0]) {
      VG.DYN.spawnConvoy(world, p);
      if (D.nextConvoy === Infinity) D.nextConvoy = P.convoy[0];
    }
    for (let i = D.convoys.length - 1; i >= 0; i--) {
      const v = D.convoys[i];
      v.t += dt;
      if (v.t >= v.dur) {
        D.push('system', 'BAND', v.name + ' has made the yard.');
        D.convoys.splice(i, 1);
      }
    }

    /* --- pressure --- */
    if (P.heat) {
      D.heat = Math.max(0, D.heat - VG.DYN.HEAT.decay * dt * P.heat);
      if (p && world && world.enemies) updatePatrols(dt, p, world);
    } else D.nextPatrol = 120;

    /* --- raid hostiles keep a longer leash than the ambient ones --- */
    if (world && world.enemies && p) {
      for (const e of world.enemies) {
        if (e.dead || !e.raid) continue;
        const d = VG.dist(p.x, p.y, e.x * VG.TILE, e.y * VG.TILE);
        if (d < (e.reach || 620)) e.aggro = 3.0;
      }
    }
  };

  /* ---------- save / load ---------- */
  VG.DYN.save = function () {
    const D = VG.DYN;
    return {
      intensity: D.intensity,
      heat: D.heat,
      helped: D.helped,
      lured: D.lured,
      raidsSeen: D.raidsSeen,
      convoysSeen: D.convoysSeen,
      raidsWon: D.raidsWon,
      raidsLost: D.raidsLost,
      nextRaid: isFinite(D.nextRaid) ? D.nextRaid : null,
      /* a raid in progress is kept, or closing the tab would be the way
         to get out of one */
      raids: D.raids.filter((r) => !r.done && r.tmpl).map((r) => ({
        tmpl: r.tmpl, poi: r.poi.id, life: r.life, spawned: r.spawned,
        left: r.members.filter((e) => !e.dead).length
      }))
    };
  };

  VG.DYN.load = function (d) {
    if (!d) return;
    const D = VG.DYN;
    if (PROFILES[d.intensity]) D.intensity = d.intensity;
    if (typeof d.heat === 'number') D.heat = Math.max(0, Math.min(100, d.heat));
    if (typeof d.helped === 'number') D.helped = d.helped;
    if (typeof d.lured === 'number') D.lured = d.lured;
    if (typeof d.raidsSeen === 'number') D.raidsSeen = d.raidsSeen;
    if (typeof d.convoysSeen === 'number') D.convoysSeen = d.convoysSeen;
    if (typeof d.raidsWon === 'number') D.raidsWon = d.raidsWon;
    if (typeof d.raidsLost === 'number') D.raidsLost = d.raidsLost;
    if (typeof d.nextRaid === 'number' && prof().raid[0]) D.nextRaid = d.nextRaid;
    const world = VG.World;
    for (const s of (world && prof().raid[0] ? (d.raids || []) : [])) {
      const tmpl = content().raids.find((x) => x.id === s.tmpl);
      const poi = (world.pois || []).find((q) => q.id === s.poi);
      if (!tmpl || !poi || !(s.life > 0)) continue;
      const r = makeRaid(tmpl, poi);
      r.life = Math.min(r.life, s.life);
      if (s.spawned) {
        r.spawned = true;
        r.members = spawnHostiles(world, r.x, r.y, Math.max(1, Math.min(r.size, s.left || 1)), 'rusted');
      }
      D.raids.push(r);
    }
  };
})(window.VG);
