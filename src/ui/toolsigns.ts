import type { ToolId } from '../sim/tools';
import { ICONS } from './arsenal';

/** Line drawings for tools that are no equipment, in a square of 24 like the others */
const MORE: Record<Exclude<ToolId, keyof typeof ICONS>, string> = {
  sneak: '<path d="M4 20h16M7 20l2-5 4-1 3 6M9 15l1-5h5l2 3M12 10V7"/>',
  lamp: '<path d="M4 9h5l4-3v12l-4-3H4zM16 8l4-2M16.5 12H21M16 16l4 2"/>',
  hook: '<path d="M12 2v10M8 12h8M12 12v4a4 4 0 0 1-8 0l2 1M12 16a4 4 0 0 0 8 0l-2 1"/>',
  ammo: '<path d="M6 20V10l2-5 2 5v10zM14 20V10l2-5 2 5v10zM6 16h4M14 16h4"/>',
  shells: '<path d="M4 20l5-3 3 3 3-3 5 3M8 3l1.5 9M15 2l-1 10M8 12h3M12.5 12h3"/>',
};
const paths = new Map<ToolId, Path2D>();

function pathOf(id: ToolId): Path2D {
  const known = paths.get(id);
  if (known) return known;
  const path = new Path2D();
  const svg = { ...ICONS, ...MORE }[id];
  const number = (tag: string, name: string) => Number(new RegExp(`\\s${name}="([\\d.]+)"`).exec(tag)?.[1] ?? 0);
  for (const [tag] of svg.matchAll(/<[^>]+>/g)) {
    const d = /\sd="([^"]+)"/.exec(tag)?.[1];
    if (d) path.addPath(new Path2D(d));
    else if (tag.startsWith('<circle')) {
      const [x, y, r] = [number(tag, 'cx'), number(tag, 'cy'), number(tag, 'r')];
      path.moveTo(x + r, y);
      path.arc(x, y, r, 0, 7);
    } else if (tag.startsWith('<rect')) path.rect(number(tag, 'x'), number(tag, 'y'), number(tag, 'width'), number(tag, 'height'));
  }
  paths.set(id, path);
  return path;
}

/** Draw the sign of a tool with its middle at a place. */
export function toolSign(c: CanvasRenderingContext2D, id: ToolId, x: number, y: number, size: number, color: string): void {
  c.save();
  c.translate(x - size / 2, y - size / 2);
  c.scale(size / 24, size / 24);
  c.strokeStyle = color;
  c.lineWidth = 1.9;
  c.lineJoin = c.lineCap = 'round';
  c.stroke(pathOf(id));
  c.restore();
}
