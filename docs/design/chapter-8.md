# Chapter 8 — Coherent Chrome

Draft integration candidate, 11 December 2026. Based on `86278492c055ffa1792e25b6425e968584fb39f2`.

## Navigation and panels

The geographic hierarchy stays consistent across graphical views: New Nordics,
country, university, researcher. Domain choices change the representation, not
that hierarchy. Selecting a university from Geo opens Disciplines.

A shared panel frame survives view changes. Its heading and geographic roster
use the same typography and sorting controls. Countries and universities start
with People order; researchers start with A–Z. Graphical view changes preserve
the selected sort. Geo adds a compact domain pie above the roster. Country
panels grow to fit their universities when the viewport permits, moving upward
before falling back to internal scrolling.

The footer picker owns navigation to a parent scope. Panel back links are
removed. The picker remains available in the expanded List view. Minimized
panels show the scope name without the year. Scope headings push the old name
aside when navigation changes the institution, including collaborator navigation.

The view menu contains accessible, icon-only choices in this order: Geo,
Disciplines, Axes, Domains, List. It has no heading or hover tooltips. Redundant
Emphasis, Universities and Geo bubble-size controls are removed.

## Representation follows scope

| Scope | Axes | Domains |
| --- | --- | --- |
| New Nordics or country | Box plots | Density |
| University | Person nodes | Person nodes |

Boxes and Density are no longer separate user choices. Hovering or focusing a
box exposes an orientation control; Enter or Space also activates it. Entering
the broad Axes view or Domains folds an expanded panel with an animation. Users
can reopen it, and changing a filter does not fold it again.

At university scope, Domains has a **Group by primary domain** checkbox.
Unchecked, position and blended colour show domain proportions in the triangle.
Checked, nodes gather by primary domain; the triangle fades out and domain names
move to their groups. Stripes retain the existing treatment of near ties. Turning
the option off restores the triangle and corner labels.

## Patent holders

**Patent holders** is a checkbox under the cog in Axes and Domains, off on a
fresh opening. Entering Domains also resets it to off. It filters the graphical
roster and the represented population, including box statistics and density.
The footer carries the holder and patent counts. List, Geo and Disciplines do
not apply this scatter-view filter.

Filtering keeps the full-cohort coordinate frame. Non-holder nodes fade before
patent satellites move outward from their people. Reversing the filter retracts
the satellites before the other people return. Box geometry, panel height and
roster row positions interpolate rather than jump. Reduced-motion handling is
included; complete assistive-technology and browser coverage remains to be done.

### Data limitation — unresolved

The current export contains 9,164 researchers, including 624 with nonzero patent
counts, but no individual patent arrays. Summing those counts gives 3,084; this
is not a verified count of distinct patents across researchers. The fallback
satellites represent those counts, not recovered patent records.

Older exports at `f7c11a1` and `7b163db` contain 5,241 researcher-record
associations and 4,426 distinct EPO identifiers for 1,043 researchers. Their
exported years are all zero. The replacement at `4980e70` drops the arrays.
Matching the older records to the current holders leaves 37 unmatched, so the
older export cannot safely be copied into the current dataset.

The time picker currently filters the researcher cohort by activity. It does
**not** filter patent application dates. The pipeline's date mapping uses
publication-reference dates, not a verified application-date field. Restoring
current patent records and verifying date semantics require data-pipeline work;
this chapter does not change any data files or claim that work is complete.

## Interaction continuity

Node inspection reveals the corresponding roster row; inspecting a roster row
highlights its node without scrolling the list. Person cards choose the left
side when needed to avoid the scope panel. Overlapping foreground surfaces
soften the panel underneath.

Discipline fields use the dynamic field layout and interruptible morphs. The
splinter overlay has a real opacity fade after its hover dwell. Researcher
details preserve the restored exploration interactions and the publication
squares on the raised face.

## Integration scope

The candidate includes the researcher exploration implementation carried forward
from earlier sketches, as well as chapter 8 panel and control changes. App imports
now use `ResearcherStudy`; the previous components remain in the tree. Review
behavioural parity and consolidate the duplicate implementation before merge.
The raised publication squares are intentional and retained. A future combined
Axes/Domains canvas is outside this chapter.

## Review evidence and remaining work

- Production build and TypeScript checking pass; the bundle-size warning remains.
- Repository lint completes without errors, with React hooks and fast-refresh
  warnings in both existing and added code. This is not a warning-free change.
- Dynamic-field checks pass across 14 profiles, including selection and
  interrupted interpolation checks.
- Scope-group checks pass across 48 country/view/period cases. These cover the
  grouping helper, not the complete new box/density UI.
- Local product smoke checks confirm geographic navigation, university entry
  into Disciplines, Domains panel minimization, unchecked patent default,
  primary-domain grouping with intermediate triangle opacity and final opacity
  zero, a filtered roster, scope retention in List, and researcher details.
- Expanded List still has an independent column sort, defaulting to Papers in
  corpus descending. It does not inherit graphical roster sorting; reconcile
  this with the intended continuity before merge.
- A longer Domains/filter/List/Axes/person-detail sequence emitted one React
  maximum-update-depth warning. A fresh-load Axes/person-detail repeat did not
  reproduce it. This remains an investigation item before merge readiness.
- Complete rapid-switch regression, narrow/touch layouts, Safari, reduced-motion
  visual review, and paper selection/return navigation remain review tasks.

This draft records the reviewed design and known integration gaps. It is not yet merge-ready.
