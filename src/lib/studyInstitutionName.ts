// Presentation only: keep canonical institution keys unchanged for navigation and data joins.
export function studyInstitutionName(name: string): string {
  const label = name === "Gothenburg" ? "University of Gothenburg" : name;
  return label.replace(/\s+\([A-Za-z][A-Za-z0-9&.-]*\)$/, "");
}
