import { compositionFor } from "./countryCompositions";
import { ISOTYPE_CROPS } from "./institutionIsotypes";

/** The symbol-only part of an institution's logo, as a small square, e.g. next to its name in a list. */
export default function InstitutionIsotype({ country, name }: { country: string; name: string }) {
  const composition = compositionFor(country);
  const mark = composition?.marks[name];
  const crop = composition && mark ? ISOTYPE_CROPS[`${composition.assetDirectory}/${mark.file}`] : undefined;
  if (!composition || !mark || !crop) return <span className="aid-isotype" aria-hidden="true" />;
  return (
    <svg
      className="aid-isotype"
      viewBox={`${crop.x} ${crop.y} ${crop.w} ${crop.h}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
    >
      <image
        href={`${import.meta.env.BASE_URL}${composition.assetDirectory}/${mark.file}.svg`}
        x={0}
        y={0}
        width={mark.w}
        height={mark.h}
        preserveAspectRatio="xMinYMid meet"
      />
    </svg>
  );
}
