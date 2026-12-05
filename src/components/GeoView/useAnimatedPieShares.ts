import type { DomainShares } from "../../types";
import { DOMAIN_ORDER } from "../../lib/geoAggregate";
import { usePieGeometry } from "./usePieGeometry";

/** Share the landing/ranking's 1.2-second smooth start and finish. The old
 * 750ms ease-out spent most of a small period change in its first frames,
 * making the country pie appear to jump. Retarget from visible proportions. */
export function useAnimatedPieShares(slices: DomainShares, enabled: boolean) {
  const shown = usePieGeometry(0, slices, enabled);
  return DOMAIN_ORDER.map(key => shown.slices[key]);
}
