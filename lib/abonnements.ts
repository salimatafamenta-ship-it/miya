// Abonnements des magasins et factures d'abonnement (pilotage par le créateur de Miya).

export const STATUTS_ABONNEMENT = ["essai", "actif", "suspendu", "resilie"] as const;
export type StatutAbonnement = (typeof STATUTS_ABONNEMENT)[number];
export const LIBELLE_ABONNEMENT: Record<StatutAbonnement, string> = {
  essai: "Essai", actif: "Abonné", suspendu: "Suspendu", resilie: "Résilié",
};
/** Classe de badge (couleurs déjà définies pour les étapes des dossiers). */
export const BADGE_ABONNEMENT: Record<StatutAbonnement, string> = {
  essai: "etape-commande", actif: "etape-paye", suspendu: "etape-pec_a_faire", resilie: "",
};

export const STATUTS_FACTURE = ["a_envoyer", "envoyee", "payee", "en_retard", "annulee"] as const;
export type StatutFacture = (typeof STATUTS_FACTURE)[number];
export const LIBELLE_FACTURE: Record<StatutFacture, string> = {
  a_envoyer: "À envoyer", envoyee: "Envoyée", payee: "Payée", en_retard: "En retard", annulee: "Annulée",
};
export const BADGE_FACTURE: Record<StatutFacture, string> = {
  a_envoyer: "etape-devis", envoyee: "etape-commande", payee: "etape-paye", en_retard: "etape-pec_a_faire", annulee: "",
};

export type Abonnement = {
  owner_id: string; statut: StatutAbonnement; essai_fin: string; prix_mensuel_ht: number | null;
  debut: string | null; fin: string | null; note_admin: string;
};
export type Emetteur = { raison_sociale?: string; adresse?: string; siret?: string; tva?: string; iban?: string; email?: string };

export const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
export const dateFr = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("fr-FR") : "—");

/** Date du jour à Paris, au format AAAA-MM-JJ. */
export const aujourdhui = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
export const ajouterJours = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const joursEntre = (de: string, a: string) =>
  Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000);

/** Prix appliqué au magasin : son prix négocié, sinon le tarif standard. */
export const prixEffectif = (a: Pick<Abonnement, "prix_mensuel_ht"> | null | undefined, standard: number) =>
  a?.prix_mensuel_ht != null ? Number(a.prix_mensuel_ht) : standard;

export const ttc = (ht: number, tva: number) => Math.round(ht * (1 + tva / 100) * 100) / 100;

/** Premier et dernier jour du mois de `iso`. */
export function moisDe(iso: string) {
  const [a, m] = iso.split("-").map(Number);
  const fin = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { debut: `${a}-${mm}-01`, fin: `${a}-${mm}-${String(fin).padStart(2, "0")}`, libelle: new Date(Date.UTC(a, m - 1, 15)).toLocaleDateString("fr-FR", { month: "long", year: "numeric" }) };
}

/** Un magasin en essai dont la date est passée, ou suspendu / résilié, n'a plus accès en réel. */
export function etatAcces(a: Pick<Abonnement, "statut" | "essai_fin"> | null | undefined) {
  if (!a) return { bloque: false, essaiFini: false, joursRestants: null as number | null };
  const restants = joursEntre(aujourdhui(), a.essai_fin);
  return {
    bloque: a.statut === "suspendu" || a.statut === "resilie",
    essaiFini: a.statut === "essai" && restants < 0,
    joursRestants: a.statut === "essai" ? restants : null,
  };
}
