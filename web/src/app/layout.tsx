import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Clearport: trade with strangers, carry your reputation",
  description:
    "Milestone escrow for cross-border SME trade on Stellar, with AI document checks and an on-chain trade reputation.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
