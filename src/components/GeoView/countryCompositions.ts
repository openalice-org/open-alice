import type { CountryComposition } from "./countryComposition";
import { compositionDK } from "./countryCompositionDK";
import { compositionEE } from "./countryCompositionEE";
import { compositionFI } from "./countryCompositionFI";
import { compositionIS } from "./countryCompositionIS";
import { compositionLT } from "./countryCompositionLT";
import { compositionLV } from "./countryCompositionLV";
import { compositionNO } from "./countryCompositionNO";
import { compositionSE } from "./countryCompositionSE";

const COMPOSITIONS: Record<string, CountryComposition> = {
  SE: compositionSE,
  FI: compositionFI,
  NO: compositionNO,
  DK: compositionDK,
  IS: compositionIS,
  EE: compositionEE,
  LV: compositionLV,
  LT: compositionLT,
};

/** The hand-placed logo layout of a country, if it has one. */
export function compositionFor(cc: string | null): CountryComposition | null {
  return (cc && COMPOSITIONS[cc]) || null;
}

// Extra downward shift of a whole country layout, in composition units, where the reference sits it too high here.
const SHIFT_Y: Record<string, number> = { EE: 30 };

/**
 * A composition is drawn in its own coordinates (its viewBox). This is the similarity
 * transform that places that box, centred and uniformly scaled, inside a scene of
 * `viewW` x `viewH`: scene = (tx, ty) + s * composition.
 */
export function compositionFit(composition: CountryComposition, viewW: number, viewH: number) {
  const [, , w, h] = composition.viewBox.split(" ").map(Number);
  const s = Math.min(viewW / w, viewH / h);
  return { s, tx: (viewW - s * w) / 2, ty: (viewH - s * h) / 2 + s * (SHIFT_Y[composition.code] ?? 0) };
}
