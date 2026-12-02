import type { Metadata } from "next";
import { Mesure } from "@/components/site/Mesure";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: "Miya",
  description: "L’assistante administrative des opticiens",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        {children}
        <Mesure />
      </body>
    </html>
  );
}
