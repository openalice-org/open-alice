import type { CountryComposition } from "./countryComposition";

// Fixed identity sizes and display offsets, independent of research volume.
// Leaders terminate at the unchanged campus coordinates from the baseline.
const marks: Record<string, { file: string; side: "left" | "right"; y: number; w: number; h: number }> = {
  KTH: { file: "kth", side: "right", y: 420, w: 80, h: 80 },
  "Stockholm University": { file: "stockholm-positive", side: "right", y: 530, w: 145, h: 46 },
  "Karolinska Institutet": { file: "karolinska-positive", side: "right", y: 625, w: 132, h: 54 },
  Nordita: { file: "nordita", side: "right", y: 720, w: 142, h: 42 },
  Chalmers: { file: "chalmers-display", side: "left", y: 650, w: 118, h: 30.3 },
  Gothenburg: { file: "gothenburg-transparent-study", side: "left", y: 535, w: 100, h: 102 },
  "Linköping University": { file: "linkoping-black", side: "left", y: 445, w: 115, h: 30.3 },
  Lund: { file: "lund", side: "left", y: 740, w: 180, h: 41.81 },
  "Umeå University": { file: "umea-balanced-study", side: "right", y: 290, w: 158, h: 67.12 },
  "Uppsala University": { file: "uppsala", side: "left", y: 330, w: 110, h: 110 },
};

// Visible SVG bounds measured without changing the source artwork.
const artworkBounds: Record<string, { offset: number; visibleWidth: number }> = {
  "uppsala": {
    "offset": 16.5,
    "visibleWidth": 76.89
  },
  "gothenburg-transparent-study": {
    "offset": 9.7,
    "visibleWidth": 81.3
  },
  "umea-balanced-study": {
    "offset": 15.8,
    "visibleWidth": 126.4
  },
  "kth": {
    "offset": 4.4,
    "visibleWidth": 71.2
  },
  "stockholm-positive": {
    "offset": 0,
    "visibleWidth": 145
  },
  "karolinska-positive": {
    "offset": 0,
    "visibleWidth": 132
  },
  "nordita": {
    "offset": 2.556,
    "visibleWidth": 135.042
  },
  "chalmers-display": {
    "offset": 0,
    "visibleWidth": 118
  },
  "linkoping-black": {
    "offset": 0,
    "visibleWidth": 109.48
  },
  "lund": {
    "offset": 0,
    "visibleWidth": 167.76
  }
};
const columnLeft = { left: 20, right: 455 };

// Optical attachment offsets in the map viewBox, matching the annotated study.
const leaderOffsets: Record<string, [number, number]> = {
  "Umeå University": [0, 30],
  "Uppsala University": [-5, 36],
  "Linköping University": [-10, 16],
  Gothenburg: [0, 24],
  Chalmers: [-9, -12],
  Lund: [-9, -9],
  KTH: [4, 17],
  "Karolinska Institutet": [5, -4],
  Nordita: [10, -10],
};

export const compositionSE: CountryComposition = {
  code: "SE", name: "Sweden", assetDirectory: "logo-study",
  viewBox: "0 0 640 810", extent: [[170, 25], [450, 700]], alignNorth: false,
  marks, artworkBounds, columnLeft, leaderOffsets
};
