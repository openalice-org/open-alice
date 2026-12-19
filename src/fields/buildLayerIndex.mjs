// From app/: node src/fields/buildLayerIndex.mjs
// A reproducible title search for the sketch, not a researcher classification.
// Keep only dated work IDs. Never load the full paper catalogue into the browser.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const patterns = {
  diamond: /\bdiamond\w*\b.*\b(?:colou?r cent(?:er|re)s?|vacanc(?:y|ies)|nv|siv|gev|snv|spin defects?)\b|\b(?:colou?r cent(?:er|re)s?|vacanc(?:y|ies)|nv|siv|gev|snv|spin defects?)\b.*\b(?:nano)?diamond\w*\b|\bnitrogen vacanc(?:y|ies)\b/,
  circuits: /\bsuperconducting (?:\w+ ){0,3}(?:circuit|qubit|processor|resonator|quantum interference device)s?\b|\b(?:transmons?|fluxonium|josephson junctions?|circuit qed)\b/,
  integrated: /\b(?:integrated (?:quantum |silicon )?photonics?|photonic integrated circuits?|silicon photonics?|on chip (?:quantum )?photonic\w*|photonic chips?|silicon (?:nitride )?waveguides?)\b/,
  dots: /\bquantum dots?\b/,
  diamondMaterial: /\b(?:nano)?diamonds?\b/,
  graphene: /\bgraphene\b/,
  siliconCarbide: /\b(?:silicon carbide|(?:[346][hc] ?)?sic)\b/,
  lithiumNiobate: /\b(?:lithium niobate|linbo3)\b/,
  interferometry: /\binterferomet(?:ry|ric|ers?)\b/,
  microscopy: /\b(?:microscopy|microscopes?)\b/,
  spectroscopy: /\bspectroscop(?:y|ies|ic)\b/,
  tomography: /\btomograph(?:y|ic)\b/,
};

const dir = "public/data/person_papers";
const people = new Map(JSON.parse(readFileSync("public/data/people_viz.json")).people.map(p => [p.id, p.yearly]));
const index = Object.fromEntries(Object.keys(patterns).map(key => [key, {}]));
for (const file of readdirSync(dir).filter(f => /^\d+\.json$/.test(f)).sort()) {
  for (const [author, rows] of Object.entries(JSON.parse(readFileSync(join(dir, file))))) {
    const years = people.get(author);
    if (!years) continue;
    const seen = new Set();
    for (const [wid, year, , , , , , title] of rows) {
      if (!title || !years[year]?.papers || seen.has(wid)) continue;
      seen.add(wid);
      const text = title.toLowerCase().replace(/<[^>]*>/g, "").replace(/[^a-z0-9]+/g, " ");
      for (const [key, pattern] of Object.entries(patterns)) {
        if (pattern.test(text)) (index[key][author.split("/").pop()] ??= []).push([year, wid]);
      }
    }
  }
}
for (const [key, hits] of Object.entries(index)) console.log(key, Object.keys(hits).length, "people");
writeFileSync("src/fields/quantumLayers.json", JSON.stringify(index) + "\n");
