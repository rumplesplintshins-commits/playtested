import { ImageResponse } from "next/og";

export const alt = "Playtested - Indie Game Playtesting & Feedback";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "58px 72px",
          background: "radial-gradient(ellipse at 78% 12%, #064e3b 0%, #071b17 34%, #050b0a 75%)",
          color: "#f4fff9",
          fontFamily: "Arial, sans-serif",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div style={{ position: "absolute", right: -110, top: -210, width: 620, height: 620, border: "2px solid rgba(16,185,129,.24)", borderRadius: 310, display: "flex" }} />
        <div style={{ position: "absolute", right: -10, top: -110, width: 420, height: 420, border: "2px solid rgba(16,185,129,.16)", borderRadius: 210, display: "flex" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 18, zIndex: 1 }}>
          <div style={{ width: 66, height: 66, borderRadius: 18, background: "linear-gradient(145deg,#22c55e,#059669)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 38px rgba(16,185,129,.35)" }}>
            <svg width="46" height="46" viewBox="0 0 48 48" fill="none">
              <path d="M8 17h8l4-5h8l4 5h8a4 4 0 0 1 4 4v13a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V21a4 4 0 0 1 4-4Z" stroke="#03130e" strokeWidth="3" strokeLinejoin="round"/>
              <path d="m17 26 5 5 11-12" stroke="#03130e" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: 5, color: "#b8f7d5" }}>PLAYTESTED</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18, zIndex: 1, maxWidth: 900 }}>
          <div style={{ fontSize: 68, lineHeight: 1.02, fontWeight: 800, letterSpacing: -2 }}>
            Discover. Play.
            <span style={{ color: "#34d399" }}> Give feedback.</span>
          </div>
          <div style={{ fontSize: 29, color: "#d1e7dc", lineHeight: 1.3 }}>
            The home of indie game playtesting.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid rgba(52,211,153,.35)", paddingTop: 22, zIndex: 1 }}>
          <div style={{ display: "flex", gap: 14, alignItems: "center", fontSize: 20, color: "#a7c8b7" }}>
            <span style={{ color: "#34d399", fontSize: 26 }}>●</span>
            Indie games · Real players · Useful feedback
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: "#34d399" }}>playtested.co.uk</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
