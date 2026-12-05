// Country composition stays independent of shared interaction and data metrics.
export type CountryComposition = {
  code: "SE" | "FI" | "NO" | "DK" | "IS" | "EE" | "LV" | "LT";
  name: string;
  assetDirectory: string;
  viewBox: string;
  extent: [[number, number], [number, number]];
  alignNorth: boolean;
  marks: Record<string, { file: string; side: "left" | "right"; y: number; w: number; h: number }>;
  artworkBounds: Record<string, { offset: number; visibleWidth: number }>;
  columnLeft: { left: number; right: number };
  leaderOffsets: Record<string, [number, number]>;
  captions?: Record<string, string>;
};
