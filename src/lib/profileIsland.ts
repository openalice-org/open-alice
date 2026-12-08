import type { MosaicIsland } from "./mosaic";

/** Direct interaction keeps its island; roster selection uses the anchor. */
export function resolveProfileIsland(islands: MosaicIsland[], primaryIds: Set<string>,
  ownerId: string | null, preferredId: string | null) {
  if (!ownerId) return undefined;
  return islands.find(island => island.ownerId === ownerId && island.id === preferredId)
    ?? islands.find(island => island.ownerId === ownerId && primaryIds.has(island.id));
}

// Share the visual enlargement with camera/card collision calculations.
export const PROFILE_SURFACE_SCALE = 1.24;
export function profileSurfaceOffset(island: MosaicIsland) {
  const x = (island.bounds.x0 + island.bounds.x1) / 2;
  const y = (island.bounds.y0 + island.bounds.y1) / 2;
  const radius = Math.max(1, Math.hypot(x, y));
  return { x: x / radius * 5, y: y / radius * 5 };
}
export function profileSurfaceBounds(island: MosaicIsland) {
  const b = island.bounds;
  const dx = (b.x1 - b.x0) * (PROFILE_SURFACE_SCALE - 1) / 2;
  const dy = (b.y1 - b.y0) * (PROFILE_SURFACE_SCALE - 1) / 2;
  const offset = profileSurfaceOffset(island);
  return { x0: b.x0 - dx + offset.x, x1: b.x1 + dx + offset.x,
    y0: b.y0 - dy + offset.y, y1: b.y1 + dy + offset.y };
}
