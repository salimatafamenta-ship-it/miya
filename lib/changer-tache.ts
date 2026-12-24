// « Changer de tâche » sur un dossier (Nouvelle vente rouverte sur ce dossier) et « Délai avant que Miya commence ».
// Fonctions pures, partagées par la page, l'action serveur et les tests. Aucune lecture de base ici.
import { CHAMPS_VENTE, IDS_CHAMPS, RUBRIQUES_VENTE, type IdPage } from "./vente-formulaire";
import { COUVERTURES, EQUIPEMENTS_VENTE, RESPONSABLES_VERRES, SUITES_APRES_ACCORD, TYPES_OPTIQUES, TYPES_PIECE_VENTE } from "./vente";
import { cleExigence, DOCS_DEPART, INFOS_DEPART } from "./points-depart";
import { choixDepart, etapeDuChoix, etapeDuDepart, PREFIXE_POINT, type ChoixPropose } from "./departs";
import { nomQuestion } from "./formulaire-vente";
import { estGenreDocument, genreDuNom, libelleGenre, NOM_CLAIR, nomClairDit, sujetDuTypePiece } from "./nom-document";

/** Valeurs du formulaire « Nouvelle vente » par nom d'envoi (« nom », « mutuelle », « equipements »…). */
export type ValeursDossier = Record<string, string | string[]>;

type Objet = Record<string, unknown>;
const objet = (x: unknown): Objet => (x && typeof x === "object" && !Array.isArray(x) ? (x as Objet) : {});
const texte = (x: unknown): string => (typeof x === "string" ? x.trim() : typeof x === "number" ? String(x) : "");

/**
 * Ce que le dossier sait déjà, rangé sous les noms du formulaire « Nouvelle vente » : la fiche de la vente
 * (`champs.vente.fiche`), ses choix (équipement, financement, commande, sous-dossier lentilles, début souhaité), les
 * réponses du point de départ et aux questions ajoutées. Les champs du dossier que « Infos du dossier », la conversation
 * ou les assistants corrigent (mutuelle, n° de PEC, monture, prix, verres, transition, couleur) priment sur la fiche,
 * figée à la création de la vente. Ni le point de départ ni le bouton : ils sont propres à la nouvelle tâche.
 */
export function valeursDuDossier(champs: unknown, dossier: { titre?: string | null; type?: string | null } = {}): ValeursDossier {
  const c = objet(champs), vente = objet(c.vente), f = objet(vente.fiche);
  const client = objet(f.client), visite = objet(f.visite), org = objet(f.organisme), m2 = objet(f.mutuelle2);
  const demande = objet(f.demande), accord = objet(f.accord), facture = objet(f.facture), corr = objet(f.correction);
  const detail = objet(corr.detail), monture = objet(f.monture), verres = objet(f.verres), lentilles = objet(f.lentilles);
  const apres = objet(f.apresAccord), cmd = objet(apres.commande), classement = objet(apres.classement), devis = objet(apres.devis);
  const suites = objet(apres.suites), exceptions = objet(f.exceptions);

  // Équipement : celui de la vente, sinon d'après le type du dossier (« Renouvellement adapté (RA) », « Dérogation »)
  const typeDossier = texte(dossier.type);
  const equipement = (EQUIPEMENTS_VENTE as readonly string[]).includes(texte(vente.equipement)) ? texte(vente.equipement)
    : (EQUIPEMENTS_VENTE as readonly string[]).includes(typeDossier) ? typeDossier
    : /^renouvellement|^d[ée]rogation/i.test(typeDossier) ? "Lunettes" : "";
  const typeOptique = (TYPES_OPTIQUES as readonly string[]).includes(texte(vente.typeOptique)) ? texte(vente.typeOptique)
    : /^renouvellement/i.test(typeDossier) ? TYPES_OPTIQUES[2] : /^d[ée]rogation/i.test(typeDossier) ? TYPES_OPTIQUES[1] : "";
  const couverture = (COUVERTURES as readonly string[]).includes(texte(vente.couverture)) ? texte(vente.couverture) : "";
  const garanties = vente.garanties ? objet(vente.garanties) : null;
  const responsable = texte(objet(vente.commande).responsable);

  const v: ValeursDossier = {
    // Un dossier sans fiche (créé avant les six rubriques) : son titre sert de nom, que l'opticien peut corriger
    nom: texte(client.nom) || (texte(client.prenom) ? "" : texte(dossier.titre)), prenom: texte(client.prenom),
    naissance: texte(client.naissance), telephone: texte(client.telephone), email: texte(client.email),
    adresse: texte(client.adresse), assure: texte(client.assure), adherent: texte(client.adherent), numero_client: texte(client.numeroClient),
    visite: texte(visite.choix), visite_reference: texte(visite.reference),
    couverture, rechercher_garanties: couverture === COUVERTURES[2] ? (garanties ? "oui" : "non") : "",
    apres_garanties: garanties ? texte(garanties.apres) : "",
    mutuelle: texte(c.mutuelle) || texte(org.mutuelle), plateforme: texte(org.plateforme) || texte(vente.plateforme),
    plateforme_autre: texte(org.plateformeAutre), reseau: texte(org.reseau),
    mutuelle2: texte(m2.nom), plateforme2: texte(m2.plateforme), adherent2: texte(m2.adherent),
    pec_reference: texte(c.numero_pec) || texte(demande.reference), pec_date: texte(demande.date),
    accord_montant: texte(accord.montant), accord_date: texte(accord.date), accord_validite: texte(accord.validite),
    facture_numero: texte(facture.numero), facture_date: texte(facture.date), facture_envoyee: texte(facture.envoyee),
    type: equipement, type_optique: equipement === "Lunettes" ? typeOptique : "",
    articles: texte(f.articles),
    od: texte(corr.od) || texte(vente.od), og: texte(corr.og) || texte(vente.og),
    ordonnance_date: texte(corr.date), prescripteur: texte(corr.prescripteur),
    monture: texte(c.monture) || texte(monture.designation), prix_monture: texte(c.prix_monture) || texte(monture.prix),
    verres: texte(c.verres) || texte(verres.designation), verrier: texte(verres.verrier),
    transition: texte(c.transition) || texte(f.transition), couleur: texte(c.couleur) || texte(f.couleur),
    lentilles_od: texte(lentilles.od), lentilles_og: texte(lentilles.og), lentilles_boites: texte(lentilles.boites),
    responsable_verres: (RESPONSABLES_VERRES as readonly string[]).includes(responsable) ? responsable : "",
    commande_fournisseur: texte(cmd.fournisseur), commande_reference: texte(cmd.reference), commande_date: texte(cmd.date),
    commande_livraison: texte(cmd.livraison), commande_reprise: texte(cmd.reprise), commande_consignes: texte(cmd.consignes),
    classement: texte(classement.quand), classement_valeur: texte(classement.valeur),
    devis_signe: texte(devis.exige), devis_etat: texte(devis.etat),
    exception_rac: texte(exceptions.racPlafond), exception_budget: texte(exceptions.budget),
    valider_avant_envoi: exceptions.validerAvantEnvoi === true ? "on" : "",
    priorite: texte(f.priorite),
    notes: texte(f.notes),
    // Début souhaité (« à réception de la carte », une date…) : gardé, la nouvelle tâche ne part pas plus tôt
    ...(texte(objet(f.debut).quand) && texte(objet(f.debut).quand) !== "maintenant"
      ? { debut: texte(objet(f.debut).quand), debut_valeur: texte(objet(f.debut).valeur) } : {}),
    // « La commande est-elle déjà partie ? » (choix 5) et le sous-dossier lentilles
    commande_partie: vente.commandePartie === true ? "oui" : vente.commandePartie === false ? "non" : "",
    avec_lentilles: vente.avecLentilles === true ? "on" : "",
  };
  // Informations demandées par le point de départ (hors téléphone, mutuelle, plateforme et notes, qui ont leur champ)
  for (const [nom, valeur] of Object.entries(objet(vente.informations))) {
    if (!(INFOS_DEPART as readonly string[]).includes(nom)) v[cleExigence("information", nom)] = texte(valeur);
  }
  // Réponses aux questions ajoutées par la créatrice (un choix multiple en a plusieurs)
  for (const r of Array.isArray(vente.questionsAjoutees) ? vente.questionsAjoutees : []) {
    const q = objet(r), id = texte(q.id);
    if (!id) continue;
    v[nomQuestion(id)] = Array.isArray(q.valeur) ? q.valeur.map(texte).filter(Boolean) : texte(q.valeur);
  }
  for (const s of SUITES_APRES_ACCORD) v[s.champ] = texte(suites[s.id]);
  for (const oeil of ["od", "og"] as const) {
    const d = objet(detail[oeil]);
    for (const mesure of ["sphere", "cylindre", "axe", "addition"]) v[`${oeil}_${mesure}`] = texte(d[mesure]);
  }
  const equipements = Array.isArray(f.equipements) ? f.equipements.map(texte).filter(Boolean) : [];
  if (equipements.length) v.equipements = equipements;
  return Object.fromEntries(Object.entries(v).filter(([, x]) => (Array.isArray(x) ? x.length > 0 : x !== "")));
}

/** Une paire de verres enregistrée dans la vente (« Miya commande les verres »), pour rouvrir la commande telle quelle. */
export type PaireEnregistree = {
  source: "ordonnance" | "autre"; transition: string; couleur: string; antireflet: string; instructions: string;
  /** Mesures d'une « autre correction », par nom d'envoi sans le préfixe de la paire (« od_sphere »…). */
  mesures: Record<string, string>;
};

/** Les paires de verres de la vente (`champs.vente.commande.paires`), dans l'ordre ; vide si Miya ne commande pas. */
export function pairesDuDossier(champs: unknown): PaireEnregistree[] {
  const paires = objet(objet(objet(champs).vente).commande).paires;
  if (!Array.isArray(paires)) return [];
  return paires.map(objet).filter((p) => p.source === "ordonnance" || p.source === "autre").map((p) => {
    const mesures: Record<string, string> = {};
    for (const oeil of ["od", "og"] as const) {
      const o = objet(p[oeil]);
      for (const m of ["sphere", "cylindre", "axe", "addition"]) if (texte(o[m])) mesures[`${oeil}_${m}`] = texte(o[m]);
    }
    return { source: p.source as PaireEnregistree["source"], transition: texte(p.transition), couleur: texte(p.couleur),
      antireflet: texte(p.antireflet), instructions: texte(p.instructions), mesures };
  });
}

/** Les noms d'envoi des sous-pages de « Un dossier à la fois », avec leur sous-page. */
const PAGE_DU_NOM = new Map<string, IdPage>(IDS_CHAMPS.flatMap((id) => {
  const page = CHAMPS_VENTE[id].page as IdPage;
  const un = RUBRIQUES_VENTE.some((r) => r.ecran === "un" && r.pages.some((p) => p.id === page));
  return un ? (CHAMPS_VENTE[id].noms as readonly string[]).filter((n) => !n.includes("*")).map((n): [string, IdPage] => [n, page]) : [];
}));

/**
 * Jamais repris par le serveur : envoyés à chaque fois par l'écran, ou réglés par une case (une case décochée n'est
 * pas envoyée : la reprendre la recocherait), ou propres à la nouvelle tâche.
 */
const JAMAIS_REPRIS = new Set(["choix", "commande_partie", "mode", "vente_id", "dossier_id", "debut", "debut_valeur", "priorite",
  "type", "type_optique", "couverture", "rechercher_garanties", "apres_garanties", "responsable_verres",
  "avec_lentilles", "valider_avant_envoi", "equipements", "notes"]);

/**
 * Avant de relire un changement de tâche : ce que le dossier sait et que l'écran n'a pas présenté est remis dans le
 * formulaire, pour que rien ne se perde. Repris seulement : les champs d'une sous-page que le nouveau point de départ
 * ne montre pas, et « Ce qui est déjà fait » (demande, accord, facture), que l'écran ne montre que selon le départ.
 * Un champ présenté garde la valeur envoyée (préremplie par l'écran, puis éventuellement corrigée). Une correction en
 * texte (ancien dossier) n'est reprise que si aucune mesure n'est saisie pour cet œil. Rend les noms repris.
 */
export function completerFormulaire(form: FormData, valeurs: ValeursDossier, visibles: readonly IdPage[]): string[] {
  const repris: string[] = [];
  for (const [nom, valeur] of Object.entries(valeurs)) {
    if (form.has(nom) || JAMAIS_REPRIS.has(nom) || typeof valeur !== "string") continue;
    if (nom === "od" || nom === "og") {
      if (["sphere", "cylindre", "axe", "addition"].some((m) => String(form.get(`${nom}_${m}`) ?? "").trim())) continue;
    } else {
      const page = PAGE_DU_NOM.get(nom);
      if (!page || (visibles.includes(page) && page !== "mutuelle.existant")) continue;
    }
    form.set(nom, valeur);
    repris.push(nom);
  }
  return repris;
}

/**
 * Le type des pièces déjà rangées dans le dossier : ancien nom « Carte mutuelle - carte.pdf » (le type choisi écrit
 * devant), genre enregistré (documents rangés depuis le 23/12), sinon nom clair « MARTIN SOPHIE CARTE MUTUELLE LUNETTES
 * 2026.jpg » (genre ou type libre « ATTESTATION C2S » écrit dans le nom). Un nom quelconque (« photo.jpg ») ne compte pas.
 */
export function typesDesDocuments(docs: readonly (string | { nom: string; genre?: string | null })[]): string[] {
  const connus = [...new Set<string>([...TYPES_PIECE_VENTE, ...DOCS_DEPART, "Ordonnance"])];
  // Les types qui ne sont pas un genre de la table : écrits tels quels dans le nom (« ATTESTATION C2S », « DECOMPTE »)
  const libres = connus.filter((t) => t !== "Autre" && sujetDuTypePiece(t).genre === "autre");
  return [...new Set(docs.flatMap((d) => {
    const n = typeof d === "string" ? d : String(d.nom ?? "");
    const enregistre = typeof d === "string" ? null : d.genre ?? null;
    const t = n.split(" - ")[0]?.trim() ?? "";
    if (n.includes(" - ") && connus.includes(t)) return [t];
    const genre = estGenreDocument(enregistre) ? enregistre : null;
    const clair = NOM_CLAIR.test(n.trim());
    if (clair && (!genre || genre === "autre")) {
      const libre = libres.find((x) => nomClairDit(n, x));
      if (libre) return [libre];
    }
    const libelle = libelleGenre(genre ?? (clair ? genreDuNom(n) : null));
    return libelle && connus.includes(libelle) ? [libelle] : [];
  }))];
}

/** Le type d'une pièce attendu par un départ est-il déjà là ? (« Ordonnance lunettes » est rangée « Ordonnance ».) */
export function pieceDejaLa(type: string, types: readonly string[]): boolean {
  return types.includes(type) || (/^ordonnance\b/i.test(type) && types.includes("Ordonnance"));
}

// ---------------------------------------------------------------- Missions du dossier au moment du changement

/** Pas encore commencées : annulées par le changement (rien n'a été fait, rien n'est dit au robot). */
export const MISSIONS_NON_COMMENCEES = ["a_valider", "en_attente"] as const;
/** Miya y travaille : le changement est refusé tant qu'elle n'est pas arrêtée. */
export const MISSIONS_AU_TRAVAIL = ["en_cours", "prise_en_main"] as const;
/**
 * Miya attend une réponse, un document ou du budget, ou la mission est en pause : elle n'est pas finie et peut reprendre
 * avec l'ancienne tâche (et une nouvelle mission de la même opération ne serait pas créée). Le changement est refusé
 * tant qu'elle existe.
 */
export const MISSIONS_EN_PAUSE = ["besoin_humain", "attente_document", "pause_budget", "en_pause"] as const;
export const MESSAGE_MIYA_AU_TRAVAIL =
  "Miya travaille sur ce dossier. Arrêtez-la d’abord (« Arrêter » dans la vue en direct), puis changez de tâche.";

/** Le refus quand une mission attend encore (réponse, document, validation, budget) : comment la clore d'abord. */
export function messageMissionsEnAttente(titres: readonly string[]): string {
  const noms = titres.map((t) => `« ${t || "Mission"} »`).join(", ");
  return `Miya n’a pas fini ${noms} : elle attend votre réponse, un document, une validation ou du budget, ou elle est en pause, et a peut-être déjà commencé. `
    + "Terminez cette mission (répondez-lui, validez-la ou reprenez-la) ou supprimez-la depuis « Missions », puis changez de tâche.";
}

export type MissionDuDossier = {
  id: string; titre?: string | null; statut: string; resultat?: unknown; journal?: unknown; donnees?: unknown; updated_at?: string | null;
};

/**
 * Une mission « en attente » ou « à valider » que le robot a déjà commencée : elle a un journal, un état de reprise
 * (mission relancée) ou un geste à valider (arrêtée avant « Envoyer »). Elle n'est jamais annulée à la place de l'opticien.
 */
export function missionCommencee(m: Pick<MissionDuDossier, "journal" | "donnees">): boolean {
  const d = objet(m.donnees);
  return (Array.isArray(m.journal) && m.journal.length > 0) || Object.keys(objet(d.reprise)).length > 0 || Object.keys(objet(d.validation_geste)).length > 0;
}

export function repartirMissions<T extends MissionDuDossier>(missions: readonly T[]) {
  const dans = (l: readonly string[], m: T) => l.includes(m.statut);
  const nonCommencee = (m: T) => dans(MISSIONS_NON_COMMENCEES, m) && !missionCommencee(m);
  const enAttente = (m: T) => dans(MISSIONS_EN_PAUSE, m) || (dans(MISSIONS_NON_COMMENCEES, m) && missionCommencee(m));
  return {
    aAnnuler: missions.filter(nonCommencee),
    auTravail: missions.filter((m) => dans(MISSIONS_AU_TRAVAIL, m)),
    /** Pas finies : le changement est refusé tant qu'elles existent (messageMissionsEnAttente). */
    enAttente: missions.filter(enAttente),
    gardees: missions.filter((m) => !nonCommencee(m) && !dans(MISSIONS_AU_TRAVAIL, m) && !enAttente(m)),
  };
}

/**
 * Le choix de « Où en est le dossier ? » de la tâche actuelle : celui enregistré dans la vente, sinon, pour un point de
 * départ publié par la créatrice (aucun choix enregistré), « point:<id> » comme la liste le propose. "" sinon.
 */
export function choixActuelDe(champs: unknown): string {
  const vente = objet(objet(champs).vente);
  if (texte(vente.choix)) return texte(vente.choix);
  const premier = Array.isArray(vente.points) ? texte(objet(vente.points[0]).id) : "";
  return premier ? `${PREFIXE_POINT}${premier}` : "";
}

/** Raison écrite dans une mission annulée par un changement de tâche. */
export const raisonRemplacement = (nouvelle: string) => `Remplacée par « ${nouvelle} »`;

const court = (s: string, max = 240) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/**
 * Le compte rendu court des missions finies, pour que la nouvelle tâche ne refasse rien. « Déjà réalisé » : seulement
 * les missions terminées, ou arrêtées après avoir agi (journal). Une mission annulée sans rien faire (aucune étape, ou
 * remplacée par un changement) n'y figure pas. Une mission en échec n'a peut-être rien fait : elle est à part, comme
 * une tentative à vérifier, jamais comme un travail fait.
 */
export function compteRenduMissions(missions: readonly MissionDuDossier[]): string {
  const ligne = (m: MissionDuDossier, etat: string, ce: string) => `- « ${texte(m.titre) || "Mission"} » (${etat}) : ${court(ce.replace(/\s+/g, " "))}`;
  const faites: string[] = [], tentees: string[] = [];
  for (const m of missions) {
    const r = objet(m.resultat);
    const journal = Array.isArray(m.journal) ? (m.journal as unknown[]).map((e) => texte(objet(e).texte)).filter(Boolean) : [];
    if (m.statut === "terminee") {
      const ce = texte(r.resume) || texte(r.message) || journal.at(-1);
      if (ce) faites.push(ligne(m, "terminée", ce));
    } else if (m.statut === "annulee") {
      if (!journal.length || texte(r.raison).startsWith("Remplacée par")) continue;
      faites.push(ligne(m, "arrêtée en cours de route", journal.at(-1) ?? ""));
    } else if (m.statut === "echec") {
      const ce = texte(r.erreur) || texte(r.raison) || journal.at(-1);
      if (ce) tentees.push(ligne(m, "en échec", ce));
    }
  }
  return [
    faites.length && `Déjà réalisé sur ce dossier avant le changement de tâche (ne le refais pas, vérifie seulement l’état réel) :\n${faites.slice(0, 6).join("\n")}`,
    tentees.length && `Tentatives non abouties avant le changement de tâche (rien n’est sûr : vérifie l’état réel avant d’agir) :\n${tentees.slice(0, 4).join("\n")}`,
  ].filter(Boolean).join("\n\n");
}

/** Notes pour Miya de la nouvelle tâche : celles du dossier, puis ce qui est déjà réalisé (une seule fois). */
export function notesAvecDejaRealise(notes: string, compteRendu: string, max = 2000): string {
  const n = notes.trim();
  if (!compteRendu || n.includes(compteRendu)) return n.slice(0, max);
  return [n, compteRendu].filter(Boolean).join("\n\n").slice(0, max);
}

/** La phrase de la conversation du dossier. */
export function noteChangement(avant: string, apres: string): string {
  return avant && avant !== apres ? `Tâche changée : « ${avant} » → « ${apres} ».` : `Tâche modifiée : « ${apres} ».`;
}

/** Le titre du dossier après un changement : inchangé, sauf si l'opticien a corrigé le nom ou le prénom. */
export function titreApresChangement(ancien: string, prerempli: ValeursDossier, saisi: { nom: string; prenom: string }, nouveau: string): string {
  const pareil = (a: unknown, b: string) => texte(a) === b.trim();
  return pareil(prerempli.nom, saisi.nom) && pareil(prerempli.prenom, saisi.prenom) ? ancien || nouveau : nouveau || ancien;
}

// ---------------------------------------------------------------- Délai avant que Miya commence

/** Réglage du magasin (`magasins.parametres`), en minutes. */
export const CLE_DELAI_DEPART = "delai_depart_minutes";
export const DELAI_DEPART_DEFAUT = 2;
export const DELAI_DEPART_MAX = 60;

/** Le délai réglé par le magasin (défaut 2 minutes ; 0 = tout de suite). Une valeur illisible vaut le défaut. */
export function lireDelaiDepart(parametres: unknown): number {
  const v = objet(parametres)[CLE_DELAI_DEPART];
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= DELAI_DEPART_MAX ? n : DELAI_DEPART_DEFAUT;
}

/** Une saisie de l'écran Réglages : un nombre entier de minutes de 0 à 60, sinon null. */
export function lireDelaiSaisi(saisie: string): number | null {
  const s = saisie.trim();
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n <= DELAI_DEPART_MAX ? n : null;
}

/** `donnees.pas_avant` d'une mission confiée maintenant : maintenant + délai, ou null sans délai. */
export function pasAvantDe(maintenant: Date, minutes: number): string | null {
  return minutes > 0 ? new Date(maintenant.getTime() + minutes * 60_000).toISOString() : null;
}

/** « Changer de tâche » ou « Modifier » pendant le délai : la mission attend au moins ce temps de plus, le temps de la saisie. */
export const DELAI_MODIFICATION_MINUTES = 30;

/**
 * `donnees.pas_avant` pendant une modification : repoussé à maintenant + 30 minutes, jamais avancé (un départ prévu
 * plus tard le reste). Sans heure lisible, maintenant + 30 minutes.
 */
export function pasAvantPendantModification(pasAvant: unknown, maintenant: Date): string {
  const repousse = maintenant.getTime() + DELAI_MODIFICATION_MINUTES * 60_000;
  const actuel = typeof pasAvant === "string" ? Date.parse(pasAvant) : NaN;
  return new Date(Number.isFinite(actuel) && actuel > repousse ? actuel : repousse).toISOString();
}

/** Millisecondes avant que Miya puisse commencer (0 si l'heure est passée ou illisible). */
export function resteAvantDepart(pasAvant: unknown, maintenant: number): number {
  const t = typeof pasAvant === "string" ? Date.parse(pasAvant) : NaN;
  return Number.isFinite(t) ? Math.max(0, t - maintenant) : 0;
}

/** « 1 min 40 », « 40 s », « 2 min ». */
export function libelleCompteARebours(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(s / 60), sec = s % 60;
  if (!min) return `${sec} s`;
  return sec ? `${min} min ${String(sec).padStart(2, "0")}` : `${min} min`;
}

// ---------------------------------------------------------------- Étape et tâche liées

/**
 * Un changement d'étape fait à la main (« Changer d'étape », glisser-déposer) ou par la conversation, sur un dossier qui
 * a une vente : `champs.etape_changee`. Seul ce changement-là ouvre la proposition de tâche (une étape avancée par Miya
 * elle-même ne propose rien). « Non, garder » le marque `gardee` : la proposition ne revient pas pour ce changement.
 */
export const CLE_ETAPE_CHANGEE = "etape_changee";
export type EtapeChangee = { de: string | null; vers: string; le: string; par: "opticien" | "conversation"; gardee?: true };

/** Les champs du dossier avec le changement d'étape noté ; null si le dossier n'a pas de vente (rien à noter). */
export function champsAvecEtapeChangee(champs: unknown, de: string | null, vers: string, par: EtapeChangee["par"], maintenant: Date): Record<string, unknown> | null {
  const c = objet(champs);
  if (!objet(c.vente).point || de === vers) return null;
  const marque: EtapeChangee = { de, vers, le: maintenant.toISOString(), par };
  return { ...c, [CLE_ETAPE_CHANGEE]: marque };
}

/**
 * Le même changement noté aussi sur un dossier SANS vente (conversation du dossier) : la trace sert au classement
 * « À facturer » après l'accord (lib/a-facturer-apres-accord.ts), qui ne passe jamais outre un retour en arrière fait
 * par l'opticien. Sans vente, aucune tâche n'est proposée (propositionTache lit la vente). null si l'étape ne change pas.
 */
export function champsAvecEtapeNotee(champs: unknown, de: string | null, vers: string, par: EtapeChangee["par"], maintenant: Date): Record<string, unknown> | null {
  if (de === vers) return null;
  const marque: EtapeChangee = { de, vers, le: maintenant.toISOString(), par };
  return champsAvecEtapeChangee(champs, de, vers, par, maintenant) ?? { ...objet(champs), [CLE_ETAPE_CHANGEE]: marque };
}

/** « Non, garder » : les champs avec le changement en cours marqué gardé ; null s'il n'y a rien à garder pour cette étape. */
export function champsTacheGardee(champs: unknown, etape: string | null): Record<string, unknown> | null {
  const c = objet(champs), marque = objet(c[CLE_ETAPE_CHANGEE]);
  if (!etape || texte(marque.vers) !== etape || marque.gardee === true) return null;
  return { ...c, [CLE_ETAPE_CHANGEE]: { ...marque, gardee: true } };
}

/** Un choix de « Où en est le dossier ? » tel que la liste du magasin le donne (lib/departs.ts, choixPourMagasin). */
export type ChoixAvecEtape = Pick<ChoixPropose, "id" | "label" | "disponible" | "lignes" | "commandePartie" | "point">;

/**
 * Les étapes où un choix range le dossier à sa création, comme « Nouvelle vente » (creerVente) : l'étape d'entrée réglée
 * sur sa ligne, sinon celle du choix. Un départ publié sans étape d'entrée réglée n'en a pas (« Processus en cours »
 * par défaut ne désigne aucune étape). Choix 5 : une étape par réponse proposée à « La commande est-elle déjà partie ? ».
 */
export function etapesEntreeDuChoix(c: ChoixAvecEtape): string[] {
  if (!c.disponible) return [];
  if (c.point) {
    const e = etapeDuDepart(c.lignes[""], "");
    return e ? [e] : [];
  }
  const id = choixDepart(c.id)?.id;
  if (!id) return [];
  if (id === "commande") {
    return (["oui", "non"] as const).filter((r) => c.commandePartie?.[r])
      .map((r) => etapeDuDepart(c.lignes[r], etapeDuChoix(id, { commandePartie: r === "oui" })));
  }
  return [etapeDuDepart(c.lignes[""], etapeDuChoix(id))];
}

export type PropositionTache = {
  /** La nouvelle étape du dossier. */
  etape: string;
  /** Le nom de la tâche actuelle (point de départ de la vente), ou "". */
  actuelle: string;
  /** Les choix proposés au magasin dont l'étape d'entrée est la nouvelle étape (au plus 4). */
  candidats: { id: string; label: string }[];
};

/**
 * La proposition de la fiche : l'étape a été changée à la main ou par la conversation (et pas gardée), elle n'est plus
 * l'étape d'entrée de la tâche actuelle, et au moins un choix disponible pour le magasin entre à cette étape.
 * La tâche actuelle n'est jamais proposée. null sinon.
 */
export function propositionTache(champs: unknown, etape: string | null | undefined, choix: readonly ChoixAvecEtape[]): PropositionTache | null {
  const c = objet(champs), vente = objet(c.vente), point = objet(vente.point), marque = objet(c[CLE_ETAPE_CHANGEE]);
  if (!vente.point || !etape || texte(marque.vers) !== etape || marque.gardee === true) return null;
  if (texte(vente.etapeEntree) === etape) return null;
  const choixActuel = texte(vente.choix), pointActuel = texte(point.id);
  const candidats = choix
    .filter((x) => x.id !== choixActuel && !(x.point && x.point === pointActuel) && etapesEntreeDuChoix(x).includes(etape))
    .slice(0, 4).map((x) => ({ id: x.id, label: x.label }));
  return candidats.length ? { etape, actuelle: texte(point.nom), candidats } : null;
}

const guillemets = (s: string) => `« ${s} »`;
const listeOu = (noms: readonly string[]) => noms.length < 2 ? noms.join("") : `${noms.slice(0, -1).join(", ")} ou ${noms.at(-1)}`;

/** La question de la fiche : « Le dossier est passé à « À facturer ». Lancer « … » à la place de « … » ? » */
export function questionProposition(p: PropositionTache, libelleEtape: string): string {
  const place = p.actuelle ? `à la place de ${guillemets(p.actuelle)}` : "à la place de la tâche actuelle";
  const quoi = p.candidats.length === 1 ? guillemets(p.candidats[0].label) : "une de ces tâches";
  return `Le dossier est passé à ${guillemets(libelleEtape)}. Lancer ${quoi} ${place} ?`;
}

/** La même proposition, en une phrase, dans la réponse de la conversation (Miya ne lance rien elle-même). */
export function phraseProposition(p: PropositionTache, libelleEtape: string): string {
  const place = p.actuelle ? `à la place de ${guillemets(p.actuelle)}` : "à la place de la tâche actuelle";
  return `Le dossier est passé à ${guillemets(libelleEtape)} : pour lancer ${listeOu(p.candidats.map((x) => guillemets(x.label)))} ${place}, `
    + "choisissez « Changer de tâche » sur la fiche du dossier.";
}

// ---------------------------------------------------------------- Récapitulatif : tâche choisie par Miya, à confirmer

export const MESSAGE_TACHE_A_CONFIRMER =
  "La tâche a été choisie par Miya d’après votre message : cochez « C’est bien cette tâche » dans le récapitulatif, ou choisissez-en une autre.";

/**
 * La tâche (point de départ) a été choisie par Miya d'après la conversation (`choix_miya`, envoyé seulement tant que
 * l'opticien ne l'a pas choisie lui-même) et n'est pas confirmée (`tache_confirmee`) : « Préparer sans envoyer » et
 * « Confier à Miya » sont refusés. « Enregistrer en brouillon » reste toujours possible.
 */
export function tacheAConfirmer(form: Pick<FormData, "get">, mode: string | null): boolean {
  const miya = String(form.get("choix_miya") ?? "").trim();
  if (!miya || !mode || mode === "brouillon") return false;
  return miya === String(form.get("choix") ?? "").trim() && !form.get("tache_confirmee");
}
