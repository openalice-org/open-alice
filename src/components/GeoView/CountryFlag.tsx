/** Compact, consistently sized country flag; the adjacent name is the label. */
export default function CountryFlag({ country }: { country: string }) {
  const crosses: Record<string, [string, string, string?]> = {
    DK: ["#c8102e", "#fff"],
    SE: ["#006aa7", "#fecc00"],
    FI: ["#fff", "#003580"],
    NO: ["#ba0c2f", "#fff", "#00205b"],
    IS: ["#02529c", "#fff", "#dc1e35"],
  };
  const stripes: Record<string, string[]> = {
    EE: ["#4891d9", "#161616", "#fff"],
    LT: ["#fdb913", "#006a44", "#c1272d"],
    LV: ["#9e1b34", "#fff", "#9e1b34"],
  };
  const cross = crosses[country];
  const positions = country === "LV" ? [0, 6.4, 9.6, 16] : [0, 16 / 3, 32 / 3, 16];
  return (
    <svg className="aid-flag" viewBox="0 0 24 16" aria-hidden="true" focusable="false">
      {cross ? (
        <>
          <path fill={cross[0]} d="M0 0h24v16H0z" />
          <path fill={cross[1]} d="M7 0h4v16H7zM0 6h24v4H0z" />
          {cross[2] && <path fill={cross[2]} d="M8 0h2v16H8zM0 7h24v2H0z" />}
        </>
      ) : (
        (stripes[country] ?? []).map((color, i) => (
          <rect key={i} fill={color} x="0" y={positions[i]} width="24" height={positions[i + 1]! - positions[i]!} />
        ))
      )}
    </svg>
  );
}
