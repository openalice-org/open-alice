import type { CountryComposition } from "./countryComposition";

// Iceland's wide silhouette sits above the two Reykjavik identities. Both
// leaders retain the shared city coordinate in the source dataset.
const marks: CountryComposition["marks"] = {
  "University of Iceland": { file: "hi", side: "left", y: 465, w: 165, h: 65.4 },
  "Reykjavík University": { file: "ru", side: "right", y: 490, w: 90, h: 90 },
};

export const compositionIS: CountryComposition = {
  code: "IS", name: "Iceland", assetDirectory: "iceland-logos",
  viewBox: "0 0 640 610", extent: [[115, 100], [575, 375]], alignNorth: false,
  marks,
  artworkBounds: Object.fromEntries(Object.values(marks).map(mark => [mark.file, { offset: 0, visibleWidth: mark.w }])),
  columnLeft: { left: 30, right: 455 },
  leaderOffsets: {},
};
