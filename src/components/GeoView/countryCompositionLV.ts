import type { CountryComposition } from "./countryComposition";

// Riga's two institutions retain their nearby source coordinates. Separate
// identities below the wide country silhouette keep their leaders uncrossed.
const marks: CountryComposition["marks"] = {
  "Riga Technical University": { file: "rtu", side: "left", y: 465, w: 125, h: 63.31 },
  "University of Latvia": { file: "lu", side: "right", y: 485, w: 92, h: 99.51 },
};

export const compositionLV: CountryComposition = {
  code: "LV", name: "Latvia", assetDirectory: "latvia-logos",
  viewBox: "0 0 640 610", extent: [[100, 100], [575, 375]], alignNorth: false,
  marks,
  artworkBounds: Object.fromEntries(Object.values(marks).map(mark => [mark.file, { offset: 0, visibleWidth: mark.w }])),
  columnLeft: { left: 30, right: 465 },
  leaderOffsets: {},
  captions: { "Riga Technical University": "Riga Technical University" },
};
