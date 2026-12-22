/** Many short recordings in one file; the index gives start and length of each. They are decoded when first needed. */
export class Pack {
  private file: Promise<ArrayBuffer> | null = null;
  private readonly decoded = new Map<string, Promise<AudioBuffer | null>>();
  private readonly done = new Map<string, AudioBuffer>();

  constructor(private readonly url: string, private readonly index: Record<string, number[]>) {}

  get(name: string, ctx: AudioContext): Promise<AudioBuffer | null> {
    const known = this.decoded.get(name);
    if (known) return known;
    const promise = this.load(name, ctx).catch(() => {
      // Try again next time, for example when the connection is back.
      this.file = null;
      this.decoded.delete(name);
      return null;
    });
    this.decoded.set(name, promise);
    return promise;
  }

  /** The recording if it can be played at once. */
  ready(name: string): AudioBuffer | undefined {
    return this.done.get(name);
  }

  private async load(name: string, ctx: AudioContext): Promise<AudioBuffer | null> {
    const at = this.index[name];
    if (!at) return null;
    this.file ??= fetch(this.url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.arrayBuffer();
    });
    const buffer = await ctx.decodeAudioData((await this.file).slice(at[0]!, at[0]! + at[1]!));
    this.done.set(name, buffer);
    return buffer;
  }
}
