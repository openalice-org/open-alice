# Chapter 10 — Blink of an Eye

18 December 2026. A working interaction proposal, handed over for integration and review.
[Interactive comparison and recording](https://openalice.org/lab/blink-of-an-eye-2026-12-18/).

## Review boundary

This change is stacked on PR #33, `claude/chapter-eight-navigation`, at
`b8923d9bee1b896a00e4393f50b5a5535e0a2f88`. It contains this chapter's delta,
not a reconciliation with the newer `main` layout. PR #33 remains a separate,
unmerged draft with its own known gaps.

The published lab snapshot preserves the full Current / Sketch comparison and
the recorded behaviour. The application PR starts directly in the application:
no comparison selector, frozen Current build, lab HTML, alternate variants or
lab-specific local-storage key. It retains the normal Geo entry point. Shared
control styling and icons live in `src/components/ViewControls/`.

## Interaction demonstrated

- Closing a metadata panel hides the whole card. Its heading no longer survives
  as a duplicate of the footer's geographic context.
- The card contracts towards the view control with a tapered closing animation;
  opening reverses the movement. A closed eye beneath the gear provides the
  return action. Hover/focus opens the eye while the gear fades. List has no eye,
  because there is no separate metadata panel to restore.
- Base views use a gear; researcher details use quieter sliders without the
  circle or shadow. When a modal is open, background controls are hidden and
  the background is inert. Inline List details retain their surrounding view.
- The base gear aligns with the top of the glasses control. A soft background
  clearing reduces interference from plotted nodes. Gear hover rotates slightly;
  it does not add a grey disk. New control actions use accessible names without
  visible tooltip labels.
- Contextual options stack vertically with a small pointer towards the gear.
  Population and display options have a divider, not visible group headings.
  Patent holders uses serif text; Labels uses sans-serif. Both use checkboxes.
- Patent holders is one selection across Geo, Disciplines, Axes, Domains and List.
  Geo bubbles, discipline geometry, panel values, List rows and the summary use
  the selected population. List returns to page one when the selection changes.
- Patents is available as a panel metric/sort alongside People, Papers and
  Citations. Geo's patent comparison omits the domain pie: patent records do not
  have the research-paper domain classification needed to draw that split.

## Implemented code and integration handoff

Use the code in this PR as the starting point for the integration. The recording
and frozen lab snapshot are references for checking the result.

1. Reconcile this delta and the relevant PR #33 components with the current
   `ScopePanel` architecture and your cleanup. Keep one panel owner, one shared
   researcher-selection path and one contextual-control implementation. Preserve
   the specified behaviour when adapting structure; document deliberate changes.
2. Carry the reusable pieces across: `ViewControls`, `Rail`, `PanelToggle`,
   `usePanelMinimization`, background/modal focus handling, and the shared filter
   and metric wiring. Consolidate the older and `ResearcherStudy` implementations
   rather than maintaining two competing production paths.
3. Resolve the patent-data contract below before treating these numbers as
   validated analytics. Decide the production labelling with the design owner.
   Verify the meaning of the inherited Citations metric as well: for the full
   period it is an h-index sum, not a count of citations.
4. Review the motion implementation for interruption and resizing. The sketch
   uses measured DOM rectangles and keyframes; the soft clearing is a background
   gradient, not per-node fading. Durations and these implementation choices are
   provisional. Preserve the visual relationship between panel and return action.
5. Finish rapid view/filter/period switching, open/close reversal, modal and
   inline detail navigation, focus restoration, keyboard-only, reduced-motion,
   touch and narrow-screen checks. The existing 640px minimum width is inherited.
   PR #33's intermittent maximum-update-depth report remains unresolved; this
   chapter's smoke checks do not establish that it has been fixed.

## Data limits — explicit sketch behaviour

The included export has per-person patent counts and no individual patent arrays.
The displayed 3,084 therefore sums reported counts; it is **not verified distinct
patents**. `patentSummary` deduplicates by `epo_id` when records exist, but its
fallback cannot identify co-inventions across researchers. No data export changes
in this PR. Restoring current patent records and usable dates belongs upstream.

The period picker selects researchers by activity. It does **not** filter patent
filing or publication years. Domains additionally requires domain-share data to
place a researcher. Filtered paper metrics fall back to sums over selected people;
full-population distinct counts cannot be reused for a filtered subset. These
sums may count a shared paper more than once. A distinct grouped metric can also
legitimately count one record in each group it touches.

## Validation and limits

- `npm run lint` and `npm run build` on the application branch; warnings remain
  for React hook/fast-refresh patterns and large chunks.
- `node --test tests/patent-selection.test.cjs`: current export, view coverage,
  shared patent-ID deduplication, empty populations and count fallback.
- The working sketch was exercised in Safari: Geo selection/bubbles/panel/summary,
  List filter retention and pagination reset, Disciplines geometry and panel,
  Patents sorting, panel hide/return, and modal control separation.
- Focused data checks on the sketch covered region, Sweden and Lund across all,
  last-ten and last-five-year selections, including an empty discipline scene.
- The extracted application branch is type/build/lint checked. It has not had a
  new full browser regression after removing the comparison shell. No claim of
  production readiness or complete browser/device coverage is made.

Publishing chapter 10 deploys only the diary and its frozen comparison. This
application PR remains draft; it is not merged or deployed to the live map.
