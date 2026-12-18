import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kervan: KOBİ'ler için taşınabilir ticari itibar",
  description:
    "Escrow'lu sınır ötesi ticaret, AI belge kontrolü ve Stellar üzerinde zincir üstü ticari itibar.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
