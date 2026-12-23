"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

const plat = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").toLowerCase();
export type Entree = { titre: string; detail: string; href: string; mots: string };

/** Cherche dans les écrans et dans chaque réglage. Sans recherche : les demandes les plus courantes. */
export function RechercheGuide({ courantes, entrees }: { courantes: Entree[]; entrees: Entree[] }) {
  const [q, setQ] = useState("");
  const mots = plat(q).split(/\s+/).filter((m) => m.length > 1);
  const trouvees = mots.length ? [...courantes, ...entrees].map((e) => {
    const t = plat(e.titre), tout = `${t} ${plat(e.detail)} ${plat(e.mots)}`;
    return { e, note: mots.every((m) => tout.includes(m)) ? 1 + mots.filter((m) => t.includes(m)).length : 0 };
  }).filter((x) => x.note).sort((a, b) => b.note - a.note).slice(0, 25).map((x) => x.e) : courantes;
  return (
    <section aria-labelledby="guide-je-veux">
      <h2 id="guide-je-veux">Je veux…</h2>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un écran ou un réglage : facture, délai, mot de passe…" aria-label="Chercher dans le guide" />
      <p className="guide-gris" role="status">{mots.length ? `${trouvees.length} résultat${trouvees.length > 1 ? "s" : ""}` : "Les demandes les plus courantes"}</p>
      {trouvees.length > 0 ? <ul className="guide-rangs">{trouvees.map((e, i) => <li key={i}><Link href={e.href}><strong>{e.titre}</strong><span>{e.detail}</span></Link></li>)}</ul>
        : <p>Rien trouvé. Essayez un mot plus court.</p>}
    </section>
  );
}

/** Premiers pas : les cases restent cochées sur cet ordinateur. */
export function PremiersPas({ espace, pas }: { espace: string; pas: { id: string; texte: string; href: string }[] }) {
  const [faits, setFaits] = useState<string[]>([]);
  const cle = `miya-guide-pas-${espace}`;
  useEffect(() => { try { setFaits(JSON.parse(localStorage.getItem(cle) ?? "[]")); } catch { /* rien de gardé */ } }, [cle]);
  const cocher = (id: string) => {
    const l = faits.includes(id) ? faits.filter((x) => x !== id) : [...faits, id];
    setFaits(l); try { localStorage.setItem(cle, JSON.stringify(l)); } catch { /* navigation privée */ }
  };
  const n = pas.filter((p) => faits.includes(p.id)).length;
  return (
    <section aria-labelledby="guide-pas">
      <h2 id="guide-pas">Vos premiers pas</h2>
      <p className="guide-gris">{n} sur {pas.length}. Cochez au fur et à mesure.</p>
      <div className="guide-jauge" aria-hidden><i style={{ width: `${(n / pas.length) * 100}%` }} /></div>
      <ul className="guide-pas">{pas.map((p) => <li key={p.id}><label><input type="checkbox" checked={faits.includes(p.id)} onChange={() => cocher(p.id)} aria-label={`Fait : ${p.texte}`} /><Link href={p.href}>{p.texte}</Link></label></li>)}</ul>
    </section>
  );
}
