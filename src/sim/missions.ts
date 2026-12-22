import { Arena, type BuildingKind, type BuildingSpec } from './arena';
import type { Battle, MissionScript } from './battle';
import type { ChassisId } from './chassis';
import { defaultGroup, defaultLoadout, type Loadout } from './loadout';
import { Terrain, type BiomeId, type Flat, type Road } from './terrain';
import { createRandom, distance2d, type Vec2 } from './vec';
import type { WeaponId } from './weapons';

export type MissionId = 'canyon' | 'icefield' | 'harbor' | 'arena';

export interface MissionDef {
  id: MissionId;
  name: string;
  place: string;
  type: string;
  biome: BiomeId;
  /** Rough difficulty, 1 to 4. */
  threat: number;
  pay: number;
  brief: string;
  goals: string[];
  start: Vec2;
  heading: number;
  wingman: ChassisId | null;
  seed: number;
  flats: Flat[];
  roads: Road[];
  buildings: BuildingSpec[];
  script(): MissionScript;
}

function variant(chassis: ChassisId, weapons: Record<string, WeaponId | null> = {}, armor = 1): Loadout {
  const l = defaultLoadout(chassis);
  Object.assign(l.weapons, weapons);
  for (const [slot, id] of Object.entries(l.weapons)) if (id) l.groups[slot] = defaultGroup(id);
  l.armor *= armor;
  return l;
}

const near = (b: Battle, p: Vec2, r: number) => distance2d(b.player.mech, p) < r;
const at = (kind: BuildingKind, x: number, z: number, o: Omit<BuildingSpec, 'kind' | 'x' | 'z'> = {}): BuildingSpec => ({ kind, x, z, ...o });

// ---- Desert: raid ---------------------------------------------------------------------------

const BASE = { x: 90, z: -400 };
const PICKUP = { x: -330, z: -120 };

function canyon(): MissionScript {
  let reinforced = false;
  return {
    start(b) {
      b.addObjective({ id: 'raid', text: 'Znič palivové nádrže a generátory', marker: BASE });
      b.addObjective({ id: 'comms', text: 'Znič komunikačnú vežu', marker: { x: 150, z: -455 }, bonus: true });
      b.addVehicle(1, 'turret', { x: 40, z: -318 });
      b.addVehicle(1, 'flak', { x: 170, z: -330 });
      b.addVehicle(1, 'scout', { x: -20, z: 40 }, { sight: 330 });
      b.addVehicle(1, 'truck', { x: 140, z: -400 });
      b.addVehicle(1, 'tank', { x: 60, z: -350 });
      b.addVehicle(1, 'tank', { x: 130, z: -360 });
      b.addMech(1, variant('rys'), { x: 20, z: -60 }, { skill: 0.3 });
      b.addMech(1, variant('sakal', { la1: 'laserM' }), { x: 100, z: -380 }, { skill: 0.35 });
      b.radio('Základňa je na severe. Zásoby paliva musia horieť.');
    },
    update(b) {
      const raid = b.arena.buildings.filter((x) => x.tag === 'raid');
      const left = raid.filter((x) => !x.dead).length;
      b.objective('raid').progress = `${raid.length - left}/${raid.length}`;
      if (b.arena.buildings.some((x) => x.tag === 'comms' && x.dead)) b.settle('comms', 'done');
      if (!reinforced && left <= 2) {
        reinforced = true;
        const jammed = b.objective('comms').state === 'done';
        b.radio(jammed ? 'Bez veže privolali len jedného. Blíži sa z východu.' : 'Pozor, z východu sa blíži posila!');
        b.addMech(1, variant('sakal', { lt1: null, ra1: 'cannonL' }), { x: 420, z: -300 }, { skill: 0.45, sight: 2000 });
        if (!jammed) b.addMech(1, variant('rys'), { x: 440, z: -260 }, { skill: 0.4, sight: 2000 });
      }
      if (left === 0 && b.objective('raid').state === 'active') {
        b.settle('raid', 'done');
        if (b.objective('comms').state === 'active') b.objective('comms').marker = null;
        b.addObjective({ id: 'leave', text: 'Presuň sa na miesto vyzdvihnutia', marker: PICKUP });
        b.radio('Výborne. Výsadková loď čaká na západe.');
      }
      if (b.objectives.some((o) => o.id === 'leave') && near(b, PICKUP, 40)) {
        b.settle('leave', 'done');
        b.finish('won');
      }
    },
  };
}

// ---- Arctic: defence ------------------------------------------------------------------------

const WAVES: { delay: number; text: string; spawn(b: Battle): void }[] = [
  {
    delay: 14, text: 'Tanky zo severu, dve jednotky.',
    spawn(b) {
      siege(b, b.addVehicle(1, 'tank', { x: -40, z: -420 }));
      siege(b, b.addVehicle(1, 'tank', { x: 40, z: -430 }));
      b.addMech(1, variant('rys'), { x: 0, z: -460 }, { skill: 0.35, sight: 2000 });
    },
  },
  {
    delay: 12, text: 'Druhá vlna prichádza zo severovýchodu.',
    spawn(b) {
      siege(b, b.addMech(1, variant('sakal'), { x: 330, z: -330 }, { skill: 0.4 }));
      b.addMech(1, variant('rys', { rt1: null, ct1: 'gun' }), { x: 360, z: -290 }, { skill: 0.4, sight: 2000 });
      b.addVehicle(1, 'scout', { x: 300, z: -350 }, { sight: 2000 });
      b.addVehicle(1, 'scout', { x: 320, z: -370 }, { sight: 2000 });
    },
  },
  {
    delay: 14, text: 'Posledná vlna! Vedie ju ťažký mech.',
    spawn(b) {
      siege(b, b.addMech(1, variant('kondor'), { x: -340, z: -300 }, { skill: 0.45 }));
      b.addMech(1, variant('sakal', { lt1: 'rockets6' }), { x: -300, z: -340 }, { skill: 0.4, sight: 2000 });
      siege(b, b.addVehicle(1, 'truck', { x: -260, z: -360 }));
    },
  },
];

/** Send a unit against the nearest building of the defended base. */
function siege(b: Battle, u: ReturnType<Battle['addMech']>): void {
  u.tag = 'siege';
  u.ai!.sight = 230;
  retarget(b, u);
}
function retarget(b: Battle, u: ReturnType<Battle['addMech']>): void {
  const goals = b.arena.buildings.filter((x) => x.tag === 'defend' && !x.dead);
  u.ai!.siege = goals.sort((p, q) => distance2d(p, u.mech) - distance2d(q, u.mech))[0] ?? null;
}

function icefield(): MissionScript {
  let wave = 0;
  let timer = WAVES[0]!.delay;
  return {
    start(b) {
      b.addObjective({ id: 'defend', text: 'Ubráň reaktor', marker: { x: 0, z: 0 } });
      b.addObjective({ id: 'intact', text: 'Zachráň všetky generátory', bonus: true });
      b.addObjective({ id: 'waves', text: 'Odraz útočné vlny' });
      b.addVehicle(0, 'turret', { x: -60, z: -75 });
      b.addVehicle(0, 'flak', { x: 65, z: -70 });
      b.radio('Seizmické senzory hlásia pohyb. Zaujmi obranu.');
    },
    update(b, dt) {
      const defended = b.arena.buildings.filter((x) => x.tag === 'defend');
      const reactor = defended.find((x) => x.kind === 'reactor')!;
      b.objective('defend').progress = `${Math.ceil((reactor.hp / reactor.maxHp) * 100)} %`;
      if (defended.some((x) => x.kind === 'generator' && x.dead)) b.settle('intact', 'failed');
      if (reactor.dead) {
        b.settle('defend', 'failed');
        b.radio('Reaktor je preč. Misia zlyhala.');
        b.finish('lost');
        return;
      }
      for (const u of b.hostiles('siege')) if (!u.ai!.siege || u.ai!.siege.dead) retarget(b, u);
      b.objective('waves').progress = `${wave}/${WAVES.length}`;
      if (b.hostiles().length > 0) return;
      if (wave === WAVES.length) {
        for (const id of ['defend', 'waves', 'intact']) b.settle(id, 'done');
        b.finish('won');
        return;
      }
      timer -= dt;
      if (timer > 0) return;
      const w = WAVES[wave++]!;
      b.radio(w.text);
      w.spawn(b);
      timer = WAVES[wave]?.delay ?? 0;
    },
  };
}

// ---- City at night: assassination -----------------------------------------------------------

const PLAZA = { x: 0, z: -330 };
const DOCKS = { x: 330, z: 60 };

function harbor(): MissionScript {
  let warned = false;
  return {
    start(b) {
      b.addObjective({ id: 'kill', text: 'Znič veliteľa posádky', marker: PLAZA });
      b.addObjective({ id: 'escort', text: 'Znič celú posádku', bonus: true });
      const boss = b.addMech(1, variant('kolos', { la2: null, ra2: null }, 0.85), PLAZA, { skill: 0.5, tag: 'boss', name: 'Veliteľ Kolos', sight: 300 });
      boss.ai!.post = PLAZA;
      b.addMech(1, variant('sakal'), { x: 60, z: -290 }, { skill: 0.4, sight: 300 });
      b.addMech(1, variant('rys'), { x: -130, z: 30 }, { skill: 0.35, sight: 300 });
      b.addVehicle(1, 'tank', { x: 0, z: -60 }, { sight: 300 });
      b.addVehicle(1, 'tank', { x: 130, z: -130 }, { sight: 300 });
      b.addVehicle(1, 'flak', { x: -33, z: -262 });
      b.addVehicle(1, 'scout', { x: -66, z: 130 }, { sight: 300 });
      b.radio('Veliteľ je na námestí na severe mesta. Budovy ti dajú krytie.');
    },
    update(b) {
      const boss = b.hostiles('boss')[0];
      if (boss) {
        // The marker follows the commander once he has been found.
        if (!warned && distance2d(boss.mech, b.player.mech) < 260) {
          warned = true;
          b.radio('To je on. Obíď ho, otáča sa pomaly.');
        }
        if (warned) b.objective('kill').marker = { x: boss.mech.x, z: boss.mech.z };
      } else if (b.objective('kill').state === 'active') {
        b.settle('kill', 'done');
        b.addObjective({ id: 'leave', text: 'Ustúp do prístavu', marker: DOCKS });
        b.radio('Cieľ zničený! Ustúp do prístavu.');
      }
      if (b.hostiles().length === 0) b.settle('escort', 'done');
      if (b.objectives.some((o) => o.id === 'leave') && near(b, DOCKS, 40)) {
        b.settle('leave', 'done');
        b.settle('escort', b.hostiles().length === 0 ? 'done' : 'failed');
        b.finish('won');
      }
    },
  };
}

function cityBlocks(): BuildingSpec[] {
  const random = createRandom(4711);
  const list: BuildingSpec[] = [];
  const kinds: BuildingKind[] = ['towerA', 'towerB', 'blockA', 'blockB', 'blockA', 'blockB', 'factory'];
  for (let j = -6; j <= 5; j++) {
    for (let i = -5; i <= 5; i++) {
      const x = i * 66;
      const z = j * 66 - 33;
      if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < 60 || Math.hypot(x - DOCKS.x, z - DOCKS.z) < 60 || Math.hypot(x, z - 330) < 50) continue;
      if (random() < 0.13) {
        list.push(at('crates', x - 8, z, { turned: random() < 0.5 }), at('crates', x + 10, z + 8, { turned: random() < 0.5 }));
        continue;
      }
      // Tall buildings stand in the middle of the city.
      const tall = Math.hypot(x, z + 60) < 190;
      const kind = kinds[Math.floor(random() * (tall ? 4 : 5)) + (tall ? 0 : 2)]!;
      list.push(at(kind, x + (random() - 0.5) * 5, z + (random() - 0.5) * 5, { turned: random() < 0.5 }));
    }
  }
  return list;
}

// ---- Moon: endless arena --------------------------------------------------------------------

function moonArena(): MissionScript {
  let wave = 0;
  let timer = 5;
  return {
    start(b) {
      b.addObjective({ id: 'survive', text: 'Prežiť čo najviac vĺn', marker: null });
      b.radio('Vitaj v aréne. Nízka gravitácia, žiadne pravidlá.');
    },
    update(b, dt) {
      b.objective('survive').progress = `vlna ${wave}`;
      if (b.hostiles().length > 0) return;
      timer -= dt;
      if (timer > 0) return;
      wave++;
      timer = 8;
      const p = b.player;
      if (wave > 1) {
        for (const s of Object.values(p.sections)) if (s.core > 0) s.armor = Math.min(s.maxArmor, s.armor + s.maxArmor * 0.35);
        p.coolant = Math.min(p.modules.includes('coolant') ? 2 : 1, p.coolant + 0.5);
      }
      b.radio(wave > 1 ? `Vlna ${wave}. Pancier čiastočne opravený.` : 'Prvý súper vstupuje do arény.');
      const order: ChassisId[] = ['rys', 'sakal', 'kondor', 'kolos'];
      let budget = 30 + wave * 32;
      for (let i = 0; budget >= 30 && i < 5; i++) {
        const size = Math.min(3, Math.floor(wave / 2), budget >= 95 ? 3 : budget >= 70 ? 2 : budget >= 50 ? 1 : 0);
        const chassis = order[Math.max(0, size - (i % 2))]!;
        budget -= [30, 50, 70, 95][order.indexOf(chassis)]!;
        const angle = b.random() * 6.28;
        const spot = { x: p.mech.x + Math.cos(angle) * 300, z: p.mech.z + Math.sin(angle) * 300 };
        const limit = (v: number) => Math.max(-680, Math.min(680, v));
        b.addMech(1, variant(chassis), { x: limit(spot.x), z: limit(spot.z) }, { skill: Math.min(0.8, 0.3 + wave * 0.05), sight: 3000 });
      }
    },
  };
}

export const MISSIONS: Record<MissionId, MissionDef> = {
  canyon: {
    id: 'canyon', name: 'Suché hrdlo', place: 'Púštny kaňon, poludnie', type: 'Prepad', biome: 'desert', threat: 2, pay: 2_600_000,
    brief: 'Nepriateľ si v kaňone vybudoval zásobovaciu základňu. Prebi sa cez stráže, znič palivo a generátory a dostaň sa na miesto vyzdvihnutia. Horúčava spomaľuje chladenie.',
    goals: ['Zničiť 5 zásobovacích objektov', 'Dostať sa na miesto vyzdvihnutia', 'Bonus: zničiť komunikačnú vežu'],
    start: { x: -60, z: 330 }, heading: 0, wingman: 'sakal', seed: 21,
    flats: [{ ...BASE, radius: 105 }, { x: -60, z: 330, radius: 45 }, { ...PICKUP, radius: 40 }, { x: 420, z: -300, radius: 35 }],
    roads: [[1, 0], [0, 2], [3, 0], [1, 2]],
    buildings: [
      at('fuel', 40, -420, { team: 1, tag: 'raid' }), at('fuel', 62, -440, { team: 1, tag: 'raid' }), at('fuel', 40, -462, { team: 1, tag: 'raid' }),
      at('generator', 110, -430, { team: 1, tag: 'raid' }), at('generator', 110, -462, { team: 1, tag: 'raid' }),
      at('comms', 150, -455, { team: 1, tag: 'comms' }), at('hangar', 165, -395, { team: 1, turned: true }),
      at('barracks', 20, -375, { team: 1 }), at('barracks', 20, -392, { team: 1 }), at('crates', 85, -375, { team: 1 }), at('crates', 92, -384, { team: 1, turned: true }),
    ],
    script: canyon,
  },
  icefield: {
    id: 'icefield', name: 'Biela línia', place: 'Polárna stanica, úsvit', type: 'Obrana', biome: 'arctic', threat: 3, pay: 3_200_000,
    brief: 'Polárna stanica napája celý región. Udrž reaktor, kým neodrazíš tri útočné vlny. Mráz chladí reaktor tvojho mecha, takže môžeš páliť viac.',
    goals: ['Ubrániť reaktor', 'Odraziť tri vlny', 'Bonus: zachrániť všetky generátory'],
    start: { x: 0, z: 70 }, heading: 0, wingman: 'sakal', seed: 34,
    flats: [{ x: 0, z: 0, radius: 130 }, { x: -340, z: -300, radius: 40 }, { x: 330, z: -330, radius: 40 }, { x: 0, z: -430, radius: 40 }],
    roads: [[1, 0], [2, 0], [3, 0]],
    buildings: [
      at('reactor', 0, 0, { team: 0, tag: 'defend' }), at('generator', -55, -25, { team: 0, tag: 'defend' }),
      at('generator', 55, -25, { team: 0, tag: 'defend' }), at('generator', 0, -58, { team: 0, tag: 'defend' }),
      at('hangar', 75, 50, { team: 0 }), at('barracks', -70, 45, { team: 0, turned: true }), at('barracks', -88, 45, { team: 0, turned: true }),
      at('comms', -45, 80, { team: 0 }), at('fuel', 45, 88, { team: 0 }), at('crates', -30, 40, { team: 0 }),
    ],
    script: icefield,
  },
  harbor: {
    id: 'harbor', name: 'Nočná zmena', place: 'Priemyselné mesto, noc', type: 'Likvidácia', biome: 'city', threat: 4, pay: 4_400_000,
    brief: 'Mesto obsadila posádka pod velením pilota ťažkého Kolosa. Prejdi ulicami, nájdi ho na námestí a znič. Skokovými motormi sa dostaneš aj na strechy.',
    goals: ['Zničiť veliteľa', 'Ustúpiť do prístavu', 'Bonus: zničiť celú posádku'],
    start: { x: 0, z: 330 }, heading: 0, wingman: 'kondor', seed: 5,
    flats: [], roads: [], buildings: cityBlocks(), script: harbor,
  },
  arena: {
    id: 'arena', name: 'Kráter', place: 'Mesačná aréna', type: 'Prežitie', biome: 'moon', threat: 1, pay: 450_000,
    brief: 'Nekonečné vlny súperov v nízkej gravitácii, kde skokové motory nesú oveľa ďalej. Odmena rastie s každým zničeným mechom. Bez wingmana.',
    goals: ['Prežiť čo najviac vĺn'],
    start: { x: 0, z: 0 }, heading: 0, wingman: null, seed: 12,
    flats: [{ x: 0, z: 0, radius: 70 }], roads: [], buildings: [], script: moonArena,
  },
};
export const MISSION_IDS = Object.keys(MISSIONS) as MissionId[];

export const createArena = (m: MissionDef) => new Arena(new Terrain(m.biome, m.seed, m.flats, m.roads), m.buildings);

export function wingmanLoadout(m: MissionDef): Loadout | null {
  return m.wingman ? { ...variant(m.wingman), paint: 1 } : null;
}
