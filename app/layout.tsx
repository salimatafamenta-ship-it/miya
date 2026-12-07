import type { Metadata } from "next";
import { Mesure } from "@/components/site/Mesure";
import "@fontsource-variable/dm-sans";
import "./globals.css";
import "./refonte-site.css";
import "./stabilite-interface.css";
import "./ergonomie-travail.css";

// Avant l'affichage : thème choisi (clair/sombre, sinon celui du système) et barre latérale réduite
const PREFERENCES = `try{var d=document.documentElement,t=localStorage.getItem("miya-theme");if(t==="sombre")d.dataset.theme="dark";else if(t==="clair")d.dataset.theme="light";var b=localStorage.getItem("miya-barre");if(b==="reduite"||b==="masquee")d.dataset.barre=b}catch(e){}`;

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: "miya",
  description: "L’assistante administrative des opticiens",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFERENCES }} />
      </head>
      <body>
        {children}
        <Mesure />
      </body>
    </html>
  );
}
