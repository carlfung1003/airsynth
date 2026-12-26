import type { Metadata, Viewport } from "next";
import { Geist_Mono, Instrument_Sans } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

// Instrument Sans for everything you read; its width axis lets the HUD run
// slightly condensed. Geist Mono for numbers, keys and note names, so
// counters and tempo readouts hold still.
const ui = Instrument_Sans({
  variable: "--font-ui",
  subsets: ["latin"],
  axes: ["wdth"],
});

const mono = Geist_Mono({
  variable: "--font-code",
  subsets: ["latin"],
});

const description =
  "An instrument you play in the air. Your right hand points at a chord, your left hand picks how it plays, and the setlist gives you songs to sing along to.";

export const metadata: Metadata = {
  title: "AirSynth",
  description,
  metadataBase: new URL("https://airsynth.carlfung.dev"),
  openGraph: {
    title: "AirSynth",
    description,
    images: [{ url: "/art/og.jpg", width: 1200, height: 630 }],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "AirSynth",
    description,
    images: ["/art/og.jpg"],
  },
  icons: { icon: "/icon.svg" },
  appleWebApp: { capable: true, title: "AirSynth", statusBarStyle: "default" },
};

// Mobile Safari (KAN-219): viewport-fit=cover exposes env(safe-area-inset-*).
// Pinch zoom stays on; double-tap zoom is handled with touch-action in CSS.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f1f2ef" },
    { media: "(prefers-color-scheme: dark)", color: "#121412" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${ui.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
