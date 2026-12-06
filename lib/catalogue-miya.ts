import { etapesDe } from "./taches-miya";
import { choisirMethode, type Methode } from "./points-depart";

export const FAMILLES_METIER = {
  connexion: "Connexion et navigation",
  clients: "Clients et dossiers",
  ordonnances: "Ordonnances et équipements",
  devis: "Devis",
  tiers_payant: "Tiers payant",
  derogations: "Dérogations et renouvellements",
  commandes: "Commandes et livraisons",
  facturation: "Facturation et télétransmission",
  paiements: "Paiements et recouvrement",
  documents: "Documents et communications",
  stock: "Stock",
} as const;

export const STATUTS_FORMATION = {
  non_formee: "Non formée",
  ecrite: "Procédure écrite",
  demontree: "Démonstration enregistrée",
  a_tester: "À tester",
  test_reussi: "Test réussi",
  a_corriger: "À corriger",
  validee: "Validée",
  maitrisee: "Maîtrisée",
} as const;

export type EssaiCatalogue = {
  id: string;
  type: string;
  statut: string;
  donnees: unknown;
  resultat?: unknown;
  created_at: string;
};

export type TacheCatalogue = {
  id: string;
  titre: string;
  site: string | null;
  etapes?: unknown;
  procedure?: string | null;
  publie?: boolean;
  famille_metier?: string | null;
};

function enregistrement(x: unknown): Record<string, unknown> {
  return x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {};
}

/** Un essai ne qualifie que la version approuvée quʼil a effectivement rejouée. */
export function formationTache(tache: TacheCatalogue, essais: readonly EssaiCatalogue[]) {
  const etapes = etapesDe(tache);
  const version = etapes[0]?.proposition_surveillee || null;
  const recents = essais.filter((e) => enregistrement(e.donnees).savoir_faire_id === tache.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const exacts = version ? recents.filter((e) => enregistrement(e.donnees).entrainement_rejeu === version) : [];
  const actif = exacts.find((e) => ["terminee", "echec", "besoin_humain"].includes(e.statut));
  const bilan = enregistrement(actif?.resultat);
  const rejouee = actif?.statut === "terminee" && bilan.issue === "terminee"
    && enregistrement(bilan.mesures).appelsIA === 0;
  let statut: keyof typeof STATUTS_FORMATION;
  if (rejouee) statut = tache.publie ? "maitrisee" : "test_reussi";
  else if (actif) statut = "a_corriger";
  else if (exacts.some((e) => ["en_attente", "en_cours", "prise_en_main"].includes(e.statut))) statut = "a_tester";
  else if (version) statut = "validee";
  else if (recents.some((e) => e.type === "apprentissage" && e.statut === "terminee")) statut = "demontree";
  else statut = etapes.length ? "ecrite" : "non_formee";
  return { statut, libelle: STATUTS_FORMATION[statut], version, date: actif?.created_at ?? null };
}

export function titreFamille(famille: string | null | undefined) {
  return famille && Object.hasOwn(FAMILLES_METIER, famille)
    ? FAMILLES_METIER[famille as keyof typeof FAMILLES_METIER] : "Non classée";
}

export function methodePourMagasin(
  competence: TacheCatalogue,
  catalogue: readonly TacheCatalogue[],
  methodes: readonly Methode[],
  sites: readonly string[],
  magasin: string,
) {
  const associations = methodes.filter((m) => m.competence_id === competence.id);
  if (!associations.length) {
    if (!competence.site) return { etat: "formation" as const, tache: competence };
    if (!sites.includes(competence.site)) return { etat: "acces" as const };
    return { etat: "disponible" as const, tache: competence };
  }
  const valide = choisirMethode(associations, competence.id, sites, magasin);
  if (!valide) return { etat: associations.some((m) => sites.includes(m.plateforme)
    && (!m.magasin_id || m.magasin_id === magasin)) ? "incompatible" as const : "acces" as const };
  const tache = catalogue.find((t) => t.id === valide.methode_id && t.site === valide.plateforme);
  return tache ? { etat: "disponible" as const, tache } : { etat: "incompatible" as const };
}

export function urlDocumentation(valeur: string) {
  try {
    const url = new URL(valeur.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
