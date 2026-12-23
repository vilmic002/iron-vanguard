import { BIOMES } from '../gfx/biomes';
import type { Arena } from '../sim/arena';
import { toKerb } from '../sim/streets';
import type { Vec2 } from '../sim/vec';

const SIZE = 288;
const drawn = new WeakMap<Arena, HTMLCanvasElement>();

/** Relief of the battlefield seen from above, north up, lit from the north west. */
export function relief(arena: Arena): HTMLCanvasElement {
  const known = drawn.get(arena);
  if (known) return known;
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const x = c.getContext('2d')!;
  const { terrain } = arena;
  const span = arena.edge * 2;
  const at = (i: number) => (i / SIZE - 0.5) * span;
  const step = span / SIZE;
  const image = x.createImageData(SIZE, SIZE);
  const heights = new Float32Array((SIZE + 1) * (SIZE + 1));
  let [lo, hi] = [Infinity, -Infinity];
  for (let j = 0; j <= SIZE; j++) {
    for (let i = 0; i <= SIZE; i++) {
      const h = terrain.height(at(i), at(j));
      heights[j * (SIZE + 1) + i] = h;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  const { r, g, b } = tint(BIOMES[terrain.biome].groundLight);
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      const k = j * (SIZE + 1) + i;
      const h = heights[k]!;
      const [dx, dy] = [(heights[k + 1]! - h) / step, (heights[k + SIZE + 1]! - h) / step];
      const light = Math.max(0.25, Math.min(1.5, 0.85 + (dx + dy) * 0.75));
      const tone = (0.45 + (0.55 * (h - lo)) / (hi - lo || 1)) * light;
      // A darker line every ten metres
      const contour = Math.floor(h / 10) !== Math.floor(heights[k + 1]! / 10) || Math.floor(h / 10) !== Math.floor(heights[k + SIZE + 1]! / 10) ? 0.72 : 1;
      const paved = terrain.biome === 'city' && toKerb(at(i), at(j)) < 0 ? 0.55 : 1 + terrain.track(at(i), at(j)) * 0.45;
      const p = (j * SIZE + i) * 4;
      image.data[p] = 255 * r * tone * contour * paved;
      image.data[p + 1] = 255 * g * tone * contour * paved;
      image.data[p + 2] = 255 * b * tone * contour * paved;
      image.data[p + 3] = 255;
    }
  }
  x.putImageData(image, 0, 0);
  drawn.set(arena, c);
  return c;
}

/** Ground colour, brightened so that the relief stays readable. */
function tint(hex: number): { r: number; g: number; b: number } {
  const [r, g, b] = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  const top = Math.max(r, g, b, 1);
  const mix = (v: number) => 0.35 + 0.5 * (v / top);
  return { r: mix(r), g: mix(g), b: mix(b) };
}

let woods: { arena: Arena; canvas: HTMLCanvasElement; image: ImageData; drawn: number } | null = null;

/** Living woods, one pixel for each plot: green cover, flames, and black where nothing hides any more. */
function wooded(arena: Arena): HTMLCanvasElement | null {
  const living = arena.woods;
  if (!living) return null;
  if (woods?.arena !== arena) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = living.n;
    woods = { arena, canvas, image: new ImageData(living.n, living.n), drawn: -Infinity };
  }
  if (performance.now() - woods.drawn < 500) return woods.canvas;
  woods.drawn = performance.now();
  const { data } = woods.image;
  for (const p of living.plots) {
    const crowns = p.trees.reduce((n, t) => n + (t.fallen || t.burnt || t.crown === 0 ? 0 : 1), 0);
    data.set(p.state === 'burning' ? [255, 110, 20, 255] : p.state === 'burnt' ? [12, 10, 9, 190] : [30, 120, 50, Math.min(3, crowns) * 62], p.id * 4);
  }
  woods.canvas.getContext('2d')!.putImageData(woods.image, 0, 0);
  return woods.canvas;
}

/** Draw relief and buildings into a square; returns where a place on the battlefield lies in it. */
export function chart(c: CanvasRenderingContext2D, arena: Arena, left: number, top: number, size: number): (p: Vec2) => [number, number] {
  const spot = (p: Vec2): [number, number] => [left + (p.x / (arena.edge * 2) + 0.5) * size, top + (p.z / (arena.edge * 2) + 0.5) * size];
  c.imageSmoothingEnabled = true;
  c.drawImage(relief(arena), left, top, size, size);
  const cover = wooded(arena);
  if (cover) c.drawImage(cover, left, top, size, size);
  const k = size / (arena.edge * 2);
  for (const b of arena.buildings) {
    if (b.dead) continue;
    const [x, y] = spot(b);
    c.fillStyle = b.team === 1 ? '#ff8a5a' : 'rgba(228,232,236,.85)';
    const [w, d] = [Math.max(1.2, b.w * k) / 2, Math.max(1.2, b.d * k) / 2];
    c.beginPath();
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) c.lineTo(x + i * w * b.cos + j * d * b.sin, y + j * d * b.cos - i * w * b.sin);
    c.fill();
  }
  c.strokeStyle = 'rgba(60,220,100,.6)';
  c.lineWidth = 1;
  c.strokeRect(left + 0.5, top + 0.5, size - 1, size - 1);
  return spot;
}
