import { t } from '../i18n';
import type { GearId, ModuleId } from '../sim/loadout';
import { WEAPONS, type WeaponId, type WeaponSpec } from '../sim/weapons';

/** What the numbers do not say; every weapon needs a line. */
export const NOTES: Record<WeaponId, string> = {
  laserS: 'Hits at once and weighs only a ton, but does not reach far',
  laserM: 'Hits at once, so there is no need to aim ahead',
  pulse: 'Three quick pulses; keep the reticle on one part until all have hit',
  laserL: 'Hits at once even far away, but runs hot',
  gun: 'Steady fire with hardly any heat; hold the trigger',
  gunH: 'Strong steady fire with little heat; hold the trigger and stay on the target',
  cannonL: 'Two shells that reach far; aim ahead of a moving target',
  cannonH: 'One heavy shell; aim well ahead of a moving target',
  buster: 'Nine times the damage to buildings, three times to gates; closed bunkers do not stop it',
  torpedo: 'Made for water, where it follows the selected target; on land it reaches only 110 m',
  cryo: 'Slows an enemy and its weapons down; turns water into ice that carries you',
  vortex: 'Draws all enemies around the hit together for three seconds, light ones the most',
  pulsar: 'Goes through walls, hits everybody in a narrow cone and shakes them',
  disc: 'Flies back from walls up to four times, so it reaches around corners',
  thermite: 'Sticks to whatever it hits and burns on for seven seconds',
  rifle: 'Hard to hear from afar and hides where you are',
  arc: 'Overheats its target; enough hits shut it down',
  scatter: 'Nine pellets at once, deadly up close',
  sniper: 'One very strong shot across the whole map; use the sniper mode',
  mortar: 'Fires over hills at the selected target, damages everything nearby',
  guided10: 'Needs a lock on the target', guided20: 'Needs a lock on the target',
  rockets6: 'Unguided, best at short range', gauss: 'Almost no heat',
  flame: 'Heats its target up; hold the trigger, pull it lightly to save heat',
  beam: 'Hold it on one spot: it grows hotter and cuts faster and faster',
  laserR: 'Runs up to a storm of light, but overheats you within seconds: fire in bursts',
  prism: 'Seven coloured rays side by side, all hit a big target up close',
  saber: 'Leaps at an enemy in front. Pull the trigger lightly for a quick cut, deep for a heavy one',
  plasma: 'The deeper the trigger, the stronger the shot, its heat and its reload',
  lance: 'Goes through everybody in line. The deeper the trigger, the stronger the shot',
  saw: 'Hold it into the enemy. The deeper the trigger, the faster it runs',
  hammer: 'Slow, but a full blow knocks the enemy off balance for two seconds',
  swarm: 'Twelve small missiles share out all marked enemies in front of you',
};

/** Sustained damage and heat per second, and the damage of one pull of the trigger */
export function numbers(id: WeaponId): { dps: number; hps: number; punch: number; reload: number; range: number } {
  const w: WeaponSpec = WEAPONS[id];
  const cycle = w.cooldown + (w.salvo - 1) * w.interval;
  return { dps: (w.damage * w.salvo) / cycle, hps: w.heat / cycle, punch: w.damage * w.salvo, reload: w.cooldown, range: w.range };
}

/** The numbers of a weapon beside those of the one that it would replace. The scale is uneven, so that small weapons can be told apart too. */
export function figures(id: WeaponId | null, now: WeaponId | null): string {
  const [next, was] = [id && numbers(id), now && numbers(now)];
  const cell = (label: string, key: 'dps' | 'punch' | 'hps' | 'reload' | 'range', most: number, text: (v: number) => string, less = false) => {
    const share = (v: number) => Math.min(1, v / most) ** 0.6 * 100;
    const [a, b] = [was ? was[key] : 0, next ? next[key] : 0];
    const kind = !was || !next || Math.abs(a - b) < 1e-6 ? '' : (b > a) !== less ? 'good' : 'worse';
    return `<div class="bar ${kind}"><span>${t(label)}</span><b>${next ? text(b) : '–'}</b><i><u style="width:${share(b)}%"></u>${was && id !== now ? `<s style="left:${share(a)}%"></s>` : ''}</i></div>`;
  };
  return `<div class="bars">${cell('Damage', 'dps', 22, (v) => `${v.toFixed(1)}/s`)}${cell('Shot', 'punch', 42, (v) => (v < 10 ? v.toFixed(1) : `${Math.round(v)}`))}${cell('Heat', 'hps', 10, (v) => `${v.toFixed(1)}/s`, true)}${cell('Reload', 'reload', 11, (v) => `${v} s`, true)}${cell('Range', 'range', 1400, (v) => `${v} m`)}</div>`;
}

/** Line drawings of what has no model of its own, in a square of 24 */
export const ICONS: Record<ModuleId | GearId, string> = {
  radar: '<path d="M12 21V12M12 12l5-5M7 21h10"/><path d="M4 12a8 8 0 0 1 16 0M8 12a4 4 0 0 1 4-4"/>',
  computer: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  jammer: '<path d="M3 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0"/><path d="M4 4l16 16"/>',
  interceptor: '<path d="M5 19l6-6M8 20l-4-4M13 11l3-8 5 5-8 3zM3 7l3 3M7 3l2 4"/>',
  coolant: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/><path d="M9 14a3 3 0 0 0 3 3"/>',
  flares: '<path d="M12 21v-8M12 13l-6-5M12 13l6-5M12 13V5"/><circle cx="5" cy="6" r="1.6"/><circle cx="12" cy="3.4" r="1.6"/><circle cx="19" cy="6" r="1.6"/>',
  strike: '<path d="M12 2v7M9 6l3 3 3-3"/><path d="M9 11h6l-1 6h-4zM4 21l3-2 2 2 3-3 3 3 2-2 3 2"/>',
  mines: '<path d="M5 17a7 5 0 0 1 14 0zM3 20h18M12 12V8M7 13L5 9M17 13l2-4"/>',
  shield: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  cloak: '<path d="M8 4h8l2 6-2 10H8L6 10z" stroke-dasharray="2.4 2.4"/><path d="M10 9h4"/>',
  repair: '<path d="M14 6a4 4 0 0 1 5-3l-3 3 2 2 3-3a4 4 0 0 1-5 5l-8 9-3-3 9-8z"/>',
  emp: '<path d="M13 2L6 13h5l-1 9 8-12h-5z"/>',
  smoke: '<path d="M6 18a4 4 0 0 1 0-8 5 5 0 0 1 9-3 4.5 4.5 0 0 1 4 8M8 21h9M10 15h8"/>',
  decoy: '<rect x="8" y="10" width="8" height="10"/><path d="M12 10V6M8 4a6 6 0 0 1 8 0M5 2a10 10 0 0 1 14 0"/>',
};
export const icon = (id: ModuleId | GearId): string => `<svg class="icon" viewBox="0 0 24 24">${ICONS[id]}</svg>`;
