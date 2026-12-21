/**
 * The cover of a MYHitch Lens Business magazine issue: an A4 page with the issue's title and month, and (inside
 * the reader) the companies in it. Lens draws it; companies only design their own pages.
 */
export function BusinessCover({ title, label, companies }: { title: string; label: string; companies: number | string[] }) {
  const names = Array.isArray(companies) ? companies : null;
  const count = Array.isArray(companies) ? companies.length : companies;
  return (
    <div
      className="relative flex w-full flex-col justify-between overflow-hidden text-white"
      style={{ aspectRatio: "794 / 1123", background: "linear-gradient(160deg, #0f1b3d 0%, #13306b 55%, #1fa2d6 130%)", containerType: "inline-size" }}
    >
      <div style={{ padding: "8cqw 8cqw 0" }}>
        <p style={{ fontSize: "2.6cqw", letterSpacing: "0.3em", textTransform: "uppercase", opacity: 0.8 }}>MYHitch Lens</p>
        <p style={{ fontFamily: "var(--font-site-display), Georgia, serif", fontSize: "15cqw", fontWeight: 700, lineHeight: 0.95, marginTop: "2cqw" }}>Business</p>
        <p style={{ fontSize: "3.2cqw", marginTop: "3cqw", opacity: 0.9 }}>{label}</p>
      </div>
      <div style={{ padding: "0 8cqw 8cqw" }}>
        <p style={{ fontFamily: "var(--font-site-display), Georgia, serif", fontSize: "6cqw", fontWeight: 700, lineHeight: 1.15 }}>{title}</p>
        {names ? (
          <ul style={{ marginTop: "4cqw", fontSize: "2.8cqw", lineHeight: 1.6, opacity: 0.9, columns: names.length > 8 ? 2 : 1 }}>
            {names.slice(0, 16).map((n, i) => (
              <li key={`${n}-${i}`}>{n}</li>
            ))}
            {names.length > 16 && <li>and {names.length - 16} more</li>}
          </ul>
        ) : (
          <p style={{ marginTop: "3cqw", fontSize: "3cqw", opacity: 0.85 }}>
            {count} {count === 1 ? "company" : "companies"} inside
          </p>
        )}
        <div style={{ marginTop: "5cqw", height: "0.6cqw", width: "18cqw", background: "#1fa2d6" }} />
      </div>
    </div>
  );
}
