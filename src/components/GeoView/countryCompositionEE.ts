import type { CountryComposition } from "./countryComposition";

// Tallinn leads to the north-west identity, Tartu to the south-east. Keep
// Estonia's broad silhouette centred and both source campus coordinates intact.
const marks: CountryComposition["marks"] = {
  "Tallinn University of Technology": { file: "taltech", side: "left", y: 120, w: 110, h: 61.875 },
  "University of Tartu": { file: "tartu", side: "right", y: 490, w: 210, h: 28.84 },
};

export const compositionEE: CountryComposition = {
  code: "EE", name: "Estonia", assetDirectory: "estonia-logos",
  viewBox: "0 0 640 610", extent: [[145, 170], [565, 420]], alignNorth: false,
  marks,
  artworkBounds: Object.fromEntries(Object.values(marks).map(mark => [mark.file, { offset: 0, visibleWidth: mark.w }])),
  columnLeft: { left: 20, right: 420 },
  leaderOffsets: {},
  captions: { "Tallinn University of Technology": "Tallinn University of Technology" },
};
