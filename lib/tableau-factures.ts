// Carte « En attente de paiement » du tableau de bord : aucun paiement n'est attendu avant le dépôt de la facture.
// Une facture « envoi à faire » (pas encore déposée sur la plateforme, ou pas encore envoyée) n'est ni en attente de
// paiement ni en retard ; celles à déposer par l'opticien (liste « À facturer sur les plateformes ») et les autres pas
// encore envoyées sont comptées à part, sur la même carte (aucune n'est cachée). Fonctions pures, testées dans
// tests/classement-portail.test.ts.
import { plateformeAFacturer } from "./facture-logiciel";
import { partMutuelleFacture } from "./accord-facture";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

type FactureTableau = { statut: string; montant_ttc?: unknown; montant_paye?: unknown; part_mutuelle?: unknown; details?: unknown };

/** Ce que la carte montre à part : le nombre de factures à déposer, la somme des parts mutuelle connues, et combien n'en ont pas. */
export type ADeposer = { nombre: number; montant: number; sansMontant: number };
/** Les autres factures pas encore envoyées (envoi par Miya ou par e-mail) : leur nombre et ce qu'il en reste à encaisser. */
export type NonEnvoyees = { nombre: number; montant: number };

/** Les factures à déposer par l'opticien (liste « À facturer sur les plateformes ») parmi `factures`. */
export function compteADeposer(factures: readonly FactureTableau[]): ADeposer {
  const aDeposer: ADeposer = { nombre: 0, montant: 0, sansMontant: 0 };
  for (const f of factures) {
    if (!plateformeAFacturer({ statut: f.statut, details: f.details })) continue;
    aDeposer.nombre++;
    const part = partMutuelleFacture(f);
    if (part == null) aDeposer.sansMontant++;
    else aDeposer.montant = Math.round((aDeposer.montant + part) * 100) / 100;
  }
  return aDeposer;
}

/**
 * Les factures « en attente de paiement » (déposées ou envoyées, ou d'avant ce réglage), celles à déposer par
 * l'opticien et les autres pas encore envoyées (montrées à part : ni en attente de paiement, ni en retard).
 * `deposer` : les factures lues avec la condition de la liste « À facturer sur les plateformes » (même nombre que la
 * page, y compris une facture payée encore à déposer) ; absent, celles de `factures`.
 */
export function facturesDuTableau<T extends FactureTableau>(factures: readonly T[], deposer?: readonly FactureTableau[] | null): {
  attente: T[]; aDeposer: ADeposer; nonEnvoyees: NonEnvoyees;
} {
  const attente = factures.filter((f) => objet(f.details).envoi_mutuelle !== "a_faire");
  const nonEnvoyees: NonEnvoyees = { nombre: 0, montant: 0 };
  for (const f of factures) {
    if (objet(f.details).envoi_mutuelle !== "a_faire" || plateformeAFacturer({ statut: f.statut, details: f.details })) continue;
    nonEnvoyees.nombre++;
    const reste = Number(f.montant_ttc) - Number(f.montant_paye);
    if (Number.isFinite(reste)) nonEnvoyees.montant = Math.round((nonEnvoyees.montant + reste) * 100) / 100;
  }
  return { attente, aDeposer: compteADeposer(deposer ?? factures), nonEnvoyees };
}

const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

/** « À déposer sur les plateformes : 3 factures · 412,50 € » (et le nombre sans montant connu, s'il y en a). */
export function texteADeposer(a: ADeposer): string {
  const n = `${a.nombre} facture${a.nombre > 1 ? "s" : ""}`;
  const montant = a.nombre > a.sansMontant ? ` · ${euros(a.montant)}` : "";
  const reste = a.sansMontant ? ` (${a.sansMontant} montant${a.sansMontant > 1 ? "s" : ""} à vérifier)` : "";
  return `À déposer sur les plateformes : ${n}${montant}${reste}`;
}

/** « Pas encore envoyées : 2 factures · 300,00 € » (factures émises que rien ne dit envoyées, hors liste de l'opticien). */
export function texteNonEnvoyees(n: NonEnvoyees): string {
  const pl = n.nombre > 1 ? "s" : "";
  return `Pas encore envoyée${pl} : ${n.nombre} facture${pl} · ${euros(n.montant)}`;
}
