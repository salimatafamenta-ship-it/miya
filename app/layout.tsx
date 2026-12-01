import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Optique Agents",
  description: "Agents IA spécialisés pour opticiens",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
