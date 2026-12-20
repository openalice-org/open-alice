# Follow the Money

[Lab diary · chapter 12](https://openalice.org/lab/follow-the-money-2026-12-20/) · 20 December 2026

Where did a grant go, and where did its papers come from? The two questions can have different answers. This draft adds funding to the Quantum map and a Projects view with an institutional treemap and a project timeline. It builds on [Deep Ontology](deep-ontology.md). The inherited Photonics and Nanofabrication examples remain simulated.

## Reproduce the comparison

Use Node.js 24 or newer. Run `npm ci`, then `npm run dev`. This branch opens the application directly. The diary has the frozen Current and Sketch comparison.

1. In Quantum, turn on Funding in Geo. Compare the contours with the patent layer. Open Projects from the view menu. The default treemap uses CORDIS. Select a subject on the colour bar, then switch between Funding, Papers and Citations.
2. Select Sweden, open the list and search for **The European PILOT**. Switch between CORDIS and Swecris. KTH receives €243,500 of a €14,999,962.51 EU consortium grant. It also administers a separate SEK 2,447,175 grant. The shared title and participant do not establish that the two awards funded the same paper.
3. Return to CORDIS and New Nordics. In the list, compare the GrapheneCore projects by calendar year and by time since project start. Expand a row and inspect a publication year. Longer follow-up gives earlier projects more time to accumulate citations.

## What the snapshot records

- The build retains 1,740 [CORDIS](https://cordis.europa.eu/projects) and 3,878 [Swecris](https://www.vr.se/english/swecris) project records. Linked only selects 1,002 European projects with a DOI in the Quantum corpus and 3,080 Swedish projects with an unambiguous ORCID match. Additional candidates are available separately. Coverage varies by funding programme. The publication files cover Horizon 2020 and Horizon Europe.
- Funding uses each organisation’s recorded EU contribution, preferring the net figure. A Swedish award is attributed to the administering organisation. Its own share is unknown. A grant counts once if its project overlaps the selected interval. Its payment schedule and the fraction spent on a particular subject are unknown. Euros and kronor stay separate.
- A regional partner qualifies a project for New Nordics. For papers and citations, the map uses the distinct in-scope institutions on the [OpenAlex](https://openalex.org/) byline. Divide a paper’s weight by its number of selected projects and then by its eligible institutions. Across 479 linked regional CORDIS projects, 2,646 of 2,726 distinct papers can be placed. The other 80 remain in the list.
- The publication-year filter selects a cohort. The treemap sums dated citations for those papers through 2026. Across the full CORDIS selection, 82 of 3,631 DOIs have no resolved citation record. For 120 of the 3,549 resolved records the annual sum differs from the recorded total.
- Project colours use linked papers for CORDIS and the profiles of distinct matched researchers for Swecris. The leading subject needs a unique share of at least 40% of the classified mix. Sensing subtopics use project text and can overlap. Treat these as estimates.
- Swecris project leads come from matching explicitly recorded principal investigators. An ORCID and a shared year cannot establish a grant acknowledgement. [Issue #42](https://github.com/openalice-org/open-alice/issues/42) asks how to test grant references against the Swedish records. The output measures stay unavailable for Swecris.
- The dated patent overlay uses a subset of earlier public WO publication records. Its 1,182 profile links represent 1,048 distinct documents. Publication year and a profile’s institution establish neither an ownership claim nor a historical employment relationship.

## Review and integration

The static snapshot drives the experiment. Inspect `src/funding/fundingData.ts`, `projectTimeline.ts` and `portfolioTree.ts` for the different counting rules. Project details are loaded from `public/data/funding/` on demand. A project ID selects a bucket using the first two hexadecimal digits of its SHA-256 digest. The public detail files retain displayed evidence and exact role matches. Raw extracts, candidate person mappings and registry identifiers for individual researchers are excluded.

Project links, domain shares, affiliations and citation records use a common sorted DOI index. Rebuild them together. Treat the DOI as the stable external key. Run `node --test tests/*.test.cjs`, `npm run lint` and `npm run build` before review.

Before integration, move snapshot generation into the versioned data pipeline, review record coverage and the fractional counting rule, split the initial funding payload and reconcile this branch with main. The inherited simulated collections also need validated replacements.
