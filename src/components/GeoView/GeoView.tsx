import { useEffect, useRef } from "react";
import { useAppState } from "../../state/AppState";
import { useStudyView } from "../../useStudyView";
import { NORDICS_SCOPE } from "../../lib/institutions";
import type { Person, PaperCounts } from "../../types";
import CountryGeoView from "./CountryGeoView";
import CleanerLandingView from "./CleanerLandingView";
import { useCountryJourney } from "./useCountryJourney";

let geographyVisited = false;

/** One journey joins the landing sketch to the shared country compositions. */
export default function GeoView(props: { people: Person[]; paperCounts: PaperCounts | null }) {
  const { state } = useAppState();
  const sketch = useStudyView();
  const landing = sketch && state.scope === NORDICS_SCOPE;
  const root = useRef<HTMLDivElement>(null);
  const initialLanding = useRef(landing && !geographyVisited);
  // Returning from a country must not replay the landing demonstration.
  useEffect(() => { initialLanding.current = false; geographyVisited = true; }, []);
  useCountryJourney(root, state.scope.startsWith("country:") ? state.scope.slice(8) : "all", sketch);
  return <div ref={root} style={{ display: "contents" }}>
    {landing ? <CleanerLandingView {...props} playArrival={initialLanding.current} /> : <CountryGeoView {...props} />}
  </div>;
}
