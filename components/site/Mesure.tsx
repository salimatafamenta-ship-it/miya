"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { consentement, enregistrerConsentement, memoriserUtm } from "@/lib/site/mesure";

const META = process.env.NEXT_PUBLIC_META_PIXEL_ID;
const GOOGLE = process.env.NEXT_PUBLIC_GOOGLE_TAG_ID;

function charger(src: string) {
  const s = document.createElement("script");
  s.async = true; s.src = src;
  document.head.appendChild(s);
}

/** Charge le pixel Meta et la balise Google, uniquement après accord du visiteur. */
function chargerOutils() {
  const w = window as unknown as Record<string, unknown>;
  if (META && !w.fbq) {
    const fbq = function (...a: unknown[]) {
      const f = fbq as unknown as { callMethod?: (...x: unknown[]) => void; queue: unknown[] };
      if (f.callMethod) f.callMethod(...a); else f.queue.push(a);
    } as unknown as { queue: unknown[]; loaded: boolean; version: string; push: unknown };
    fbq.queue = []; fbq.loaded = true; fbq.version = "2.0"; fbq.push = fbq;
    w.fbq = w._fbq = fbq;
    charger("https://connect.facebook.net/en_US/fbevents.js");
    (w.fbq as (...a: unknown[]) => void)("init", META);
    (w.fbq as (...a: unknown[]) => void)("track", "PageView");
  }
  if (GOOGLE && !w.gtag) {
    w.dataLayer = (w.dataLayer as unknown[]) ?? [];
    w.gtag = function () { (w.dataLayer as unknown[]).push(arguments); }; // eslint-disable-line prefer-rest-params
    charger(`https://www.googletagmanager.com/gtag/js?id=${GOOGLE}`);
    (w.gtag as (...a: unknown[]) => void)("js", new Date());
    (w.gtag as (...a: unknown[]) => void)("config", GOOGLE);
  }
}

/** Bandeau cookies (accepter / refuser, même poids) + mémorisation de la pub d'origine. */
export function Mesure() {
  const [visible, setVisible] = useState(false);
  // Uniquement sur le site public : jamais dans les espaces opticien et créateur
  const prive = usePathname().startsWith("/espace");

  useEffect(() => {
    memoriserUtm();
    if (prive || (!META && !GOOGLE)) return; // espace privé ou aucun outil de pub configuré
    const c = consentement();
    if (c === "oui") chargerOutils();
    else if (c === null) setVisible(true);
  }, [prive]);

  if (!visible || prive) return null;
  const choisir = (v: "oui" | "non") => {
    enregistrerConsentement(v);
    if (v === "oui") chargerOutils();
    setVisible(false);
  };
  return (
    <div className="site-cookies" role="dialog" aria-label="Cookies">
      <p>
        Nous utilisons des cookies pour mesurer l'efficacité de nos publicités. Vous pouvez les accepter ou les refuser.{" "}
        <Link href="/confidentialite">En savoir plus</Link>
      </p>
      <div className="row">
        <button className="secondary petit" onClick={() => choisir("non")}>Refuser</button>
        <button className="secondary petit" onClick={() => choisir("oui")}>Accepter</button>
      </div>
    </div>
  );
}
