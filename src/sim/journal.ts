import type { Battle, Objective } from './battle';
import type { Vec2 } from './vec';

/** Something that was said by radio, or `note`: something that happened to the player */
export interface Entry {
  at: number;
  text: string;
  from: 'command' | 'wing' | 'note';
}

/** One goal of the mission with everything that belongs to it, to read again later. */
export interface Chapter {
  state: Objective['state'] | 'ahead';
  title: string;
  bonus: boolean;
  /** What to do, in a few words */
  how: string;
  /** What was said while this was the goal; a goal without an order of its own has none */
  said: Entry[];
  marker: Vec2 | null;
  progress: string;
  /** When it began and ended, in seconds of the battle */
  from: number;
  to: number | null;
}

/** All goals: the stages of the mission in their order, then the others. Of what is still ahead nothing but the number is given away. */
export function chapters(b: Battle): Chapter[] {
  const chapter = (o: Objective): Chapter => ({
    state: o.state, title: o.text, bonus: !!o.bonus, how: o.how ?? '', marker: o.marker ?? null, progress: o.state === 'active' ? (o.progress ?? '') : '',
    from: o.from, to: o.to,
    said: o.step ? b.journal.filter((e) => e.from !== 'wing' && e.at >= o.from && e.at <= (o.to ?? Infinity)) : [],
  });
  const main = b.objectives.filter((o) => o.step).sort((p, q) => p.step! - q.step!);
  const [last] = main.slice(-1);
  const ahead: Chapter[] = Array.from({ length: last ? last.steps! - last.step! : 0 }, () => ({ state: 'ahead', title: '', bonus: false, how: '', marker: null, progress: '', from: 0, to: null, said: [] }));
  const others = b.objectives.filter((o) => !o.step);
  return [...main.map(chapter), ...ahead, ...others.filter((o) => !o.bonus).map(chapter), ...others.filter((o) => o.bonus).map(chapter)];
}

/** The goal of the moment, to begin with */
export const current = (list: readonly Chapter[]): number => Math.max(0, list.findIndex((c) => c.state === 'active'));
export const stamp = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
/** Seconds that a message stays on the screen: long enough to read it while driving */
export const lasts = (text: string): number => Math.min(16, Math.max(6.5, 3 + text.length / 14));
