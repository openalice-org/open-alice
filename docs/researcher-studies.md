# Researcher modal and list — chapters 2 and 3

This draft now integrates the 28 November modal study and its 29 November list continuation into Sketch. Chapter 1 is superseded, not unfinished integration work. Chapters 4–6 remain connected through the landing, country maps and discipline wheel. The frozen design references are [chapter 2](https://openalice.org/lab/#researcher-view-2026-11-28) and [chapter 3](https://openalice.org/lab/#researcher-list-2026-11-29).

The 29 November source includes the modal study plus inline expansion, shared paper-hover context, collaborator links and return history. `src/components/ResearcherStudy/` contains that implementation; `src/lib/researcherStudy/` contains its layout, camera, annual-highlight, display-name and history helpers. Current retains its original components. Study classes and keyframes are namespaced to prevent either design from overriding the other.

The imported source was checked byte-for-byte against all 24 relevant component/helper/fixture files in the published [29 November v3 archive](https://github.com/openalice-org/inner-workings/releases/tag/lab-2026-11-29-researcher-list). Archive: `openalice-researcher-list-2026-11-29-v3.zip`; SHA-256: `e0e2e56b53227a486a5753a9b0fcb8f34e151a89eca68e365b55fe80be294e25`. The adaptations below are applied on top of that source, including replacing its Topics fixture with the existing application JSON.

## Included behaviour

| Area | Integrated from the sketches |
| --- | --- |
| Paper geometry | Source UMAP positions, equal-sized paper icons, origin fixed at the first publication year; camera fitting and limited tilt |
| Arrival | Tree grows from the first-year root, ground reveal, introductory year-handle movement and gentle rotation; user input takes over |
| Controls | Compact settings button with Colour by domain and Show trajectory; quiet default colours and a delayed domain legend |
| Trajectory | One most-cited paper per year, stable work-ID tie-breaks and zero-citation years retained; animated growth and node emphasis |
| Paper exploration | Anchored animated paper cards, selected outline, clickable yearly path segments, other papers remain selectable; Escape dismisses a card before the explorer |
| Year filter | Shared keyboard/pointer range controls and histogram; year hover emphasizes corresponding papers without changing the filter |
| Reading choices | Most cited, Most recent, Top collaborators and Topics in the compact heading; stable reading area and cascading entries |
| Paper lists | Five deduplicated titles, source ranking/tie-breaks, independent of the tree's year window; title hover/focus emphasizes the mapped paper; external DOI/OpenAlex links |
| Metrics | OpenAlex facts separated from Alice's interpretation and explanatory tooltips; current institution from the newer application remains available |
| Inline list | Full researcher view unfolds beneath its row; name stays in the row, no extra See details step; tree starts after expansion, wheel gestures scroll the list |
| List position | Selected name moves under sticky headings; collapse keeps its position; manual input interrupts auto-scroll; search/sort/page remain available |
| Collaborators | Separate Alex/Alice links, full-dataset membership check, uppercase-name display formatting, reserved link space, keyboard and touch treatment |
| Return history | Same-tab researcher links; each departure saves app scope, selected person, search, sort, page, reading choice and scroll; browser Back/Forward restores the entry |
| Layout and motion | Stacked narrow layout and the source reduced-motion behaviour |

## Integration adaptations

The standalone lab's preset `kers` search and preselected researcher are removed from normal list entry. Optional deep links are `?view=sketch&researcher=A5035932611&researcherView=list` and `?view=sketch&researcher=A5035932611&researcherView=popup`. Collaborator links retain the current deployment path and use these parameters instead of standalone `lab.html` routing. A linked researcher starts in the full list, with an empty search and the appropriate page; the originating entry is restored on Back.

The shared application supplies the complete researcher-ID set and collaboration data. Existing dataset schemas, FWCI fields and the Current implementation are preserved. Sketch institution labels continue omitting trailing abbreviations. The shared Current/Sketch control remains visible as part of the review harness.

## Data sources and boundaries

- **Topics uses the existing JSON export.** Both modal and inline views read `person.topics` from `public/data/people_viz.json`, matching Current, with the single `person.topic` as a fallback for older exports. The current export has 1–3 topic names for all 9,164 researchers, in source order. It supplies no per-topic counts, so the view shows names without inventing counts. The original sketch fixture and its loader have been removed; the OpenAlex profile link remains.
- Collaborators come from the existing corpus export, capped at eight tracked coauthors. They are not a complete career network. A collaborator does not highlight shared papers: per-paper coauthor IDs are not supplied.
- Per-paper records and summary counts can differ. The sketch's Kersti example has 112 distinct paper records and a summary of 111 corpus works. This integration does not invent or remove data to reconcile them.

## Verification in the integrated build

In-app browser checks on 5 December 2026:

- Direct modal and inline-list entries for Kersti render the new controls, paper map and compact reading selector without console errors.
- Colour and trajectory toggles, keyboard year-range change, five-title lists and Topics follow the integrated implementation.
- Clicked a paper to open its anchored details, then Escape cleared the card while retaining the modal. Clicked a trajectory segment to show the yearly-path explanation.
- Topics follow-up: Kersti’s modal shows all three exported topic names; Michael M. Probst’s inline view shows both exported names. Neither view shows mock labels or counts; the browser reports no console errors.
- Keyboard focus on a paper title visibly emphasizes its mapped icon.
- Kersti → Michael M. Probst → Jan Åke Lindgren, two Back steps and subsequent navigation restore the researcher and reading choice. A focused-link departure restored the exact scroll position (3261px). A `kers` search and Name sorting were restored after visiting a collaborator; the destination search was empty.
- Inline keyboard collapse/reopen works. Current switches back to the inherited table, then Sketch restores the study view.
- 720px-wide list spot-check shows the stacked layout; the viewport override was reset afterwards.
- Landing → Sweden → Uppsala → Kersti → See details opens the new modal; close → Uppsala → Sweden → landing retains the existing return route.

Production build and lint pass with existing application/study warnings. These checks do not constitute exhaustive Safari, touch, reduced-motion or assistive-technology acceptance. Review those before production release.

![Researcher modal](images/researcher-modal-journey.jpg)

![Researcher expanded in the list](images/researcher-list-journey.jpg)

![Topics from the existing JSON export](images/researcher-topics-json.jpg)
