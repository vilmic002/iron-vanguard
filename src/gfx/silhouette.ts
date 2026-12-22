import { Matrix4, Vector3, type BufferGeometry, type Mesh } from 'three';
import type { Chassis, SectionId } from '../sim/chassis';

/** Picture of one part of a machine in shades of white, and where it stands in the whole picture. */
export interface Shape {
  /** Width of the picture for a height of 1 */
  aspect: number;
  parts: Partial<Record<SectionId, HTMLCanvasElement>>;
  /** The same parts in other colours */
  dyed: Map<string, HTMLCanvasElement>;
}

/** Height in pixels */
const TALL = 220;

interface Face {
  z: number;
  shade: number;
  at: number[];
}

/** Shadow image of a model seen from behind, so that its left arm is on the left, divided into the parts that can be hit. */
export function silhouette(chassis: Chassis, root: Matrix4, pieces: readonly { mesh: Mesh; section: 'torso' | SectionId }[]): Shape {
  const back = root.clone().invert();
  const m = new Matrix4();
  const v = [new Vector3(), new Vector3(), new Vector3()] as const;
  const [ab, ac] = [new Vector3(), new Vector3()];
  const lists = new Map<string, Face[]>();
  let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const { mesh, section } of pieces) {
    m.multiplyMatrices(back, mesh.matrixWorld);
    const g: BufferGeometry = mesh.geometry;
    const p = g.getAttribute('position');
    const index = g.getIndex();
    const faces = lists.get(section) ?? [];
    lists.set(section, faces);
    const n = index ? index.count : p.count;
    for (let i = 0; i < n; i += 3) {
      for (let k = 0; k < 3; k++) v[k]!.fromBufferAttribute(p, index ? index.getX(i + k) : i + k).applyMatrix4(m);
      ab.subVectors(v[1], v[0]);
      ac.subVectors(v[2], v[0]);
      ab.cross(ac).normalize();
      if (ab.z <= 0.02) continue;
      const at = v.flatMap(({ x, y }) => [x, y]);
      for (let k = 0; k < 6; k += 2) {
        left = Math.min(left, at[k]!);
        right = Math.max(right, at[k]!);
        low = Math.min(low, at[k + 1]!);
        high = Math.max(high, at[k + 1]!);
      }
      faces.push({ z: v[0].z + v[1].z + v[2].z, shade: 0.34 + 0.4 * ab.z + 0.26 * Math.max(0, ab.y) + 0.12 * Math.max(0, -ab.x), at });
    }
  }
  const scale = (TALL - 6) / (high - low);
  const wide = Math.ceil((right - left) * scale) + 6;
  const px = (x: number) => 3 + (x - left) * scale;
  const py = (y: number) => TALL - 3 - (y - low) * scale;
  /** Paint faces from the farthest to the nearest, only inside of some boxes. */
  const paint = (faces: readonly Face[], inside: readonly (readonly [number, number, number, number])[] | null) => {
    const canvas = document.createElement('canvas');
    canvas.width = wide;
    canvas.height = TALL;
    const c = canvas.getContext('2d')!;
    if (inside) {
      c.beginPath();
      for (const [x0, y0, x1, y1] of inside) c.rect(px(x0), py(y1), (x1 - x0) * scale, (y1 - y0) * scale);
      c.clip();
    }
    for (const { shade, at } of [...faces].sort((a, b) => a.z - b.z)) {
      const tone = Math.round(Math.min(1, shade) * 255);
      c.fillStyle = c.strokeStyle = `rgb(${tone},${tone},${tone})`;
      c.lineWidth = 0.7;
      c.beginPath();
      for (let k = 0; k < 6; k += 2) c.lineTo(px(at[k]!), py(at[k + 1]!));
      c.closePath();
      c.fill();
      c.stroke();
    }
    return canvas;
  };
  const parts: Shape['parts'] = {};
  const torso = lists.get('torso') ?? [];
  if (chassis.kind !== 'mech') {
    parts.ct = paint(torso, null);
    if (lists.has('head')) parts.head = paint(lists.get('head')!, null);
  }
  else {
    // The same borders as those that decide which part a shot hits
    const { radius, height } = chassis;
    const [side, neck] = [radius * 0.32, height * 0.84];
    const [far, gap] = [99, 0.7 / scale];
    const top = torso.some((f) => f.at[1]! > neck + 0.2 && Math.abs(f.at[0]!) < side) ? neck : height * 0.76;
    parts.ct = paint(torso, [[-side + gap, -far, side - gap, top - gap]]);
    parts.head = paint(torso, [[-side + gap, top + gap, side - gap, far]]);
    parts.lt = paint(torso, [[-far, -far, -side - gap, far]]);
    parts.rt = paint(torso, [[side + gap, -far, far, far]]);
    for (const id of ['la', 'ra', 'll', 'rl'] as const) parts[id] = paint(lists.get(id) ?? [], null);
  }
  return { aspect: wide / TALL, parts, dyed: new Map() };
}

/** One part in a colour; made once and kept. */
export function dyed(s: Shape, id: SectionId, color: string): HTMLCanvasElement | null {
  const from = s.parts[id];
  if (!from) return null;
  const key = `${id}${color}`;
  let to = s.dyed.get(key);
  if (!to) {
    to = document.createElement('canvas');
    to.width = from.width;
    to.height = from.height;
    const c = to.getContext('2d')!;
    c.drawImage(from, 0, 0);
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = color;
    c.fillRect(0, 0, to.width, to.height);
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(from, 0, 0);
    s.dyed.set(key, to);
  }
  return to;
}
