/** What the player has decided in the campaign. Only this goes on to the next mission, never damage, and no decision ever locks one. */
export interface Choices {
  /** Dead Air: the transmitters lie in their crater, or run on and let us listen */
  masts?: 'down' | 'listening';
  /** Long Haul: the harvester is scrap, or its fuel is ours */
  harvester?: 'scrap' | 'fuel';
  /** Three Candles: who was kept on the ground */
  candle?: 'korrova' | 'people';
}

const KNOWN: { [K in keyof Required<Choices>]: readonly Choices[K][] } = { masts: ['down', 'listening'], harvester: ['scrap', 'fuel'], candle: ['korrova', 'people'] };

/** Only what this version knows is taken from a saved game. */
export function parseChoices(raw: unknown): Choices {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(KNOWN).filter(([k, list]) => (list as readonly unknown[]).includes(from[k])).map(([k]) => [k, from[k]])) as Choices;
}
