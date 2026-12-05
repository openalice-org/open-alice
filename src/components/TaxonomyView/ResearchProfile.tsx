import type { TaxPerson } from "../../types";
import { assignedDepth } from "../../lib/taxonomy";
import { domainProbsOf } from "../../lib/mosaic";
import { DOMAIN_COLORS } from "../../lib/ternary";

/** Classification and output counts are different measures. */
export default function ResearchProfile({ person }: { person: TaxPerson }) {
  const path = person.tax_path.slice(0, assignedDepth(person));
  const probs = domainProbsOf(person);
  const keys = ["computing", "communication", "sensing", "other"] as const;
  const total = keys.reduce((sum, key) => sum + Math.max(0, probs[key] || 0), 0);
  return <section className="tax-person-profile" aria-label="Research profile">
    <dl>{path.map((name, i) => <div key={i}>
      <dt>{["Field", "Subfield", "Topic"][i]}</dt><dd>{name}</dd>
    </div>)}</dl>
    <p className="tax-profile-caption">Domain classification</p>
    {total > 0 ? <>
      <div className="tax-profile-bar" aria-hidden="true">{keys.map(key => <span key={key}
        style={{ flex: Math.max(0, probs[key] || 0) / total, background: key === "other" ? "#aaa" : DOMAIN_COLORS[key] }} />)}</div>
      <div className="tax-profile-scores">{keys.map(key => <span key={key}>
        {key === "computing" ? "Computing" : key === "communication" ? "Communication" : key === "sensing" ? "Sensing" : "Other"}
        <b>{Math.round(Math.max(0, probs[key] || 0) / total * 100)}%</b>
      </span>)}</div>
      <p className="tax-profile-note">Classification scores, not publication counts.</p>
    </> : <p className="tax-profile-note">No domain classification available.</p>}
    <p className="tax-profile-map-note">The highlighted block locates this profile. Small tiles are not individual papers.</p>
  </section>;
}
