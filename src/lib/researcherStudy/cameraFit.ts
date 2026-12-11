export interface CameraFitPoint {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
}

/** Points are relative to the orbit target, in camera axes (+z towards the camera).
 * Icons grow with camera distance to retain their screen size, so include that term
 * in the fit rather than treating them as dimensionless points.
 */
export function cameraDistanceToFit(
  points: CameraFitPoint[], tanHalfFov: number, aspect: number,
  viewportWidth: number, viewportHeight: number, iconReferenceScale: number, leftPadding = 24,
): number {
  const safeX = Math.max(0.3, 1 - 48 / viewportWidth);
  const safeY = Math.max(0.3, 1 - 48 / viewportHeight);
  const rightTx = tanHalfFov * aspect * safeX;
  const leftTx = tanHalfFov * aspect * Math.max(0.3, 1 - 2 * leftPadding / viewportWidth);
  const ty = tanHalfFov * safeY;
  let distance = 4;
  for (const p of points) {
    const tx = p.x < 0 ? leftTx : rightTx;
    const iconX = p.width / 2 * tanHalfFov / iconReferenceScale;
    const iconY = p.height / 2 * tanHalfFov / iconReferenceScale;
    distance = Math.max(distance,
      (Math.abs(p.x) + p.z * tx) / Math.max(tx - iconX, tx * 0.1),
      (Math.abs(p.y) + p.z * ty) / Math.max(ty - iconY, ty * 0.1),
      p.z + 1,
    );
  }
  return distance;
}
