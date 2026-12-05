import type { CountryComposition } from "./countryComposition";

// Denmark's wider silhouette has its own composition. The three Copenhagen
// institutions fan out from their shared dataset anchor; no coordinates move.
const marks: CountryComposition["marks"] = {
  "Aalborg University": { file: "aau", side: "left", y: 100, w: 130, h: 32 },
  "Aarhus University": { file: "au", side: "left", y: 250, w: 135, h: 26.6 },
  "University of Southern Denmark": { file: "sdu", side: "left", y: 430, w: 110, h: 29.2 },
  "Technical University of Denmark (DTU)": { file: "dtu", side: "right", y: 80, w: 38, h: 55.4 },
  "University of Copenhagen": { file: "ku", side: "right", y: 210, w: 150, h: 35 },
  "Roskilde University": { file: "ruc", side: "right", y: 380, w: 80, h: 33.7 },
  "Copenhagen Business School (CBS)": { file: "cbs", side: "right", y: 530, w: 150, h: 22.5 },
};

export const compositionDK: CountryComposition = {
  code: "DK", name: "Denmark", assetDirectory: "denmark-logos",
  viewBox: "0 0 640 660", extent: [[150, 0], [550, 650]], alignNorth: true,
  marks,
  artworkBounds: Object.fromEntries(Object.values(marks).map(mark => [mark.file, { offset: 0, visibleWidth: mark.w }])),
  columnLeft: { left: 10, right: 470 },
  leaderOffsets: {},
  captions: { "Roskilde University": "Roskilde University" },
};
