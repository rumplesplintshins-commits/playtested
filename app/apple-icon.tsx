import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{
        display: "flex",
        width: "100%",
        height: "100%",
        alignItems: "center",
        justifyContent: "center",
        background: "#050b09",
        borderRadius: 40,
        border: "8px solid #20d9a0",
        color: "#20d9a0",
        fontFamily: "Arial, sans-serif",
        fontSize: 138,
        fontWeight: 900,
        lineHeight: 1,
        letterSpacing: -10,
        paddingBottom: 12,
        paddingRight: 5,
      }}>P</div>
    ),
    size,
  );
}
