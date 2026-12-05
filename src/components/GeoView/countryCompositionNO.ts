import type { CountryComposition } from "./countryComposition";

// Identity sizes are independent of research volume. The southern cluster
// fans out into two columns; campus anchors retain the dataset coordinates.
const marks: CountryComposition["marks"] = {
  "UiT The Arctic University of Norway": { file: "uit", side: "right", y: 190, w: 154, h: 28.3 },
  "Norwegian University of Science and Technology (NTNU)": { file: "ntnu", side: "left", y: 300, w: 130, h: 24.7 },
  "University of Bergen (UiB)": { file: "uib", side: "left", y: 420, w: 145, h: 26.7 },
  "University of Stavanger (UiS)": { file: "uis", side: "left", y: 530, w: 124, h: 46.5 },
  "University of Agder (UiA)": { file: "uia", side: "left", y: 640, w: 140, h: 34.9 },
  "University of Oslo (UiO)": { file: "uio", side: "right", y: 340, w: 140, h: 81.3 },
  "OsloMet – Oslo Metropolitan University": { file: "oslomet", side: "right", y: 445, w: 64, h: 64 },
  "Norwegian University of Life Sciences (NMBU)": { file: "nmbu", side: "right", y: 550, w: 113, h: 42 },
  "University of South-Eastern Norway (USN)": { file: "usn", side: "right", y: 665, w: 152, h: 26.5 },
};

export const compositionNO: CountryComposition = {
  code: "NO", name: "Norway", assetDirectory: "norway-logos",
  viewBox: "0 0 640 770", extent: [[170, 0], [600, 665]], alignNorth: true,
  marks,
  artworkBounds: Object.fromEntries(Object.values(marks).map(mark => [mark.file, { offset: 0, visibleWidth: mark.w }])),
  columnLeft: { left: 15, right: 465 },
  // Optical logo-side endpoints from the annotated Norway composition.
  leaderOffsets: {
    "UiT The Arctic University of Norway": [8, -12],
    "University of Oslo (UiO)": [26, 7],
    "University of Bergen (UiB)": [-12, 5],
    "University of Stavanger (UiS)": [-15, -13],
    "University of Agder (UiA)": [-12, -11],
    "Norwegian University of Life Sciences (NMBU)": [5, -9],
    "University of South-Eastern Norway (USN)": [0, -10],
  },
};
