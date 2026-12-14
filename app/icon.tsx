import { ImageResponse } from "next/og";

export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div style={{
        display: "flex",
        width: "100%",
        height: "100%",
        alignItems: "center",
        justifyContent: "center",
        background: "#050b09",
        borderRadius: 112,
        border: "20px solid #20d9a0",
        color: "#20d9a0",
        fontFamily: "Arial, sans-serif",
        fontSize: 390,
        fontWeight: 900,
        lineHeight: 1,
        letterSpacing: -28,
        paddingBottom: 34,
        paddingRight: 18,
      }}>P</div>
    ),
    size,
  );
}
