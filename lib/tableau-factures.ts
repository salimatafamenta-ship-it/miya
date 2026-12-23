// Carte « En attente de paiement » du tableau de bord : aucun paiement n'est attendu avant le dépôt de la facture.
// Une facture « envoi à faire » (pas encore déposée sur la plateforme, ou pas encore envoyée) n'est ni en attente de
// paiement ni en retard ; celles à déposer par l'opticien (liste « À facturer sur les plateformes ») sont comptées à
// part, sur la même carte. Fonctions pures, testées dans tests/classement-portail.test.ts.
import { plateformeAFacturer } from "./facture-logiciel";
import { partMutuelleFacture } from "./accord-facture";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

type FactureTableau = { statut: string; montant_ttc?: unknown; montant_paye?: unknown; part_mutuelle?: unknown; details?: unknown };

/** Ce que la carte montre à part : le nombre de factures à déposer, la somme des parts mutuelle connues, et combien n'en ont pas. */
export type ADeposer = { nombre: number; montant: number; sansMontant: number };

/** Les factures « en attente de paiement » (déposées ou envoyées, ou d'avant ce réglage) et celles à déposer par l'opticien. */
export function facturesDuTableau<T extends FactureTableau>(factures: readonly T[]): { attente: T[]; aDeposer: ADeposer } {
  const attente = factures.filter((f) => objet(f.details).envoi_mutuelle !== "a_faire");
  const aDeposer: ADeposer = { nombre: 0, montant: 0, sansMontant: 0 };
  for (const f of factures) {
    if (!plateformeAFacturer({ statut: f.statut, details: f.details })) continue;
    aDeposer.nombre++;
    const part = partMutuelleFacture(f);
    if (part == null) aDeposer.sansMontant++;
    else aDeposer.montant = Math.round((aDeposer.montant + part) * 100) / 100;
  }
  return { attente, aDeposer };
}

const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

/** « À déposer sur les plateformes : 3 factures · 412,50 € » (et le nombre sans montant connu, s'il y en a). */
export function texteADeposer(a: ADeposer): string {
  const n = `${a.nombre} facture${a.nombre > 1 ? "s" : ""}`;
  const montant = a.nombre > a.sansMontant ? ` · ${euros(a.montant)}` : "";
  const reste = a.sansMontant ? ` (${a.sansMontant} montant${a.sansMontant > 1 ? "s" : ""} à vérifier)` : "";
  return `À déposer sur les plateformes : ${n}${montant}${reste}`;
}
