/** Place of one of several items around the weapon wheel, on a circle of size 1, starting at the top. */
export const spoke = (i: number, count: number): readonly [x: number, y: number] => {
  const a = (i / count) * Math.PI * 2;
  return [Math.sin(a), -Math.cos(a)];
};

/** The item in the direction of the stick; y points down. */
export function pointed(x: number, y: number, count: number): number {
  const a = Math.atan2(x, -y) / (Math.PI * 2);
  return ((Math.round(a * count) % count) + count) % count;
}
