// « Confier une tâche à Miya » (cahier, section 2) : formulaires « Dossier existant » et « Tâche du magasin ».
// Les tâches proposées sont les parcours publiés par la créatrice, reliés par leur identifiant (lib/departs.ts,
// PARCOURS) : renommer un parcours ne casse rien. Fonctions pures : aucune lecture de base ici.
import { BROUILLONS, PARCOURS } from "./departs";
import { decisionPour, libelleOperation, type Decision } from "./autorisations";
import { OPERATIONS } from "./inscription";
import { CONSIGNE_SANS_ENVOI } from "./vente";
import type { Frequence } from "./tache-lancement";

export type CleParcours = keyof typeof PARCOURS;

// ------------------------------------------------------------------ Les rubriques

export const RUBRIQUES_DOSSIER = [
  { id: "pec", titre: "PEC et dérogations" },
  { id: "equipement", titre: "Équipement et commandes" },
  { id: "facturation", titre: "Facturation et paiements" },
  { id: "documents", titre: "Documents et contrôles" },
] as const;
export type RubriqueDossier = (typeof RUBRIQUES_DOSSIER)[number]["id"];

/** Les rubriques de « Tâche du magasin », dans l'ordre du cahier (« demande libre » est proposée à part). */
export const RUBRIQUES_MAGASIN = [
  { id: "pec", titre: "Suivi des PEC" },
  { id: "commandes", titre: "Commandes et réceptions" },
  { id: "facturation", titre: "Facturation et télétransmission" },
  { id: "reglements", titre: "Règlements et impayés" },
  { id: "documents", titre: "Documents" },
  { id: "controles", titre: "Contrôles" },
  { id: "messagerie", titre: "Messagerie" },
  { id: "autres", titre: "Autres tâches du magasin" },
] as const;
export type RubriqueMagasin = (typeof RUBRIQUES_MAGASIN)[number]["id"];

/** Nom de chaque parcours tel que le cahier le donne (le nom choisi par la créatrice, s'il existe, l'emporte). */
export const NOMS_PARCOURS: Record<CleParcours, string> = {
  devis: "Devis · Estimation des remboursements",
  annuler_pec: "Annuler une prise en charge",
  commander: "Commander les verres",
  derogation: "Demander une dérogation",
  refaire_pec: "Modifier et refaire une PEC",
  controle: "Répondre à un contrôle de mutuelle",
  refus: "Résoudre un refus de PEC",
  facturer: "Vente prête à facturer",
  suivi_commandes: "Suivi des commandes à recevoir",
  suivi_paiements: "Paiements et relances",
  suivi_pec: "Prises en charge en attente",
  ventes_a_facturer: "Ventes à facturer (suivi manuel)",
  lentilles: "Lentilles seules sur demande",
  vente_pec: "Lunettes ou lentilles avec PEC",
  ra: "Renouvellement adapté",
};

/** Les parcours qui s'appliquent à un dossier existant, par rubrique. */
export const TACHES_DOSSIER: readonly { parcours: CleParcours; rubrique: RubriqueDossier }[] = [
  { parcours: "vente_pec", rubrique: "pec" },
  { parcours: "suivi_pec", rubrique: "pec" },
  { parcours: "refus", rubrique: "pec" },
  { parcours: "derogation", rubrique: "pec" },
  { parcours: "refaire_pec", rubrique: "pec" },
  { parcours: "annuler_pec", rubrique: "pec" },
  { parcours: "devis", rubrique: "equipement" },
  { parcours: "commander", rubrique: "equipement" },
  { parcours: "suivi_commandes", rubrique: "equipement" },
  { parcours: "lentilles", rubrique: "equipement" },
  { parcours: "facturer", rubrique: "facturation" },
  { parcours: "ventes_a_facturer", rubrique: "facturation" },
  { parcours: "suivi_paiements", rubrique: "facturation" },
  { parcours: "controle", rubrique: "documents" },
  { parcours: "ra", rubrique: "documents" },
];

/** Les parcours qui ont un sens sans client, pour tout le magasin. */
export const TACHES_MAGASIN: readonly { parcours: CleParcours; rubrique: RubriqueMagasin }[] = [
  { parcours: "suivi_pec", rubrique: "pec" },
  { parcours: "suivi_commandes", rubrique: "commandes" },
  { parcours: "ventes_a_facturer", rubrique: "facturation" },
  { parcours: "facturer", rubrique: "facturation" },
  { parcours: "suivi_paiements", rubrique: "reglements" },
  { parcours: "controle", rubrique: "controles" },
];

export const cleDuParcours = (id: string | null | undefined): CleParcours | null =>
  (Object.keys(PARCOURS) as CleParcours[]).find((k) => PARCOURS[k] === id) ?? null;

// ------------------------------------------------------------------ Prête ou à former

/** Ce que bilanParcours (lib/departs-createur.ts) dit du premier obstacle, réduit à ce que l'opticien doit savoir. */
export type ObstacleTache = { genre: string; texte?: string; site?: string } | null;
export type EtatTache = {
  etat: "prete" | "a_former" | "a_vous";
  /** Phrase pour l'opticien (jamais le détail technique de la créatrice). */
  raison: string;
};

/**
 * Prête : toutes les actions sont écrites et le magasin a les accès (une action jamais essayée reste proposée).
 * À former : une action sans étape écrite, ou sans version pour le logiciel ou la plateforme du magasin.
 * À vous : le magasin a répondu « Je m'en occupe » pour l'opération principale (aucune mission ne serait créée).
 * Un parcours non publié n'est pas proposé : null.
 */
export function etatDuParcours(publie: boolean, obstacle: ObstacleTache): EtatTache | null {
  if (!publie || obstacle?.genre === "publication") return null;
  if (!obstacle || obstacle.genre === "essayer") return { etat: "prete", raison: "" };
  if (obstacle.genre === "autorisation") {
    return { etat: "a_vous", raison: "Vous avez répondu « Je m’en occupe » pour cette opération : Miya ne la lance pas. Changez-le dans « Mes habitudes et autorisations »." };
  }
  if (obstacle.genre === "acces") {
    return { etat: "a_former", raison: obstacle.site
      ? `Miya n’a pas encore de version pour vos outils, ou votre accès à « ${obstacle.site} » manque.`
      : "Miya n’a pas encore de version pour vos outils." };
  }
  return { etat: "a_former", raison: "Miya n’a pas encore appris toutes les étapes de cette tâche." };
}

/**
 * Parcours conseillés selon l'étape du dossier et l'état de sa dernière demande de prise en charge. Un dossier lentilles
 * qui attend la facturation des lunettes (`attenteLunettes`, lib/pec-mixte.ts) : aucun, sa demande ne part pas encore.
 */
export function parcoursConseilles(d: { etape?: string | null; pec?: string | null; attenteLunettes?: boolean }): CleParcours[] {
  if (d.attenteLunettes) return [];
  const pec = d.pec ?? "";
  if (pec === "refusee") return ["refus", "derogation", "refaire_pec"];
  if (pec === "envoyee") return ["suivi_pec"];
  if (pec === "accordee" && (d.etape === "pec_a_faire" || d.etape === "devis" || d.etape === "processus")) return ["commander", "facturer"];
  switch (d.etape) {
    case "devis": return ["devis", "vente_pec"];
    case "pec_a_faire": case "processus": return ["vente_pec"];
    case "attente_document": return ["vente_pec"];
    case "commande": return ["suivi_commandes"];
    case "a_facturer": return ["facturer", "ventes_a_facturer"];
    case "facture": return ["suivi_paiements"];
    default: return [];
  }
}

export type TacheProposee = {
  /** Le parcours du cahier ; null pour une autre tâche publiée sans client. */
  cle: CleParcours | null; id: string; titre: string; etat: EtatTache["etat"]; raison: string; conseillee: boolean;
  /** Tâche non publiée, proposée à la créatrice seule sur son propre magasin. */
  aFormer?: boolean;
};
export type GroupeTaches<R extends string> = { rubrique: R; titre: string; taches: TacheProposee[] };

/** Les deux groupes ajoutés après les rubriques de « Dossier existant ». */
export const RUBRIQUE_AUTRES = { id: "autres", titre: "Autres tâches" } as const;
export const RUBRIQUE_A_FORMER = { id: "a_former", titre: "À former · vous seule" } as const;
// Les étapes ne sont proposées (page de l'action) que pour une action faite sur une plateforme ou une mutuelle :
// lib/apprentissage-site.ts, siteAFormer, et validerApprentissageSite (déclencheur « etape » seulement)
export const PHRASE_A_FORMER = "Miya apprend sur ce dossier : elle fait la tâche seule, jusqu’à l’envoi. Pour une action faite sur une plateforme ou une mutuelle, elle vous propose ensuite ses étapes sur la page de l’action ; pour un parcours ou une tâche faite dans le logiciel, rien n’est proposé.";
export type RubriqueDossierEtendue = RubriqueDossier | typeof RUBRIQUE_AUTRES.id | typeof RUBRIQUE_A_FORMER.id;

/** Une ligne du catalogue de la créatrice (parcours ou action), telle que le serveur la lit. */
export type TacheCatalogue = { id: string; titre: string; publie: boolean; owner_id?: string | null; statut?: string | null };
export type AutresTaches = { publiees: TacheProposee[]; aFormer: TacheProposee[] };

const parNom = (a: { titre: string }, b: { titre: string }) => a.titre.localeCompare(b.titre, "fr", { sensitivity: "base" });

/**
 * Les tâches proposées en plus des rubriques sur un dossier : toutes les autres tâches publiées (parcours et actions
 * seules), triées par nom ; et, pour la créatrice seulement, ses tâches non publiées (« à former »). Jamais les 15
 * parcours déjà rangés, ni les brouillons « point de départ », ni les versions d'une action (« versions » : leurs
 * identifiants), ni une proposition d'opticien. Une tâche non publiée d'un autre propriétaire n'est jamais proposée.
 */
export function autresTachesDossier(
  catalogue: readonly TacheCatalogue[], o: { ownerId: string; createur: boolean; versions: ReadonlySet<string> },
): AutresTaches {
  const exclus = new Set<string>([...Object.values(PARCOURS), ...Object.values(BROUILLONS)]);
  const vues = new Set<string>();
  const retenues = catalogue.filter((t) => {
    if (!t.id || vues.has(t.id) || exclus.has(t.id) || o.versions.has(t.id) || !t.titre?.trim()) return false;
    if (t.statut && t.statut !== "valide") return false;
    vues.add(t.id);
    return true;
  });
  const proposee = (t: TacheCatalogue, aFormer: boolean): TacheProposee =>
    ({ cle: null, id: t.id, titre: t.titre.trim(), etat: "prete", raison: "", conseillee: false, ...(aFormer ? { aFormer: true } : {}) });
  return {
    publiees: retenues.filter((t) => t.publie).map((t) => proposee(t, false)).sort(parNom),
    aFormer: o.createur ? retenues.filter((t) => !t.publie && t.owner_id === o.ownerId).map((t) => proposee(t, true)).sort(parNom) : [],
  };
}

/**
 * Les tâches de « Dossier existant », rangées par rubrique : seulement les parcours publiés ; prêtes d'abord,
 * conseillées d'abord. « etats » : l'état de chaque parcours pour ce magasin (clé : identifiant du parcours).
 * « autres » (autresTachesDossier) : « Autres tâches » puis « À former · vous seule », chacun seulement s'il n'est pas vide.
 */
export function tachesPourDossier(
  etats: ReadonlyMap<string, EtatTache | null>, titres: ReadonlyMap<string, string>, dossier: { etape?: string | null; pec?: string | null; attenteLunettes?: boolean },
  autres?: AutresTaches,
): GroupeTaches<RubriqueDossierEtendue>[] {
  const conseilles = new Set(parcoursConseilles(dossier));
  const groupes: GroupeTaches<RubriqueDossierEtendue>[] = grouper(RUBRIQUES_DOSSIER, TACHES_DOSSIER, etats, titres, conseilles);
  if (autres?.publiees.length) groupes.push({ rubrique: RUBRIQUE_AUTRES.id, titre: RUBRIQUE_AUTRES.titre, taches: autres.publiees });
  if (autres?.aFormer.length) groupes.push({ rubrique: RUBRIQUE_A_FORMER.id, titre: RUBRIQUE_A_FORMER.titre, taches: autres.aFormer });
  return groupes;
}

/** Texte ramené à l'essentiel pour la recherche : minuscules, sans accents ni ponctuation. */
const pourRecherche = (s: string) => s.toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** « Chercher une tâche » : chaque mot écrit doit se trouver dans le nom (sans tenir compte des accents). Vide : tout. */
export function tacheCorrespond(titre: string, recherche: string): boolean {
  const mots = pourRecherche(recherche).split(" ").filter(Boolean);
  const nom = pourRecherche(titre);
  return mots.every((m) => nom.includes(m));
}

/** Les tâches de « Tâche du magasin », rangées par rubrique, avec les autres tâches publiées sans client. */
export function tachesPourMagasin(
  etats: ReadonlyMap<string, EtatTache | null>, titres: ReadonlyMap<string, string>,
  autres: readonly { id: string; titre: string }[] = [],
): GroupeTaches<RubriqueMagasin>[] {
  const groupes = grouper(RUBRIQUES_MAGASIN, TACHES_MAGASIN, etats, titres, new Set());
  const connus = new Set<string>(Object.values(PARCOURS));
  const libres = autres.filter((t) => !connus.has(t.id))
    .map((t): TacheProposee => ({ cle: null, id: t.id, titre: t.titre, etat: "prete", raison: "", conseillee: false }));
  return groupes.map((g) => (g.rubrique === "autres" ? { ...g, taches: libres } : g));
}

function grouper<R extends string>(
  rubriques: readonly { id: R; titre: string }[], taches: readonly { parcours: CleParcours; rubrique: R }[],
  etats: ReadonlyMap<string, EtatTache | null>, titres: ReadonlyMap<string, string>, conseilles: ReadonlySet<CleParcours>,
): GroupeTaches<R>[] {
  const ordre = { prete: 0, a_vous: 1, a_former: 2 } as const;
  return rubriques.map((r) => ({
    rubrique: r.id, titre: r.titre,
    taches: taches.filter((t) => t.rubrique === r.id).flatMap((t): TacheProposee[] => {
      const id = PARCOURS[t.parcours];
      const e = etats.get(id);
      if (!e) return [];
      return [{ cle: t.parcours, id, titre: titres.get(id)?.trim() || NOMS_PARCOURS[t.parcours], etat: e.etat, raison: e.raison, conseillee: conseilles.has(t.parcours) }];
    }).sort((a, b) => ordre[a.etat] - ordre[b.etat] || Number(b.conseillee) - Number(a.conseillee)),
  }));
}

// ------------------------------------------------------------------ Le périmètre d'une tâche du magasin

export const PERIODES = [
  { id: "mois_dernier", label: "Le mois dernier" },
  { id: "mois_en_cours", label: "Le mois en cours" },
  { id: "trente_jours", label: "Les 30 derniers jours" },
  { id: "dates", label: "Entre deux dates" },
  { id: "toutes", label: "Sans limite de date" },
] as const;
export const SOURCES = ["Logiciel du magasin", "Portails des plateformes", "Sites des mutuelles", "Décomptes et relevés", "Messagerie du magasin"] as const;
export const TYPES_PERIMETRE = ["Tous", "Lunettes", "Lentilles"] as const;

export type Perimetre = {
  periode: (typeof PERIODES)[number]["id"] | "";
  du?: string; au?: string;
  sources: string[];
  plateforme?: string; mutuelle?: string; fournisseur?: string;
  type?: string; etat?: string;
  montantMin?: string; ancienneteJours?: string; quantite?: string; documents?: string;
  consigne?: string;
};

const propre = (s: unknown, max = 300) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
const nombre = (s: unknown) => { const t = propre(s, 12).replace(",", "."); return /^\d+(\.\d+)?$/.test(t) ? t : ""; };
const date = (s: unknown) => { const t = propre(s, 10); return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : ""; };

/** Le périmètre relu depuis ce que le formulaire envoie : rien d'inventé, les champs vides restent vides. */
export function lirePerimetre(brut: Record<string, unknown>): Perimetre {
  const periode = PERIODES.find((p) => p.id === brut.periode)?.id ?? "";
  const sources = (Array.isArray(brut.sources) ? brut.sources : [brut.sources]).map((x) => propre(x, 80)).filter((x) => (SOURCES as readonly string[]).includes(x));
  const p: Perimetre = { periode, sources: [...new Set(sources)] };
  if (periode === "dates") { p.du = date(brut.du); p.au = date(brut.au); }
  for (const k of ["plateforme", "mutuelle", "fournisseur", "etat", "documents"] as const) { const v = propre(brut[k], 120); if (v) p[k] = v; }
  const type = propre(brut.type, 40);
  if (type && type !== TYPES_PERIMETRE[0] && (TYPES_PERIMETRE as readonly string[]).includes(type)) p.type = type;
  for (const k of ["montantMin", "ancienneteJours", "quantite"] as const) { const v = nombre(brut[k]); if (v) p[k] = v; }
  const consigne = propre(brut.consigne, 1500);
  if (consigne) p.consigne = consigne;
  return p;
}

/** Un périmètre utilisable : une période (et ses deux dates dans l'ordre si « Entre deux dates »). */
export function erreurPerimetre(p: Perimetre): string | null {
  if (!p.periode) return "Choisissez la période à regarder.";
  if (p.periode === "dates" && (!p.du || !p.au)) return "Indiquez les deux dates de la période.";
  if (p.periode === "dates" && p.du! > p.au!) return "La première date doit précéder la seconde.";
  return null;
}

const dateFr = (iso: string) => iso.split("-").reverse().join("/");
/** La période en clair, telle que Miya doit l'afficher dans son résultat. */
export function periodeEnClair(p: Perimetre): string {
  if (p.periode === "dates") return `du ${dateFr(p.du ?? "")} au ${dateFr(p.au ?? "")}`;
  return PERIODES.find((x) => x.id === p.periode)?.label.toLocaleLowerCase("fr") ?? "";
}

/** Le périmètre, une ligne par critère rempli. */
export function lignesPerimetre(p: Perimetre): string[] {
  return [
    p.periode && `Période : ${periodeEnClair(p)}`,
    p.sources.length && `Sources : ${p.sources.join(", ")}`,
    p.plateforme && `Plateforme : ${p.plateforme}`,
    p.mutuelle && `Mutuelle : ${p.mutuelle}`,
    p.fournisseur && `Fournisseur : ${p.fournisseur}`,
    p.type && `Type de dossier : ${p.type}`,
    p.etat && `État : ${p.etat}`,
    p.montantMin && `Montant à partir de ${p.montantMin} €`,
    p.ancienneteJours && `Plus anciens que ${p.ancienneteJours} jours`,
    p.quantite && `Quantité indiquée : ${p.quantite}`,
    p.documents && `Documents : ${p.documents}`,
    p.consigne && `Consigne : ${p.consigne}`,
  ].filter((x): x is string => typeof x === "string" && !!x);
}

// ------------------------------------------------------------------ Le résultat attendu

export const RESULTATS = [
  { id: "analyser", label: "Analyser et rendre compte dans la mission", aide: "Miya consulte et rend une synthèse. Elle ne modifie rien et n’envoie rien." },
  { id: "preparer", label: "Préparer pour validation", aide: "Miya prépare jusqu’au dernier écran, sans rien envoyer, et vous dit ce qui est prêt." },
  { id: "executer", label: "Exécuter ce qui est explicitement confié", aide: "Miya agit, dans les limites de vos autorisations." },
] as const;
export type Resultat = (typeof RESULTATS)[number]["id"];
export const estResultat = (x: unknown): x is Resultat => RESULTATS.some((r) => r.id === x);

// ------------------------------------------------------------------ Le récapitulatif : consulter, modifier, envoyer

/** Les opérations qui modifient le logiciel du magasin, sans rien transmettre à l'extérieur. */
const MODIFIE = new Set(["auto.visite", "auto.devis", "auto.vente", "auto.facture", "auto.lettrage"]);

export type Recapitulatif = { consulter: string[]; modifier: string[]; envoyer: string[]; jamais: string[] };

/** Ce que le magasin a décidé pour chaque opération (decisionPour), à passer à l'écran sans ses autres réglages. */
export function decisionsDuMagasin(parametres: Record<string, unknown> | null | undefined, autonomie: string | null | undefined): Record<string, Decision> {
  return Object.fromEntries(OPERATIONS.map((o) => [o.id, decisionPour(o.id, parametres, autonomie)]));
}

/**
 * Ce que Miya va consulter, ce qu'elle peut modifier et ce qu'elle peut envoyer, d'après les autorisations du magasin
 * (decisionsDuMagasin). « Analyser » et « Préparer » n'envoient jamais rien ; « Analyser » ne modifie rien non plus.
 * Une opération sans décision connue est traitée comme « Miya prépare, vous validez » (jamais plus permissif).
 */
export function recapitulatif(o: {
  operations: readonly string[]; decisions: Readonly<Record<string, Decision>>; resultat: Resultat; consulter: readonly string[];
}): Recapitulatif {
  const r: Recapitulatif = { consulter: [...o.consulter], modifier: [], envoyer: [], jamais: [] };
  const vues = new Set<string>();
  for (const op of o.operations) {
    if (vues.has(op) || !OPERATIONS.some((x) => x.id === op)) continue;
    vues.add(op);
    const d: Decision = o.decisions[op] ?? "valider";
    const nom = libelleOperation(op);
    if (d === "jamais") { r.jamais.push(nom); continue; }
    const modifie = MODIFIE.has(op);
    if (o.resultat === "analyser") continue;
    if (o.resultat === "preparer") { (modifie ? r.modifier : r.envoyer).push(`${nom} : préparé, rien n’est validé ni envoyé`); continue; }
    const quoi = d === "seule" ? "Miya le fait seule" : "Miya prépare, vous validez";
    (modifie ? r.modifier : r.envoyer).push(`${nom} : ${quoi}`);
  }
  return r;
}

// ------------------------------------------------------------------ Doublons

/** Ce qui rend deux demandes identiques : même tâche, même dossier, même périmètre, même résultat, même répétition. */
export function signatureDemande(d: {
  savoirFaireId: string | null; texteLibre?: string; dossierId: string | null; perimetre?: Perimetre | null;
  resultat?: string | null; frequence?: Frequence | null;
}): string {
  const p = d.perimetre;
  const perimetre = p ? JSON.stringify(Object.keys(p).sort().map((k) => [k, (p as Record<string, unknown>)[k]])) : "";
  return JSON.stringify([d.savoirFaireId ?? `libre:${(d.texteLibre ?? "").trim().toLocaleLowerCase("fr")}`, d.dossierId ?? "", perimetre, d.resultat ?? "", d.frequence ?? ""]);
}

// ------------------------------------------------------------------ Ce qui est écrit pour le robot

/**
 * La règle du cahier : sans demande de l'opticien, Miya ne parcourt pas les autres ventes. Une tâche du magasin est
 * cette demande, limitée à son périmètre.
 */
export const CONSIGNE_PERIMETRE_MAGASIN =
  "PÉRIMÈTRE — tâche du magasin, sans client : ne crée aucun dossier, aucune vente et aucune fiche dans Miya. " +
  "Cherche directement dans le logiciel du magasin (et les sources indiquées) les dossiers et les factures qui entrent dans le périmètre ci-dessous, " +
  "toutes les pages comprises, sans limite de nombre silencieuse, et compte une seule fois une même facture vue dans plusieurs sources. " +
  "N'importe aucun dossier dans Miya. Ne modifie, ne relance et n'inscris au suivi aucun dossier en dehors de ce que cette tâche permet. " +
  "Ne parcours pas les autres ventes hors de ce périmètre.";

export const CONSIGNE_RESULTAT: Record<Resultat, string> = {
  analyser: "RÉSULTAT ATTENDU — analyser et rendre compte : consulte seulement. Ne modifie rien, n'envoie rien, ne crée aucun brouillon d'envoi. " +
    "Rends ta synthèse dans le résultat de la mission : la période utilisée, le nombre d'éléments examinés, les montants par payeur, " +
    "le détail des soldes complets, partiels ou à vérifier. Distingue une source inaccessible d'une absence de règlement et dis ce qui reste à vérifier.",
  preparer: "RÉSULTAT ATTENDU — préparer pour validation : prépare jusqu'au dernier écran sans valider ni envoyer, puis dis à l'opticien ce qui est prêt. " +
    "Rends ta synthèse dans le résultat de la mission.",
  executer: "RÉSULTAT ATTENDU — exécuter ce qui est confié : agis seulement dans les limites des autorisations du magasin écrites ci-dessus. " +
    "Rends ta synthèse dans le résultat de la mission.",
};
export const CONSIGNE_SANS_RAPPORT = "N'envoie aucun rapport par e-mail et ne crée aucun fichier PDF ou Excel : le résultat reste dans la mission.";

export type ReponseEcrite = { question: string; valeur: string; consigne?: string };

/** Le bloc ajouté aux instructions d'une tâche confiée par formulaire (lu tel quel par le robot en service). */
export function blocDemande(o: {
  genre: "dossier" | "magasin"; libre?: string; perimetre?: Perimetre | null; resultat?: Resultat | null;
  reponses: readonly ReponseEcrite[]; consigne?: string; priorite?: "normale" | "urgente"; repetition?: string;
  /** Réponses aux questions ajoutées par la créatrice (lignesQuestionsTache), déjà écrites. */
  ajoutees?: string | null;
}): string {
  const lignes: string[] = [];
  if (o.genre === "magasin") lignes.push(CONSIGNE_PERIMETRE_MAGASIN);
  if (o.libre) lignes.push(`Demande de l'opticien : ${o.libre}`);
  if (o.perimetre) {
    const p = lignesPerimetre(o.perimetre);
    if (p.length) lignes.push(`Périmètre choisi par l'opticien :\n${p.map((l) => `- ${l}`).join("\n")}`);
  }
  if (o.reponses.length) {
    lignes.push(`Réponses de l'opticien :\n${o.reponses.map((r) => `- ${r.question} ${r.valeur}${r.consigne ? ` (${r.consigne})` : ""}`).join("\n")}`);
  }
  if (o.ajoutees) lignes.push(o.ajoutees);
  if (o.consigne) lignes.push(`Consigne complémentaire de l'opticien : ${o.consigne}`);
  if (o.priorite === "urgente") lignes.push("Priorité : urgente pour l'opticien.");
  if (o.repetition) lignes.push(`Tâche répétée ${o.repetition} : traite seulement ce qui est nouveau depuis le passage précédent, sans refaire ce qui est déjà fait.`);
  if (o.resultat) lignes.push(CONSIGNE_RESULTAT[o.resultat]);
  lignes.push(CONSIGNE_SANS_RAPPORT);
  return `\n${o.genre === "magasin" ? "Tâche du magasin confiée par l'opticien" : "Tâche confiée par l'opticien sur ce dossier"} :\n${lignes.join("\n")}\n`;
}

/**
 * Tâche non publiée lancée par la créatrice sur un dossier de son magasin : écrite EN TÊTE des instructions. Miya la
 * fait seule, jusqu'au bout (22/12, « totalement autonome ») : les autorisations du magasin jugent chaque envoi comme
 * pour une tâche publiée, et ses gestes sur une plateforme ou une mutuelle deviennent une proposition d'étapes que la
 * créatrice valide sur la page de l'action (rien n'est proposé pour un parcours ni pour le logiciel).
 */
export const CONSIGNE_A_FORMER =
  "TÂCHE À FORMER — cette tâche n'est pas encore publiée : la créatrice de Miya la lance sur ce dossier pour que tu l'apprennes en la faisant. " +
  "Aucune étape apprise : suivez sa fiche (consignes, réponses de La norme), faites l'opération vous-même jusqu'au bout, avec la procédure " +
  "ci-dessous et ce que tu lis à l'écran. Les autorisations du magasin et les consignes prioritaires de cette mission s'appliquent comme pour " +
  "une tâche publiée : ce que le magasin a réglé sur « Je m'en occupe » reste interdit. Sur une plateforme ou une mutuelle, tes gestes deviendront une proposition d'étapes que la créatrice validera.";

/** Les consignes prioritaires écrites EN TÊTE des instructions (« Préparer sans envoyer », date de départ). */
export function enTete(o: { sansEnvoi: boolean; lancement?: string | null }): string {
  return [o.sansEnvoi && CONSIGNE_SANS_ENVOI, o.lancement].filter(Boolean).join("\n\n");
}
