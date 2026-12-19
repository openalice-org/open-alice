# Deep Ontology

[Lab diary, chapter 11](https://openalice.org/lab/deep-ontology-2026-12-19/) · 19 December 2026

This draft explores two ways to navigate research. The colour bar takes
you further into one subject. A layer follows a material, method or modality
across subjects. The comparison in the lab diary pairs this version with
the preceding chapter. This branch runs the application on its own.

## Try it

Run `npm ci` and `npm run dev` with Node.js 24 or newer.

1. Choose Sensing, then Life Science Imaging. Use the subject path at the
   lower left to return to Quantum.
2. Open Layers beside the funnel, choose Materials, then Graphene. Open
   Across fields in the lower right and switch to Photonics. Change views
   using the glasses and check that the layer stays selected.
3. Set a date range. Play it from the start or drag the playhead. Check
   the same interval in List and Geo. Enable Patent holders to see the
   Patents column.

## Evidence and fixtures

- Quantum uses the bundled public export. Run `node src/fields/buildLayerIndex.mjs`
  to regenerate `quantumLayers.json` after an export change. The index
  stores dated work IDs for title matches. A mention alone is weak evidence
  of research activity and synonyms can be missed.
- `src/fields/mockShards.ts` creates deterministic Photonics and
  Nanofabrication examples in memory. Counts, papers, metrics, layer
  matches and shared identities in those fields serve the interaction
  study. Borrowed identities use aliases in the simulated profiles.
  `src/fields/sensingAreas.ts` assigns simulated Sensing subdomains by ID.
  Do not use any of these examples to rank or classify researchers.
- The combined layer count deduplicates IDs. Field totals share the
  geography, publication period and patent-holder constraint. The local
  count also respects the selected subdomain and overlap filter.
- The export has aggregate patent counts. A publication interval selects
  active researchers, without dating their patents. Counts can include
  duplicate patents or multiple authorships of one paper. The contours
  smooth values around university locations.

## Before integration

Replace the fixtures with versioned field data, validated person links
and explicit evidence for each layer and subdomain. Review metric definitions
and the interpretation of overlapping memberships. Reconcile this draft
with the panel and search changes on main, then test performance, keyboard
access, reduced motion and smaller screens. Keep this branch in draft while
it uses simulated data.

Run `npm run lint`, `npm run build` and `node --test tests/*.test.cjs`.
