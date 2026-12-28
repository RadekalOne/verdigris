// VERDIGRIS — factions and contracts
window.VG = window.VG || {};
var VG = window.VG;

VG.FACTIONS = [
  {
    id: 'ledger',
    name: 'The Ledger',
    color: '#7fb4c8',
    blurb: 'A salvage bureaucracy that keeps the paper record of the old world, down to the column and the signature. They want the record to stay true and legible, and they will not forgive a page that stops making sense.'
  },
  {
    id: 'choir',
    name: 'The Choir',
    color: '#c08ce0',
    blurb: 'A congregation convinced that Copper Mesa Station should be restarted and the town returned around it. They worship the machine rather than the people who lived beside it, and they treat the town as a temporary condition.'
  },
  {
    id: 'free_line',
    name: 'Free Line',
    color: '#e8b34a',
    blurb: 'Independent scrap traders who want the flats opened up and the grid running so trade can resume. They care about tonnage, fuel, and whether the road is passable, and they answer to nobody but the weather.'
  }
];

VG.QUESTS = [
  {
    id: 'q_ledger_manifest_reconciliation',
    faction: 'ledger',
    title: 'Manifest Reconciliation',
    desc: 'The Ledger wants the copper line on the salvage manifest reconciled against what actually left the site. Bring six units of copper scrap so the column can be closed without an amendment.',
    repNeeded: 0,
    requires: { items: ['scrap_copper'] },
    target: 6,
    reward: { items: ['scrap_gear'], rep: { ledger: 3 }, xp: 120 }
  },
  {
    id: 'q_ledger_shift_log_recovery',
    faction: 'ledger',
    title: 'Missing Shift Log',
    desc: 'A shift ledger went missing the week the station was declared safe. If it turns up, the Ledger will take a copy and pay for the inconvenience of the trouble it caused you.',
    repNeeded: 2,
    requires: { case: 'case_torque' },
    target: 1,
    reward: { items: ['int_shift_log', 'ledger_token'], rep: { ledger: 4 }, xp: 200 }
  },
  {
    id: 'q_ledger_ledgers_gap',
    faction: 'ledger',
    title: 'The Gap in the Ledger',
    desc: 'There is a stretch of the record with nothing in it, and the Ledger does not tolerate blank columns. Establish what happened, then hand them the manifest pages that explain it.',
    repNeeded: 4,
    requires: { case: 'case_ledgers_gap' },
    target: 3,
    reward: { items: ['int_manifest_ledger', 'scrap_copper'], rep: { ledger: 5 }, xp: 260 }
  },
  {
    id: 'q_ledger_storm_ward_audit',
    faction: 'ledger',
    title: 'Storm Ward Audit',
    desc: 'The storm ward kept its own books, and they do not agree with the station. The Ledger wants the ward records catalogued and the disagreement written up in the margin.',
    repNeeded: 6,
    requires: { case: 'case_storm_ward' },
    target: 2,
    reward: { items: ['case_manifest_carbon', 'mat_lead_shield'], rep: { ledger: 6 }, xp: 340 }
  },
  {
    id: 'q_choir_primer',
    faction: 'choir',
    title: 'Primer',
    desc: 'The Choir asks for four shards of ceramic for the recitation lamps, and asks that they be clean. They pay in copper, and they remember who brought it.',
    repNeeded: 0,
    requires: { items: ['scrap_ceramic'] },
    target: 4,
    reward: { items: ['scrap_copper'], rep: { choir: 3 }, xp: 100 }
  },
  {
    id: 'q_choir_recital_parts',
    faction: 'choir',
    title: 'Recitation Parts',
    desc: 'Parts of a recitation were broadcast on a loop for eleven nights, and the Choir has since reconstructed them from memory, badly. Find the original script and they will part with the copies they made from it.',
    repNeeded: 2,
    requires: { case: 'case_radio_broadcast' },
    target: 3,
    reward: { items: ['int_choir_hymn', 'scrap_ceramic'], rep: { choir: 4 }, xp: 210 }
  },
  {
    id: 'q_choir_restoration_rite',
    faction: 'choir',
    title: 'The Restoration Rite',
    desc: 'The Choir believes the station was never decommissioned, only interrupted. Find out who took the station master’s place and the Choir will explain what they intend to do with the answer.',
    repNeeded: 5,
    requires: { case: 'case_the_replacement' },
    target: 1,
    reward: { items: ['case_choir_reward'], rep: { choir: 6 }, xp: 380 }
  },
  {
    id: 'q_free_line_caravan_copper',
    faction: 'free_line',
    title: 'Caravan Copper',
    desc: 'Free Line is running a load out to the relay before the road dries and hardens. Eight units of copper scrap, clean and cut down, and they will pay above the station rate.',
    repNeeded: 0,
    requires: { items: ['scrap_copper'] },
    target: 8,
    reward: { items: ['mat_copper_ingot', 'scrap_copper'], rep: { free_line: 3 }, xp: 110 }
  },
  {
    id: 'q_free_line_shelter_survey',
    faction: 'free_line',
    title: 'Shelter Survey',
    desc: 'Traders want to know which of the flats shelters still stand and which way their doors hang. Survey the shelters, then bring back the gear that was not worth leaving behind.',
    repNeeded: 3,
    requires: { case: 'case_shelter_inventory' },
    target: 5,
    reward: { items: ['scrap_gear', 'mat_oil_drum'], rep: { free_line: 4 }, xp: 220 }
  },
  {
    id: 'q_free_line_canteen_rumor',
    faction: 'free_line',
    title: 'Canteen Rumor',
    desc: 'A letter went out of the canteen on the last night and the trader network will pay for the story behind it. Find the letter, and tell them what the canteen was doing with the keys.',
    repNeeded: 4,
    requires: { case: 'case_letter_canteen' },
    target: 2,
    reward: { items: ['misc_canteen_letter', 'aid_ration_tin'], rep: { free_line: 5 }, xp: 280 }
  },
  {
    id: 'q_free_line_quiet_week_freight',
    faction: 'free_line',
    title: 'Quiet Week Freight',
    desc: 'Whatever happened during the quiet week, the road has been passable since, and Free Line intends to keep it that way. Establish what went out and they will move fuel through the flats for you.',
    repNeeded: 6,
    requires: { case: 'case_quiet_week' },
    target: 3,
    reward: { items: ['mat_fuel_tablet', 'scrap_gear'], rep: { free_line: 7 }, xp: 360 }
  }
];

  /* ---------- the posts ----------
     Where each faction keeps its post.

     A contract that can be handed in from anywhere is a checklist, and a
     checklist does not make you walk anywhere. The posts put the factions in
     the world: The Ledger works out of the bank, The Choir out of the chapel,
     Free Line out of the substation. These are buildings the flats already
     have - a post is a desk in a building that is already there, not a new
     kind of building to draw or a new room to furnish.

     There is exactly one bank and one chapel. There are four substations, so
     the Free Line post is the one nearest the start - which is also the one
     the survey is pointed at first, so the post is on the way rather than a
     separate trip. The choice is a function of the seed and nothing else, so
     it is the same post in every world built from that seed. */
  VG.FACTION_POST = { ledger: 'bank', choir: 'chapel', free_line: 'substation' };

  VG.postPoi = function (world, faction) {
    if (!world || !faction) return null;
    const kind = VG.FACTION_POST[faction];
    if (!kind) return null;
    const s = world.start || { x: 0, y: 0 };
    let best = null, bd = Infinity;
    for (const poi of world.pois) {
      if (poi.type !== kind) continue;
      const d = VG.dist(poi.x, poi.y, s.x, s.y);
      if (!best || d < bd || (d === bd && String(poi.id) < String(best.id))) { bd = d; best = poi; }
    }
    return best;
  };

  /* The post as a place the player can act on: how far, which way, and the
     name they will recognise on the map. */
  VG.postPlace = function (world, faction, p) {
    const poi = VG.postPoi(world, faction);
    if (!poi) return null;
    const out = {
      poi: poi, faction: faction,
      name: poi.name || VG.poiTypeName(poi.type),
      kind: VG.poiTypeName(poi.type),
      dist: 0, dir: '', here: false
    };
    if (p) {
      out.dist = VG.dist(p.x, p.y, poi.x * VG.TILE, poi.y * VG.TILE);
      out.dir = VG.compassDir(poi.x * VG.TILE - p.x, poi.y * VG.TILE - p.y);
      out.here = out.dist <= VG.poiReach(poi);
    }
    return out;
  };

  /* The faction whose post this building is, if it is one. */
  VG.postFactionOf = function (poi) { return (poi && poi.post) || null; };

  /* ---------- squaring an account ---------- */
  /* A theory the Office refuses costs a point with the Ledger, and reopening
     a file costs two. The first Ledger contract needs a standing of nought -
     so a surveyor who guessed badly early on went below nought, was told
     "they will not deal with you", and had no way back except the one thing
     they were bad at. Standing was a door that locked from the outside.

     A faction will always take scrap to square an account. It is dear, it
     is paid at their post like everything else, and it only ever brings you
     back to nought: it cannot be used to buy your way up. */
  VG.SETTLE = { item: 'scrap_copper', per: 4 };
  VG.debtWith = function (p, faction) {
    const r = (p && p.rep && p.rep[faction]) || 0;
    return r < 0 ? -r : 0;
  };
  VG.settleCost = function (p, faction) { return VG.debtWith(p, faction) * VG.SETTLE.per; };
  /* pays off as many points as the copper covers */
  VG.settleAccount = function (p, faction, world) {
    const debt = VG.debtWith(p, faction);
    if (!debt) return { ok: false, why: 'none' };
    const place = VG.postPlace ? VG.postPlace(world || VG.World, faction, p) : null;
    if (!place) return { ok: false, why: 'uncharted' };
    if (!place.here) return { ok: false, why: 'away', place: place };
    const have = p.inv[VG.SETTLE.item] || 0;
    const points = Math.min(debt, Math.floor(have / VG.SETTLE.per));
    if (points <= 0) return { ok: false, why: 'short', need: VG.SETTLE.per };
    VG.invRemove(p, VG.SETTLE.item, points * VG.SETTLE.per);
    p.rep[faction] = (p.rep[faction] || 0) + points;
    return { ok: true, points: points, left: VG.debtWith(p, faction) };
  };

  /* Is the player standing at this faction's post? */
  VG.atPost = function (world, faction, p) {
    const place = VG.postPlace(world, faction, p);
    return !!(place && place.here);
  };

