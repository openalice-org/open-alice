export function studyInstitutionName(name: string): string {
  const label = name === "Gothenburg" ? "University of Gothenburg" : name;
  return label.replace(/\s+\([A-Za-z][A-Za-z0-9&.-]*\)$/, "");
}
