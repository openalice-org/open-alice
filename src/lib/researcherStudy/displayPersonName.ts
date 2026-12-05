/** Soften all-capital source names without changing already mixed-case names. */
export function displayPersonName(name: string): string {
  if (name !== name.toUpperCase() || name === name.toLowerCase()) return name;
  return name.toLowerCase().replace(/(^|[\s\p{Pd}'’])(\p{L})/gu,
    (_, boundary: string, letter: string) => boundary + letter.toUpperCase());
}
