// Experimental Sensing categories. The Quantum export has no memberships at this depth.
export const sensingAreas = [
  { id: "detection", label: "Detection & Metrology", colour: "#275aaa" },
  { id: "imaging", label: "Life Science Imaging", colour: "#3b82f6" },
  { id: "position", label: "Position, Navigation & Timing", colour: "#78bced" },
] as const;
export type SensingArea = typeof sensingAreas[number]["id"];

// The local ID "imaging" also exists in Photonics.
export const sensingKey = (area: SensingArea) => `sensing/${area}`;
export const sensingOrder = sensingAreas.map(area => sensingKey(area.id));

// Stable, overlapping test populations for navigation only. No classification
// is written to a researcher's profile or inferred from their papers.
export function inMockSensingArea(personId: string, area: SensingArea) {
  let n = 0;
  for (const c of personId) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0;
  const bucket = n % 100;
  if (area === "detection") return bucket < 56;
  if (area === "imaging") return bucket >= 46 && bucket < 79;
  return bucket >= 74;
}
