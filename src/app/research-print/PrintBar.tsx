"use client";

/** The bar above a printable page: print / save as PDF and close. Hidden when printing. */
export function PrintBar({ label = "Print / Save as PDF" }: { label?: string }) {
  return (
    <div className="no-print" style={{ position: "sticky", top: 0, zIndex: 10, display: "flex", gap: 8, justifyContent: "center", padding: "10px", background: "#0f172a" }}>
      <button type="button" onClick={() => window.print()} style={{ background: "#2563eb", color: "#fff", border: 0, borderRadius: 8, padding: "8px 16px", fontWeight: 600, cursor: "pointer" }}>
        {label}
      </button>
      <button type="button" onClick={() => window.close()} style={{ background: "transparent", color: "#e2e8f0", border: "1px solid #475569", borderRadius: 8, padding: "8px 16px", cursor: "pointer" }}>
        Close
      </button>
    </div>
  );
}
