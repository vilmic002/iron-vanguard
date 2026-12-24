import type { MissionScript } from './battle';
import type { MissionDef } from './missions';
import { around, at, count, left, near, nearest, post, staged, variant } from './stages';
import type { Vec2 } from './vec';

/** A trial of another look: the plain in autumn fog, walkers that run on coal, and a picture that is painted. */

const START = { x: 40, z: 590 };
const MILLS = { x: -70, z: 300 };
const VILLAGE = { x: 60, z: 40 };
const FORD = { x: -190, z: -210 };
const CAMP = { x: 90, z: -470 };

/** A light walker: one gun, and a rack of rockets on its back */
const cart = (armor = 0.7) => variant('sakal', { ra1: 'gunH', ra2: null, la1: null, la2: null, lt1: 'rockets6' }, armor);
/** The heavy one, all guns */
const engine = (armor = 0.75) => variant('kolos', { ra1: 'cannonL', ra2: null, la1: null, la2: null, rt1: 'cannonL', lt1: 'mortar', rt2: null, ct1: null }, armor);

function threshing(): MissionScript {
  let heard = false;
  return staged([
    {
      text: 'Follow the road to the windmills', say: 'Nobody has answered from the village since the harvest came in. Take the road and look. Keep your eyes open, you will see their smoke before you see them.', how: 'Walk along the road',
      marker: MILLS, done: (b) => near(b, MILLS, 75) || left(b, 'mills') === 0,
      begin(b) {
        post(b.addVehicle(1, 'scout', { x: -30, z: 268 }, { tag: 'mills', sight: 170 }));
        for (const [x, z] of [[-86, 262], [-46, 246]] as const) b.addSquad(1, { x, z }, { tag: 'mills' });
      },
    },
    {
      text: 'Drive them out of the village', say: 'Two walkers between the houses. Boilers on legs, slow to turn, thin at the back.', how: 'Get behind the boilers', marker: around('village', VILLAGE), progress: count('village'),
      begin(b) {
        b.addMech(1, cart(), { x: 30, z: 20 }, { skill: 0.35, tag: 'village', name: 'Kettle', sight: 190 });
        b.addMech(1, cart(), { x: 112, z: 62 }, { skill: 0.35, tag: 'village', name: 'Kettle', sight: 190 });
        for (const [x, z] of [[20, 80], [90, 10], [50, -20]] as const) b.addSquad(1, { x, z }, { tag: 'village' });
      },
      done: (b) => left(b, 'village') === 0,
    },
    {
      text: 'Hold the ford', say: 'Smoke over the brook in the northwest. They are coming back for the village.', how: 'Meet them before they reach the houses', marker: nearest('ford', FORD), progress: count('ford'), delay: 7,
      begin(b) {
        for (const [i, x] of [-240, -170].entries()) b.addMech(1, cart(0.65), { x, z: -330 - (i % 2) * 24 }, { skill: 0.3, tag: 'ford', name: 'Kettle', sight: 2000 });
        b.addSquad(1, { x: -200, z: -300 }, { tag: 'ford', route: [{ x: -40, z: -30 }] });
      },
      done: (b) => left(b, 'ford') === 0,
    },
    {
      text: 'Destroy the Old Engine', say: 'That was the last of the small ones. Their Old Engine stands at the chapel, under steam.', how: 'It turns slowly: keep moving around it', marker: nearest('boss', CAMP), delay: 6,
      update(b) {
        const boss = b.hostiles('boss')[0];
        if (heard || !boss || !near(b, boss.mech, 210)) return;
        heard = true;
        b.radio('There it is, under the smoke. It turns like a barge. Get around it.');
      },
      begin(b) {
        post(b.addMech(1, engine(), CAMP, { skill: 0.4, tag: 'boss', name: 'Old Engine', sight: 230 }));
        for (const [x, z] of [[60, -440], [126, -446]] as const) b.addSquad(1, { x, z });
      },
      done: (b) => b.hostiles('boss').length === 0,
    },
  ], { mend: 0.3 });
}

/** Houses around the middle of a place: kind, where, and which way they look */
const houses = (p: Vec2, list: readonly (readonly ['cottage' | 'barn' | 'rick' | 'mill' | 'chapel', number, number, number?, number?])[]) => list.map(([kind, x, z, yaw = 0, wide = 1]) => at(kind, p.x + x, p.z + z, { yaw, wide, tall: 0.6 + wide * 0.4 }));

export const THRESHING: MissionDef = {
  id: 'threshing', name: 'Threshing Day', place: 'River plain, autumn fog', type: 'Trial', biome: 'plain', threat: 2, ease: 0.75, pay: 2_000_000,
  brief: 'A trial of another look and another time. On the plain of Sedge they still walk on coal: boilers on legs, with a crew inside and a stack above. They came out of the fog on the day of the threshing. One of your squad can come along. Watch for smoke above the fog.',
  goals: ['Follow the road to the windmills', 'Drive them out of the village', 'Hold the ford', 'Destroy the Old Engine'],
  start: START, heading: 0, wingman: null, squad: 1, seed: 21, size: 1440, route: [MILLS, VILLAGE, FORD, CAMP],
  flats: [{ ...START, radius: 40 }, { ...MILLS, radius: 46 }, { ...VILLAGE, radius: 78 }, { ...FORD, radius: 36 }, { ...CAMP, radius: 60 }],
  roads: [[0, 1], [1, 2], [2, 3], [2, 4], [3, 4]],
  buildings: [
    ...houses(MILLS, [['mill', -34, 8, 2.6], ['mill', 40, -34, 2.9, 1.1], ['mill', -78, -46, 2.4, 0.9], ['cottage', 34, 26, 0.5], ['rick', 6, 44], ['rick', 18, 52, 0, 0.85], ['rick', -60, 40, 0, 1.15]]),
    ...houses(VILLAGE, [['cottage', -52, 34, 0.3], ['cottage', -58, -4, 1.5, 1.1], ['cottage', -44, -44, 2.4], ['cottage', 48, 48, -0.4, 0.95], ['cottage', 66, 4, -1.5], ['cottage', 34, -58, 0.2, 1.05], ['barn', 76, -46, -0.9], ['barn', -84, 48, 0.8, 0.9], ['barn', 10, 74, 0.1, 1.1],
      ['rick', 94, 34], ['rick', 104, 26, 0, 0.8], ['rick', -92, -30, 0, 1.2], ['rick', -100, -18, 0, 0.9]]),
    ...houses(CAMP, [['chapel', 0, -46, Math.PI], ['cottage', -58, -10, 1.2], ['barn', 62, 6, -1.2], ['rick', -50, 34], ['rick', 50, 44, 0, 1.1]]),
    // Ricks out in the fields, in rows as they were left
    ...[[-260, 420], [230, 380], [-330, 60], [300, 120], [250, -220], [-60, -330]].flatMap(([x, z], i) => [0, 1, 2, 3].map((k) => at('rick', x! + k * 21 + (i % 2) * 6, z! + (k % 2) * 7 + k * 3, { wide: 0.8 + ((k + i) % 3) * 0.14 }))),
  ],
  script: threshing,
};
