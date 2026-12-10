import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://drink2.co"),
  title: "drink2 — The night, together.",
  description: "Invite your people, keep the drinks flowing and hold on to the best moments. One app for the whole night.",
  icons: { icon: [{ url: "/drink2-logo.png", type: "image/png", sizes: "512x512" }], shortcut: "/drink2-logo.png", apple: "/drink2-logo.png" },
  openGraph: {
    title: "drink2 — The night, together.",
    description: "Invite your people, keep the drinks flowing and hold on to the best moments.",
    url: "https://drink2.co",
    siteName: "drink2",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "drink2 — The night, together" }],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "drink2 — The night, together.",
    description: "Invite your people, keep the drinks flowing and hold on to the best moments.",
    images: ["/og.png"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
