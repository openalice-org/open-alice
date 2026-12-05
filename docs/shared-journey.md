# Shared research journey — draft design integration

The landing, country, discipline, researcher-modal and researcher-list studies can now be reviewed as one runnable journey. Chapters 2–6 are integrated; chapter 1 is superseded. Sweden, Finland, Norway, Denmark, Iceland, Estonia, Latvia and Lithuania all have composed institution maps. Keep this PR in draft while reviewing the interaction and production integration.

## Run and compare

Use Node.js 24 or later. Run `npm ci`, then `npm run dev`. Open the printed local URL with `?view=sketch`; direct country entries use `?view=sketch&country=SE` `?view=sketch&country=FI` `?view=sketch&country=NO`, `?view=sketch&country=DK` `?view=sketch&country=IS` `?view=sketch&country=EE` `?view=sketch&country=LV` or `?view=sketch&country=LT`. The Current/Sketch switch preserves the inherited comparison. This branch retains the lab title, comparison controls and noindex marker deliberately; these need a production decision before merge.

## What is connected

- New Nordics: eight neutral country markers, finite arrival sequence, domain and People/Papers rankings, and time-window transitions. Each full country silhouette also opens the country. Hover and keyboard focus subtly highlight its outline; the marker remains the single keyboard stop for that country.
- Sweden, Finland, Norway, Denmark, Iceland, Estonia, Latvia and Lithuania: one shared interaction with country-specific geometry and institution identities. Select a university on the map or in a ranking to enter Disciplines.
- University and researcher: quieter metadata, roster sorting/search, staged person focus with a raised white block and nearby profile card. Close restores the overview; parent navigation returns to the country's map, then New Nordics.

Country-specific layout belongs in `src/components/GeoView/countryCompositionSE.ts` and `countryCompositionFI.ts`, `countryCompositionNO.ts`, `countryCompositionDK.ts` `countryCompositionIS.ts`, `countryCompositionEE.ts`, `countryCompositionLV.ts` and `countryCompositionLT.ts`. `CountryLogoMap.tsx` owns shared rendering. New country compositions should reuse that interaction and retain the dataset coordinates, with documented artwork sources. The integrated source follows the frozen design chapters: [Cleaner landing page](https://openalice.org/lab/cleaner-landing-page-2026-11-29/) and [Calmer death star](https://openalice.org/lab/calmer-death-star-2026-12-03/).

## Integration boundary and navigation contract

This is one self-contained integration against main, not a country-only change that assumes Calmer death star has already landed. The draft includes chapters 2–6: researcher modal/list, landing, country and discipline implementations together. No unmerged feature branch is a code prerequisite. The open issues remain review and acceptance boundaries; having prototype code here does not complete their acceptance criteria.

| Part | Code in this draft | Acceptance still tracked by |
| --- | --- | --- |
| Landing entry, rankings and period motion | Included | #25, #26, #27 |
| Country compositions | Sweden, Finland, Norway, Denmark, Iceland, Estonia, Latvia and Lithuania included | This integration draft |
| University entry and return | Included, contract below | This integration draft and #22 |
| Discipline roster/navigation, labels and focus | Calmer study implementation included | #22, #23, #24 |
| Researcher modal and inline list | Chapters 2–3 included; [parity and data boundaries](researcher-studies.md) | This integration draft; Topics fixture needs production data |
| Area and colour meaning | Existing calculation retained | #21, requires product decision |

In **Sketch**, clicking an institution's logo or its country-ranking row selects that institution and opens **Disciplines**, instead of the inherited **Axes** destination, where taxonomy coverage is available. The existing destination remains the fallback when the dataset has no taxonomy coverage. The university's parent button opens its own country's **geographic map**. The country's New Nordics button opens the **landing map**. Leaving a person selection for geography clears the selected person. Current retains the inherited comparison behaviour.

These navigation changes are part of the proposed product behaviour and must be reviewed with the composed maps. They are not an assumed prerequisite hidden outside the PR. Before merge, agree the production entry mode and remove or deliberately retain the comparison harness. Further countries can be added as separate commits in this draft; this does not make every country a prerequisite for accepting the first two.

Institution labels omit trailing parenthesized abbreviations throughout Sketch country rankings, university headings, navigation and researcher profiles. Canonical data/navigation keys remain unchanged; UiT retains its full name.

## Researcher modal and list

Chapters 2 and 3 are now connected through See details and the List view. Their complete interaction, source adaptations, data caveats and browser checks are documented in [Researcher studies](researcher-studies.md). Current keeps the inherited versions. The Topics example remains explicitly marked mock and needs verified source data before production acceptance.

## Verification

The integrated source passes TypeScript and production build. Lint exits successfully with existing application/study React hook, ref and effect warnings; the build retains the large-chunk warning.

Safari desktop checks completed:

- New Nordics → Finland → Aalto University → Faluke Aikebaier → close → Aalto → Finland → New Nordics.
- New Nordics → Sweden → KTH → A. V. Balatsky → Sweden → New Nordics, including parent navigation with a person card open.
- The selected face is white with a complete border/shadow, next to its profile card. Observed desaturation before zoom and a return frame with the shrinking face; closing restores colour and overview scale.
- Norway direct entry and New Nordics → Norway: all nine dataset institutions appear, with 833 people and 9,405 papers in the settled country panel/footer. No data or campus coordinates changed.
- Norway map → NTNU → A. Phongsatha → Norway with the profile still open; the profile and raised face clear on return. Norway Communication ranking → University of Oslo → Norway → New Nordics → Norway also checked.
- No selected person card survives the return to geography. The final landing panel and footer agree at 81,867 papers.

Denmark checks in the in-app browser: direct entry; map → Technical University of Denmark → A. Davidson → Denmark with the profile still open; Sensing ranking → University of Copenhagen → Denmark → New Nordics; clicking the Danish silhouette outside its marker reopens Denmark. All seven dataset institutions appear, with 2,184 people and 22,255 papers in the settled country panel/footer. Copenhagen Business School also opens Disciplines with its three-person roster. A fresh-load check reported no console errors. Denmark retains all source coordinates, including the shared Copenhagen/DTU/CBS anchor.

Denmark layout refinement: the wider silhouette is centred vertically rather than north-aligned. Roskilde and Copenhagen leaders no longer cross; CBS has clearance below the island. Domain and All domains selections reuse one leaderboard, with no height animation on its container. Ranking movement uses list-relative bounding rectangles and a 1.2-second ease for both domain and period changes. Safari screenshots captured Sensing rows between positions during Since 2022 → Since 1950 and then in their settled order. In-app checks covered Communication/All domains and both period directions with unchanged panel height.

Official primary colours are restored in DTU, Aarhus, Aalborg and CBS artwork and revealed on hover/focus. SDU and RUC retain black artwork. DTU red was visually checked in Safari and CBS blue in the in-app browser; colour sources are recorded alongside the assets.

![Denmark composition](images/denmark-journey.jpg)

![CBS hover colour and island clearance](images/denmark-cbs-hover.jpg)

Iceland checks in the in-app browser: direct entry; Reykjavík University logo opened with Enter → Anna Sitek → Iceland with the profile still open; All domains ranking → University of Iceland → Ágúst Kvaran → Iceland → New Nordics; clicking the Iceland silhouette reopened the composed map. Both source institutions appear, with 80 people and 1,170 distinct country papers. Since 2022 settles at 57 people and 350 country papers (institution rows: 320 and 44); returning to the full period restores 80/1,170. Both hover colour variants were visually checked: University of Iceland blue and Reykjavík red. No console errors were reported. The shared Reykjavík dataset coordinate is unchanged; two leaders connect it to the separate official homepage identities.

![Iceland composition](images/iceland-journey.jpg)

Estonia checks in the in-app browser: direct entry; TalTech logo via Enter → Andres Udal → Estonia with the profile still open; All domains ranking → University of Tartu → Aile Tamm → Estonia → New Nordics. A silhouette click outside the marker reopened Estonia. Both original hover colours were visually confirmed. The settled country panel/footer show 187 people and 1,560 papers, or 98 people and 350 papers since 2022 (institution rows: Tartu 283, TalTech 70). Returning to the full period restores 187/1,560. No console errors were reported. Source campus coordinates and data are unchanged.

![Estonia composition](images/estonia-journey.jpg)

Latvia checks in the in-app browser: direct entry; Riga Technical University logo via Enter → Andris Šutka → Latvia; All domains ranking → University of Latvia → A. Cēbers → Latvia, with person cards open during parent return. Both cards clear. New Nordics → Latvia via the country silhouette outside its marker also works. Computing/All domains and period changes were checked. Full-period totals are 188 people / 1,259 papers; since 2022 they are 121 / 354 (institution rows: Latvia 270, RTU 97). Returning to the full period restores the original totals. The original navy University of Latvia and green RTU identities appear on hover/focus. RTU uses its official 2026 logo package. No console errors were reported.

![Latvia composition](images/latvia-journey.jpg)

Lithuania checks in the in-app browser: direct entry; FTMC logo via Enter → Aistė Štaupienė → Lithuania; All domains ranking → Vilnius University → A. Acus → Lithuania; Kaunas University of Technology logo via Enter → Algirdas Lazauskas → Lithuania. Open person cards clear on parent return. New Nordics → Lithuania via its silhouette works. Sensing/All domains and period changes were checked. Full-period totals are 359 people / 2,518 papers; since 2022 they are 223 / 618 (Vilnius 395, FTMC 174, Kaunas 132). Returning to the full period restores the original totals. FTMC blue/cyan and Vilnius burgundy were visually checked on hover; the official KTU artwork is black. Current/Sketch switching retains the comparison. No console errors were reported.

![Lithuania composition](images/lithuania-journey.jpg)

All seven Baltic institutions retain their source coordinates and canonical data keys. Their composed leaders separate the nearby Riga and Vilnius institutions without crossing. Artwork sources and any explicit colour/caption adaptation are recorded alongside each country's assets.

Additional browser checks: Sweden silhouette click, northern Norway click far from its marker, country hover/focus highlight, and University of Oslo heading/navigation/profile labels without the parenthesized abbreviation.

The underlying corpus data files are unchanged; the researcher studies add their explicitly labelled author-topics fixture. Helper checks cover period-specific paper totals and missing-year fallback. These are navigation and settled-state checks, not precise animation timing measurements.

Country pie refinement: period changes now use the shared 1.2-second smoothstep interpolation of normalized sector proportions, replacing the abrupt 750ms ease-out. Latvia was checked with Computing selected in both period directions; sampled SVG paths show intermediate sector angles and the original full-period geometry is restored. The All domains ring has a one-second, single-turn accent on hover and keyboard focus; its hit area and selection behaviour are unchanged. Motion preferences suppress the sweep and sector interpolation. Hover/focus, ending at rest, and a clean fresh Iceland load were checked in the in-app browser.

## Remaining review

- Keyboard/touch equivalence, narrow viewports and reduced motion across the combined journey.
- Search-clearing/scrolling, sorting, rapid changes and full metadata dwell/cancellation checks in the integrated build.
- Area, colour and repeated-profile interpretation remains tracked in #21; this draft preserves the existing calculations. Country panel attribution and footer totals retain their existing differing populations/aggregation semantics.
- Institution identities include provisional visual treatments. Provenance and adaptations are recorded in `public/logo-study/sources.json` and `public/finland-logos/sources.json` and `public/norway-logos/sources.json` and `public/denmark-logos/sources.json` `public/iceland-logos/sources.json`, `public/estonia-logos/sources.json`, `public/latvia-logos/sources.json` and `public/lithuania-logos/sources.json`; the study does not establish additional logo reuse rights.
- Remove or adapt the study harness and review component duplication before production acceptance.

Related work: #22 (navigation), #23 (metadata), #24 (person focus), #25–27 (landing). This draft does not automatically close them. All eight current country routes are included; interaction refinements can continue on this branch while the PR remains open.

A normal `codex/*` branch does not deploy. The existing workflow deploys `main`, `publish/*` and tags, so a public runnable preview is a separate intentional step.
