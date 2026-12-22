import type { BuildingSpec } from './arena';
import { fbm, noise, smoothstep } from './terrain';
import type { Vec2 } from './vec';
import { beside, roomAt, type Room, type Works } from './works';

/** Land of the mission Cold Vault, from south to north: a plateau, a chasm, a yard, and a laboratory inside a mountain. */

/** Height of the plateau on both sides, and of the bottom of the chasm */
export const RIM = 20;
const BOTTOM = -48;
const DEEP = -40;
export const DOOR = { x: 0, z: 60 } as const;
export const HALL = { x: 0, z: -273 } as const;
export const CROSSING = { x: 0, z: -468 } as const;
export const DATA = { x: -132, z: -654 } as const;
export const CORE = { x: 132, z: -672 } as const;
export const YARD = { west: -210, east: 210, north: 84, south: 278 } as const;
export const BRIDGE = { x: 0, z: 400 } as const;
/** Ways down into the chasm: from the plateau to the bottom */
const WAYS: readonly (readonly [Vec2, Vec2])[] = [[{ x: -215, z: 550 }, { x: -110, z: 405 }], [{ x: 225, z: 250 }, { x: 110, z: 395 }]];

const ROOMS: Room[] = [
  // Tunnel down from the door
  { west: -18, east: 18, north: -150, south: 60, floor: RIM, roof: RIM + 27, fall: RIM - DEEP },
  // The great hall
  { west: -102, east: 102, north: -396, south: -150, floor: DEEP, roof: 6 },
  // Way on to the crossing, and a side door in the east that leads there too
  { west: -18, east: 18, north: -450, south: -396, floor: DEEP, roof: -14 },
  { west: 102, east: 114, north: -330, south: -294, floor: DEEP, roof: -14 },
  { west: 114, east: 150, north: -450, south: -294, floor: DEEP, roof: -14 },
  { west: -150, east: 150, north: -486, south: -450, floor: DEEP, roof: -14 },
  // Behind a cracked wall: a way around in the west
  { west: -114, east: -102, north: -366, south: -330, floor: DEEP, roof: -14 },
  { west: -150, east: -114, north: -450, south: -330, floor: DEEP, roof: -14 },
  // West wing with the data
  { west: -150, east: -114, north: -600, south: -486, floor: DEEP, roof: -14 },
  { west: -186, east: -78, north: -702, south: -600, floor: DEEP, roof: -8 },
  // Between the laboratories, behind another cracked wall
  { west: -78, east: 66, north: -684, south: -648, floor: DEEP, roof: -14 },
  // East wing with the core
  { west: 114, east: 150, north: -600, south: -486, floor: DEEP, roof: -14 },
  { west: 66, east: 198, north: -738, south: -600, floor: DEEP, roof: 8 },
];

/** Middle of the chasm; straight where the bridge crosses it */
const middle = (x: number) => BRIDGE.z + (Math.sin(x / 150) * 30 + Math.sin(x / 57) * 9) * smoothstep(40, 170, Math.abs(x));

export const VAULT: Works = {
  rooms: ROOMS,
  mouth: RIM,
  closed: (x, z) => z < 56 && !roomAt(ROOMS, x, z),
  shape(x, z, h) {
    // Level ground around the bridge and before the door
    const level = (1 - smoothstep(230, 330, Math.abs(x))) * (1 - smoothstep(560, 640, z));
    h += (RIM - h) * level;
    const wild = smoothstep(40, 150, Math.abs(x));
    const off = Math.abs(z - middle(x));
    const half = 105 + (noise(x / 40, z / 90, 11) - 0.5) * 16 * wild;
    // Two storeys, with a ledge between them that jump jets reach
    const upper = 1 - smoothstep(half - 1, half + 6, off);
    const lower = 1 - smoothstep(half - 27, half - 19, off);
    const bottom = BOTTOM + fbm(x / 60, z / 60, 23, 3) * 9 - 4;
    h += (RIM - 31 - h) * upper;
    h += (bottom - h) * lower;
    for (const [top, foot] of WAYS) {
      const { distance, along } = beside({ x, z }, top, foot);
      const way = RIM + (BOTTOM - RIM) * along;
      h += (way - h) * (1 - smoothstep(13, 24, distance));
    }
    // The mountain rises straight behind the door.
    const face = 60 - noise(x / 34, 3, 7) * 26 * smoothstep(30, 70, Math.abs(x));
    const rise = 1 - smoothstep(face, face + 6, z);
    return h + rise * (88 + fbm(x / 90, z / 90, 41, 3) * 60);
  },
};

const at = (kind: BuildingSpec['kind'], x: number, z: number, o: Partial<BuildingSpec> = {}): BuildingSpec => ({ kind, x, z, ...o });

export const VAULT_BUILDINGS: BuildingSpec[] = [
  // The bridge falls with its piers, one stretch with each of them.
  ...Array.from({ length: 8 }, (_, i) => at('deck', BRIDGE.x, 295 + i * 30, { top: RIM, hp: 340 })),
  ...[355, 445].map((z) => at('pier', BRIDGE.x, z, { tall: 3.62, wide: 1.2, hp: 230 })),
  // Cover on the plateau
  at('ruin', -78, 545, { wide: 0.6, tall: 0.45, turned: true }), at('crates', 34, 532), at('crates', 52, 540, { turned: true }), at('crates', -34, 536, { turned: true }), at('bunker', 105, 548, { wide: 0.7, tall: 1.1 }), at('comms', 140, 575, { tall: 0.8 }), at('shed', -128, 590),
  // At the bottom
  at('ruin', 40, 378, { wide: 0.5, tall: 0.5 }), at('crates', -40, 415, { turned: true }), at('shed', 62, 420),
  // The yard before the door
  at('bunker', -62, 236, { team: 1, wide: 0.6, tall: 0.9 }), at('crates', 38, 252, { team: 1 }), at('crates', 58, 226, { team: 1, turned: true }), at('crates', -26, 206, { team: 1 }), at('hangar', -128, 128, { team: 1 }), at('barracks', 108, 112, { team: 1 }), at('barracks', 138, 112, { team: 1 }),
  at('fuel', 84, 160, { team: 1 }), at('fuel', 100, 168, { team: 1 }), at('generator', -82, 100, { team: 1 }), at('comms', 56, 92, { team: 1 }), at('stack', -172, 170, { team: 1, tall: 0.8 }),
  at('gate', DOOR.x, DOOR.z - 4, { team: 1, tag: 'gate' }), at('console', 27, 74, { team: 1, tag: 'panel:gate' }),
  at('console', -106, 146, { team: 1, tag: 'panel:service', turned: true }),
  at('console', -66, -386, { team: 1, tag: 'panel:service' }),
  // Doors with their panels, and walls that a few shots bring down
  at('door', 0, -400, { team: 1, tag: 'shutter', open: true }), at('console', 13, -414, { team: 1, tag: 'panel:shutter' }),
  at('door', 108, -312, { team: 1, tag: 'side', turned: true }), at('console', 97, -286, { team: 1, tag: 'panel:side', turned: true }),
  at('door', 132, -596, { team: 1, tag: 'lock' }), at('console', -108, -692, { team: 1, tag: 'panel:lock' }),
  at('crack', -108, -348, { team: 1, tag: 'crack', turned: true }), at('crack', 60, -666, { team: 1, tag: 'crack', turned: true }),
  // The hall: six pillars and what was being built there
  ...[-54, 54].flatMap((x) => [-210, -273, -336].map((z) => at('pillar', x, z))),
  at('gantry', 0, -302, { team: 1, tall: 0.86 }), at('crates', -20, -205, { team: 1 }), at('crates', 24, -222, { team: 1, turned: true }), at('crates', 82, -190, { team: 1 }), at('crates', -84, -240, { team: 1, turned: true }), at('crates', -30, -352, { team: 1 }),
  at('generator', -84, -382, { team: 1, tag: 'power' }), at('generator', 80, -382, { team: 1, tag: 'power' }), at('fuel', 84, -240, { team: 1 }), at('fuel', -86, -300, { team: 1 }), at('shed', -88, -180, { team: 1 }),
  // The wings
  ...[-168, -96].flatMap((x) => [-622, -648, -674].map((z) => at('vat', x, z, { team: 1 }))), at('generator', DATA.x, -690, { team: 1 }),
  ...[84, 180].flatMap((x) => [-622, -712].map((z) => at('vat', x, z, { team: 1 }))),
  at('console', 176, -668, { team: 1, tag: 'panel:service', turned: true }),
  at('reactor', CORE.x, CORE.z, { team: 1, tag: 'core', hp: 330 }),
];
