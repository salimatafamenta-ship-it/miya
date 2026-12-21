// Corbeille des dossiers clients : règles de sécurité (module pur, testé dans tests/corbeille.test.ts).
// Un dossier ne part pas à la corbeille tant qu'une mission du robot le concerne ; une prise en charge déjà
// envoyée, une facture émise ou une facture préparée par Miya demande une seconde confirmation, en les nommant.

/** Missions terminées : tout autre statut veut dire que le robot travaille, attend ou peut reprendre. */
export const MISSIONS_FINIES = ["terminee", "echec", "annulee"];
/** Prises en charge déjà parties chez l'organisme. */
export const PEC_ENGAGEES = ["envoyee", "accordee", "refusee", "annulation_demandee"];
/** Factures sans conséquence (jamais émises ou annulées). */
export const FACTURES_SANS_EFFET = ["brouillon", "annulee"];

export type ContenuDossier = {
  missions: { statut: string }[];
  pecs: { statut: string | null; numero_pec?: string | null }[];
  factures: { statut: string | null }[];
};

export type Verdict = { bloque: string | null; avertissements: string[] };

const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

/** Peut-on mettre ce dossier (et ses sous-dossiers) à la corbeille, ou le supprimer définitivement ? */
export function verifierSuppression(c: ContenuDossier): Verdict {
  const actives = c.missions.filter((m) => !MISSIONS_FINIES.includes(m.statut)).length;
  const bloque = actives
    ? `${pluriel(actives, "mission du robot est", "missions du robot sont")} en cours ou en attente sur ce dossier. Arrêtez-les ou attendez leur fin, puis recommencez.`
    : null;
  const avertissements: string[] = [];
  const pecs = c.pecs.filter((p) => PEC_ENGAGEES.includes(p.statut ?? "") || !!p.numero_pec).length;
  if (pecs) avertissements.push(`${pluriel(pecs, "prise en charge déjà envoyée à un organisme", "prises en charge déjà envoyées à un organisme")}`);
  const factures = c.factures.filter((f) => !FACTURES_SANS_EFFET.includes(f.statut ?? "brouillon")).length;
  if (factures) avertissements.push(`${pluriel(factures, "facture émise", "factures émises")}`);
  // Une facture « brouillon » est préparée par Miya (lib/facture-emission.ts) : sa mission l'a peut-être déjà créée dans le logiciel
  const preparees = c.factures.filter((f) => f.statut === "brouillon").length;
  if (preparees) {
    avertissements.push(`${pluriel(preparees, "facture préparée par Miya, peut-être déjà créée dans le logiciel", "factures préparées par Miya, peut-être déjà créées dans le logiciel")}`);
  }
  return { bloque, avertissements };
}

/** Durée affichée dans la corbeille (« il y a 3 jours »). */
export function depuis(date: string, maintenant = Date.now()): string {
  const j = Math.floor((maintenant - new Date(date).getTime()) / 86_400_000);
  return j <= 0 ? "aujourd'hui" : j === 1 ? "hier" : `il y a ${j} jours`;
}
