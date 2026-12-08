import { compositionFor } from "./countryCompositions";
import { ISOTYPE_CROPS } from "./institutionIsotypes";

/** The symbol-only part of an institution's logo, as a small square, e.g. next to its name in a list. */
export default function InstitutionIsotype({ country, name }: { country: string; name: string }) {
  const composition = compositionFor(country);
  const mark = composition?.marks[name];
  const crop = composition && mark ? ISOTYPE_CROPS[`${composition.assetDirectory}/${mark.file}`] : undefined;
  if (!composition || !mark || !crop) return <span className="aid-isotype" aria-hidden="true" />;
  // A little air around the symbol so round seals are never clipped at the edge; the SVG centres it.
  const padX = crop.w * 0.06;
  const padY = crop.h * 0.06;
  const viewBox = `${crop.x - padX} ${crop.y - padY} ${crop.w + padX * 2} ${crop.h + padY * 2}`;
  return (
    <svg
      className="aid-isotype"
      viewBox={viewBox}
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
