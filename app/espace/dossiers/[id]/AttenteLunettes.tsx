// Dossier lentilles « En attente de facturation des lunettes » (lib/pec-mixte.ts) : la fiche le dit en tête, avec le
// dossier lunettes lié, ce qui débloquera la demande, et deux boutons : « Les lunettes sont facturées » (l'attente est
// levée, la demande lentilles part avec toutes les gardes d'une mission) et « Lever l'attente sans lancer ».
import Link from "next/link";
import { Glasses, Hourglass, LockOpen, Play } from "lucide-react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { attenteFacturationLunettes, libelleAttente, phraseDeblocage } from "@/lib/pec-mixte";
import { leverAttenteSansLancer, lunettesFacturees } from "./attente-lunettes-actions";
import "./attente-lunettes.css";

const I = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;
const jour = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
};

export function AttenteLunettes({ dossierId, attente, titreLunettes }: { dossierId: string; attente: unknown; titreLunettes?: string | null }) {
  const a = attenteFacturationLunettes(attente);
  if (!a) return null;
  const depuis = jour(a.depuis);
  return <section className="notice attention attente-lunettes" aria-label={libelleAttente(a)}>
    <Hourglass size={20} strokeWidth={1.75} aria-hidden />
    <div className="attente-lunettes-texte">
      <strong>{libelleAttente(a)}</strong>
      <span>{a.plateforme ? `Sur ${a.plateforme}, la` : "La"} demande de prise en charge des lentilles ne part qu’après {a.condition === "paiement" ? "le paiement" : "la facturation"} des lunettes{depuis ? ` (en attente depuis le ${depuis})` : ""}.</span>
      <span className="muted">{phraseDeblocage(a)}</span>
      {a.dossier_lunettes && <Link href={`/espace/dossiers/${a.dossier_lunettes}`} className="attente-lunettes-lien">
        <Glasses {...I} />Dossier lunettes{titreLunettes ? ` : ${titreLunettes}` : ""}</Link>}
    </div>
    <div className="attente-lunettes-boutons">
      <FormulaireActionProtegee action={lunettesFacturees.bind(null, dossierId)} libelle="Les lunettes sont facturées" attente="Lancement…"
        icone={<Play {...I} />} className="attente-lunettes-form" />
      <FormulaireActionProtegee action={leverAttenteSansLancer.bind(null, dossierId)} libelle="Lever l’attente sans lancer" attente="Enregistrement…"
        icone={<LockOpen {...I} />} className="attente-lunettes-form" bouton="btn secondaire" />
    </div>
  </section>;
}
