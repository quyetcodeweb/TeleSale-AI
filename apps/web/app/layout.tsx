import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import "@fontsource-variable/nunito-sans";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import "./field.css";
import "./atlas.css";
import "./marketing.css";
import "./capture.css";
import "./coach.css";
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#eef6ff",
};
export const metadata: Metadata = {
  title: "TeleSales AI",
  description: "Trợ lý kinh doanh cá nhân",
  robots: { index: false, follow: false },
  manifest: "/manifest.webmanifest",
  icons: { icon: "/signal.svg", apple: "/apple-touch-icon.png" },
  appleWebApp: {
    capable: true,
    title: "TeleSales AI",
    statusBarStyle: "default",
  },
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
