import type { CountryComposition } from "./countryComposition";

// Kaunas leads west; the two Vilnius identities fan south-east from their
// original, nearby campus coordinates without crossing each other's leaders.
const marks: CountryComposition["marks"] = {
  "Kaunas University of Technology": { file: "ktu", side: "left", y: 415, w: 145, h: 80.32 },
  "Center for Physical Sciences and Technology": { file: "ftmc", side: "right", y: 370, w: 170, h: 63.75 },
  "Vilnius University": { file: "vu", side: "right", y: 535, w: 55, h: 61.11 },
};

export const compositionLT: CountryComposition = {
  code: "LT", name: "Lithuania", assetDirectory: "lithuania-logos",
  viewBox: "0 0 640 650", extent: [[120, 100], [505, 375]], alignNorth: false,
  marks,
  artworkBounds: Object.fromEntries(Object.values(marks).map(mark => [mark.file, { offset: 0, visibleWidth: mark.w }])),
  columnLeft: { left: 15, right: 455 },
  leaderOffsets: {},
  captions: { "Vilnius University": "Vilnius University" },
};
