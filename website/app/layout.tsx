import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://drink2.co"),
  title: "DRINK2 — The night is on!",
  description: "Bring your people in, keep the drinks flowing, and save the best bits of the night with DRINK2.",
  icons: { icon: [{ url: "/drink2-logo.png", type: "image/png", sizes: "512x512" }], shortcut: "/drink2-logo.png", apple: "/drink2-logo.png" },
  openGraph: {
    title: "DRINK2 — The night is on!",
    description: "Your people. Their drinks. All the good bits.",
    url: "https://drink2.co",
    siteName: "DRINK2",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "DRINK2 — The night, together" }],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "DRINK2 — The night is on!",
    description: "Your people. Their drinks. All the good bits.",
    images: ["/og.png"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
