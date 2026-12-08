import type { CountryComposition } from "./countryComposition";

// Fixed identity sizes and display offsets, independent of research volume.
// Leaders terminate at the unchanged campus coordinates from the baseline.
const marks: Record<string, { file: string; side: "left" | "right"; y: number; w: number; h: number }> = {
  "University of Jyväskylä": { file: "jyvaskyla", side: "left", y: 340, w: 150, h: 30 },
  "Tampere University": { file: "tampere", side: "left", y: 450, w: 128, h: 40.8 },
  "University of Turku": { file: "turku", side: "left", y: 560, w: 120, h: 33.5 },
  "Åbo Akademi University": { file: "abo", side: "left", y: 675, w: 96, h: 44 },
  "University of Eastern Finland": { file: "uef", side: "right", y: 340, w: 118, h: 37.8 },
  "LUT University": { file: "lut", side: "right", y: 450, w: 112, h: 38.9 },
  "Aalto University": { file: "aalto", side: "right", y: 560, w: 68, h: 47.5 },
  "University of Helsinki": { file: "helsinki", side: "right", y: 685, w: 44, h: 44 },
};
const artworkBounds = Object.fromEntries(Object.values(marks).map(mark => [mark.file, { offset: 0, visibleWidth: mark.w }]));
const columnLeft = { left: 20, right: 465 };
// Optical endpoints from the annotated Finland study, in SVG viewBox units.
const leaderOffsets: Record<string, [number, number]> = {
  "University of Jyväskylä": [-5, 7],
  "Tampere University": [-15, 6],
  "University of Turku": [-9, -12],
  "University of Eastern Finland": [7, 16],
  "LUT University": [6, 11],
  "University of Helsinki": [4, -13],
};

export const compositionFI: CountryComposition = {
  code: "FI", name: "Finland", assetDirectory: "finland-logos",
  viewBox: "0 0 640 770", extent: [[190, 0], [440, 665]], alignNorth: true,
  marks, artworkBounds, columnLeft, leaderOffsets,
  captions: { "University of Helsinki": "University of Helsinki" }
};
