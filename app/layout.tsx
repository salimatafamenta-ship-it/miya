import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Miya",
  description: "L’assistante administrative des opticiens",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
