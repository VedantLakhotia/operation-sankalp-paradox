/** Horizontal oriented bounds, measured before wakes and effects are attached. */
export function hull(x: number, z: number, yaw: number, bounds: { beam: number; length: number }) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x, z, axes: [
    { x: c, z: -s, half: bounds.beam / 2 + 1 },
    { x: s, z: c, half: bounds.length / 2 + 1 },
  ] };
}

type Hull = ReturnType<typeof hull>;
type Axis = Hull['axes'][number];

function radius(body: Hull, axis: Axis) {
  return body.axes.reduce((sum, a) => sum + a.half * Math.abs(a.x * axis.x + a.z * axis.z), 0);
}

/** Minimum displacement of a away from b along a separating axis. */
export function separation(a: Hull, b: Hull) {
  let depth = Infinity, x = 0, z = 0;
  for (const axis of [...a.axes, ...b.axes]) {
    const distance = (a.x - b.x) * axis.x + (a.z - b.z) * axis.z;
    const overlap = radius(a, axis) + radius(b, axis) - Math.abs(distance);
    if (overlap <= 0) return null;
    if (overlap < depth) {
      depth = overlap;
      const push = (depth + 0.01) * (distance < 0 ? -1 : 1);
      x = axis.x * push;
      z = axis.z * push;
    }
  }
  return { x, z };
}
