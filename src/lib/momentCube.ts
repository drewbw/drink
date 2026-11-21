/** Shared edge for a vertical cube turn, using native rotation/perspective primitives. */
export function momentCubeHinge(index: number, offset: number, height: number, reduced = false) {
  'worklet';
  if (height <= 0 || !Number.isFinite(height)) return { hingeY: 0, pivotY: 0, rotation: 0, shade: 0, opacity: 1, clipShift: 0 };
  const distance = index * height - offset;
  if (reduced) return { hingeY: distance, pivotY: 0, rotation: 0, shade: 0, opacity: Math.abs(distance) < height ? 1 : 0, clipShift: 0 };
  const phase = Math.max(-1, Math.min(1, distance / height));
  const pivotY = phase < 0 ? height / 2 : -height / 2;
  return {
    // Each face owns one side of a tiny opening; clipping prevents native 3D overlap.
    clipShift: distance + Math.sign(phase) * 3 * Math.sin(Math.PI * Math.abs(phase)),
    hingeY: distance + pivotY,
    pivotY,
    rotation: phase === 0 ? 0 : -phase * Math.PI / 2,
    shade: Math.abs(phase) * .24,
    opacity: Math.abs(distance) >= height ? 0 : 1,
  };
}
