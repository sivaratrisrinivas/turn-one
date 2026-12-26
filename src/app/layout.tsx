import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Turn One — Daily 8-Second Turn-1 Racing Puzzle",
  description:
    "Six live attempts to weave from P16 to P1 through a deterministic 16-car Turn-1 pileup.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
