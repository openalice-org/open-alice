import type { CountryComposition } from "./countryComposition";

// Centre Denmark's wider silhouette against the panel. Roskilde sits below
// the Copenhagen group so its western anchor does not cross their leaders.
// The three Copenhagen institutions retain their shared dataset coordinate.
const marks: CountryComposition["marks"] = {
  "Aalborg University": { file: "aau", side: "left", y: 140, w: 130, h: 32 },
  "Aarhus University": { file: "au", side: "left", y: 290, w: 135, h: 26.6 },
  "University of Southern Denmark": { file: "sdu", side: "left", y: 460, w: 110, h: 29.2 },
  "Technical University of Denmark (DTU)": { file: "dtu", side: "right", y: 140, w: 38, h: 55.4 },
  "University of Copenhagen": { file: "ku", side: "right", y: 260, w: 150, h: 35 },
  "Roskilde University": { file: "ruc", side: "right", y: 520, w: 80, h: 33.7 },
  "Copenhagen Business School (CBS)": { file: "cbs", side: "right", y: 420, w: 150, h: 22.5 },
};

export const compositionDK: CountryComposition = {
  code: "DK", name: "Denmark", assetDirectory: "denmark-logos",
  viewBox: "0 0 640 660", extent: [[150, 100], [550, 425]], alignNorth: false,
  marks,
  artworkBounds: Object.fromEntries(Object.values(marks).map(mark => [mark.file, { offset: 0, visibleWidth: mark.w }])),
  columnLeft: { left: 10, right: 470 },
  leaderOffsets: {},
  captions: { "Roskilde University": "Roskilde University" },
};
