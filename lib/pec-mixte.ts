// Équipement lunettes + lentilles d'un même client (demande de l'opticienne du 24/12, « Particularité Korelio ») :
// sur Korelio, une demande de prise en charge MIXTE (lunettes et lentilles ensemble) est permise dès le départ, mais une
// fois une prise en charge lunettes accordée à part, la demande lentilles doit attendre la facturation des lunettes.
// Rien n'est écrit pour Korelio dans le code : quatre réglages de « La norme » (fiche d'une plateforme ou d'une
// mutuelle, réservés à la créatrice, jamais demandés à l'opticien) décident, rangés dans cartes_catalogue.reponses :
//   pec_mixte                « Autorise les PEC mixtes lunettes et lentilles »        Oui / Non / À confirmer
//   pec_simultanees          « Autorise plusieurs PEC simultanées pour un même bénéficiaire » Oui / Non / À confirmer
//   deblocage_deuxieme_pec   « Condition de déblocage de la deuxième PEC »            Facturation / Paiement / Autre / Aucune
//   saisie_mixte             « Mode de saisie de l'équipement mixte dans le logiciel » (texte)
// Sans réponse, ou « À confirmer » : tout se passe exactement comme avant (deux dossiers, deux demandes).
// L'attente d'un dossier lentilles est rangée dans dossiers.attente ({ genre: "facturation_lunettes", … }) : l'étape
// du dossier ne change pas (« PEC à faire »), aucune mission de demande ne part tant qu'elle est là.
// Fonctions pures (tests/pec-mixte.test.ts), utilisées par le site ; la lecture en base est dans lib/pec-mixte-lecture.ts.
// Aucune dépendance au serveur : utilisé aussi par les écrans (état du dossier) et le robot.
import { memePlateforme } from "./facturation-portail";
import { ENTETE_REPRISE } from "./reprise-mission";

export const CLE_PEC_MIXTE = "pec_mixte";
export const CLE_PEC_SIMULTANEES = "pec_simultanees";
export const CLE_DEBLOCAGE = "deblocage_deuxieme_pec";
export const CLE_SAISIE_MIXTE = "saisie_mixte";
/** Les quatre réglages de « La norme » (mêmes clés que la migration 20270127_pec_mixte.sql). */
export const CLES_PEC_MIXTE = [CLE_PEC_MIXTE, CLE_PEC_SIMULTANEES, CLE_DEBLOCAGE, CLE_SAISIE_MIXTE] as const;
/** Les choix proposés pour les deux premiers réglages. */
export const CHOIX_OUI_NON_A_CONFIRMER = ["Oui", "Non", "À confirmer"] as const;
/** Les choix proposés pour la condition de déblocage. */
export const CHOIX_DEBLOCAGE = ["Facturation de la première", "Paiement de la première", "Autre condition", "Aucune"] as const;

export type Reponse3 = "oui" | "non" | "a_confirmer";
export type Deblocage = "facturation" | "paiement" | "autre" | "aucune";

/** La règle d'une plateforme (ou d'une mutuelle), telle que sa fiche la donne. */
export type RegleMixte = {
  /** Nom de la fiche (catalogue), sinon le nom donné par le dossier. */
  plateforme: string;
  noms: string[];
  mixte: Reponse3 | null;
  simultanees: Reponse3 | null;
  deblocage: Deblocage | null;
  /** « Mode de saisie de l'équipement mixte dans le logiciel » (texte de la fiche, sur une ligne), ou "". */
  saisie: string;
};

/** Ce qu'il faut d'une carte du catalogue (plateforme ou mutuelle) : son nom, ses réponses, la plateforme d'une mutuelle. */
export type CarteMixte = {
  plateforme_id?: string | null; mutuelle_id?: string | null; nom?: string | null; reponses?: unknown;
  /** Carte d'une mutuelle : la seule plateforme par laquelle elle passe (comme lib/facturation-portail.ts). */
  passe_par?: string | null;
};

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const brut = (v: unknown) => (Array.isArray(v) ? v.map(texte).filter(Boolean).join(" ") : typeof v === "boolean" ? (v ? "oui" : "non") : texte(v));
const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** « Oui », « Non », « À confirmer » (libellé du choix, ou valeur courte), sinon null. */
export function lireReponse3(v: unknown): Reponse3 | null {
  const t = sansAccent(brut(v)).replace(/[’']/g, " ").trim();
  if (!t) return null;
  if (/confirm|a verifier|je ne sais pas/.test(t)) return "a_confirmer";
  // « Non renseigné », « Non précisé », « Non connu »… : pas une réponse (un choix renommé ne devient jamais « Non »)
  if (/^non\s+(renseign|precis|connu|applicable|defini|communique|indique)/.test(t)) return null;
  if (/^(oui|yes|true)\b/.test(t)) return "oui";
  if (/^(non|no|false)\b/.test(t)) return "non";
  return null;
}

/** La condition de déblocage d'après le libellé du choix (tolérant), sinon null. */
export function lireDeblocage(v: unknown): Deblocage | null {
  const t = sansAccent(brut(v));
  if (!t) return null;
  if (/\baucun/.test(t)) return "aucune";
  if (/\b(paiement|payee?s?|regle|reglement)\b/.test(t)) return "paiement";
  if (/\bfactur/.test(t)) return "facturation";
  if (/\bautre/.test(t)) return "autre";
  return null;
}

/** La règle tirée d'une carte, ou null si aucun des quatre réglages n'est rempli. */
function regleDeLaCarte(c: CarteMixte, nom: string): RegleMixte | null {
  const r = objet(c.reponses);
  if (!CLES_PEC_MIXTE.some((k) => brut(r[k]))) return null;
  const plateforme = texte(c.nom) || nom.trim();
  const noms = [plateforme, nom.trim()].filter((x, i, l) => x && l.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  return {
    plateforme, noms,
    mixte: lireReponse3(r[CLE_PEC_MIXTE]), simultanees: lireReponse3(r[CLE_PEC_SIMULTANEES]), deblocage: lireDeblocage(r[CLE_DEBLOCAGE]),
    saisie: brut(r[CLE_SAISIE_MIXTE]).replace(/\s+/g, " ").slice(0, 600).trim(),
  };
}

const avecRegle = (cartes: readonly CarteMixte[]) => cartes.filter((c) => CLES_PEC_MIXTE.some((k) => brut(objet(c.reponses)[k])));

/**
 * La règle d'un dossier d'après les noms qu'il donne (même recherche que « Qui facture sur le portail ») : la première
 * plateforme nommée qui a une règle ; si le dossier ne nomme aucune plateforme, la mutuelle, puis la seule plateforme
 * par laquelle elle passe (`passe_par`). null : aucune règle, tout reste comme avant.
 */
export function regleMixte(noms: { plateformes: readonly string[]; mutuelles?: readonly string[] }, cartes: readonly CarteMixte[]): RegleMixte | null {
  const reglees = avecRegle(cartes);
  const plateformes = noms.plateformes.map((n) => n.trim()).filter(Boolean);
  const mutuelles = (noms.mutuelles ?? []).map((n) => n.trim()).filter(Boolean);
  for (const nom of plateformes.length ? plateformes : mutuelles) {
    const c = reglees.find((x) => memePlateforme(x.nom, nom));
    if (c) return regleDeLaCarte(c, nom);
  }
  if (plateformes.length) return null;
  for (const nom of mutuelles) {
    const carte = cartes.find((x) => !!x.mutuelle_id && !x.plateforme_id && texte(x.passe_par) && memePlateforme(x.nom, nom));
    const via = texte(carte?.passe_par);
    const c = via ? reglees.find((x) => !!x.plateforme_id && memePlateforme(x.nom, via)) : undefined;
    if (c) return regleDeLaCarte(c, via);
  }
  return null;
}

/**
 * Les règles à montrer au mode « Plusieurs dossiers » (lib/vente-lot.ts) : seulement les plateformes (ou mutuelles) dont
 * la règle change quelque chose pour un même client en lunettes et en lentilles, avec les mutuelles qui ne passent que
 * par elles. Aucune : le lot reste comme avant.
 */
export function reglesPourLot(cartes: readonly CarteMixte[]): { plateforme: string; noms: string[]; mixte: boolean; attente: boolean }[] {
  const regles: { plateforme: string; noms: string[]; mixte: boolean; attente: boolean }[] = [];
  for (const c of cartes) {
    const r = regleDeLaCarte(c, texte(c.nom));
    if (!r || !regleEnVigueur(r)) continue;
    const mixte = r.mixte === "oui", attente = attenteRequise(r);
    if (mixte || attente) regles.push({ plateforme: r.plateforme, noms: [r.plateforme], mixte, attente });
  }
  for (const c of cartes) {
    const via = texte(c.passe_par), nom = texte(c.nom);
    if (c.plateforme_id || !c.mutuelle_id || !via || !nom || regleDeLaCarte(c, nom)) continue;
    const cible = regles.find((x) => memePlateforme(x.plateforme, via));
    if (cible && !cible.noms.some((n) => n.toLowerCase() === nom.toLowerCase())) cible.noms.push(nom);
  }
  return regles;
}

/**
 * La règle change-t-elle quelque chose ? Seulement si « PEC mixtes » ou « PEC simultanées » a une réponse Oui ou Non.
 * « À confirmer » ou vide : le fonctionnement d'aujourd'hui.
 */
export function regleEnVigueur(r: RegleMixte | null | undefined): r is RegleMixte {
  return !!r && (r.mixte === "oui" || r.mixte === "non" || r.simultanees === "oui" || r.simultanees === "non");
}

/**
 * La règle change-t-elle vraiment ce que Miya fait ? Seulement « PEC mixtes » = Oui (une seule demande), ou une deuxième
 * demande qui attend (attenteRequise). « PEC mixtes » = Non ou « PEC simultanées » = Oui décrivent le fonctionnement
 * d'aujourd'hui : rien ne change, aucune consigne n'est ajoutée aux missions de cette plateforme.
 */
export const regleAgit = (r: RegleMixte | null | undefined): r is RegleMixte => regleEnVigueur(r) && (r.mixte === "oui" || attenteRequise(r));

/**
 * La deuxième demande doit-elle attendre ? « PEC simultanées » = Non, et une condition de déblocage autre que « Aucune »
 * (sans condition renseignée, l'attente ne se lève qu'à la main).
 */
export const attenteRequise = (r: RegleMixte | null | undefined): boolean => !!r && r.simultanees === "non" && r.deblocage !== "aucune";

/**
 * Ce que le site fait d'une vente lunettes avec lentilles :
 * - « mixte » : la plateforme autorise les demandes mixtes, un seul dossier et une seule demande ;
 * - « enfant_en_attente » : pas de demande mixte et pas deux demandes en même temps, le sous-dossier lentilles attend ;
 * - « comme_avant » : sans règle (ou « À confirmer »), deux dossiers et deux demandes, exactement comme aujourd'hui.
 */
export function decisionVente(r: RegleMixte | null | undefined, v: { lunettes: boolean; lentilles: boolean }): "mixte" | "enfant_en_attente" | "comme_avant" {
  if (!v.lunettes || !v.lentilles || !regleEnVigueur(r)) return "comme_avant";
  if (r.mixte === "oui") return "mixte";
  if (attenteRequise(r)) return "enfant_en_attente";
  return "comme_avant";
}

// ---------------------------------------------------------------------------
// La condition de déblocage
// ---------------------------------------------------------------------------
/**
 * Statuts d'une facture qui prouvent à eux seuls qu'elle est partie : envoyée, ou entièrement payée. « Payée en partie »
 * (le reste à charge du client suffit) et « en retard » (l'échéance seule) ne prouvent aucun dépôt sur la plateforme.
 */
const FACTURE_PARTIE = ["envoyee", "payee"];
type FactureLue = { statut?: string | null; details?: unknown; date_emission?: string | null };
/** Ce que le site sait du dossier lunettes : ses demandes, une demande en cours, ses factures, son étape. */
export type EtatLunettes = {
  pecs: readonly { statut?: string | null }[]; missionPecEnCours?: boolean; factures: readonly FactureLue[]; etape?: string | null;
};

/** Une demande de prise en charge lunettes en cours ou faite (envoyée, accordée, ou une mission qui la fait). */
export const pecLunettesActive = (e: EtatLunettes): boolean =>
  !!e.missionPecEnCours || e.pecs.some((p) => p.statut === "envoyee" || p.statut === "accordee");

/**
 * La date de dépôt ou d'envoi d'une facture partie (details.envoi_mutuelle « envoyee » avec sa date), sinon null : la
 * même condition que depotDeLaFacture (lib/date-depot.ts, vérifié par tests/pec-mixte.test.ts).
 */
export function dateDeDepot(details: unknown): string | null {
  const d = objet(details);
  const le = texte(d.envoyee_le).slice(0, 10);
  return d.envoi_mutuelle === "envoyee" && /^\d{4}-\d{2}-\d{2}$/.test(le) ? le : null;
}

/** Facture encore « à faire » sur la plateforme ou à envoyer (details.envoi_mutuelle = a_faire, comme lib/fiche-dossier.ts). */
const factureAFaire = (f: FactureLue) => objet(f.details).envoi_mutuelle === "a_faire";
const facturePartie = (f: FactureLue) => !["brouillon", "annulee"].includes(texte(f.statut)) && !factureAFaire(f)
  && (!!dateDeDepot(f.details) || FACTURE_PARTIE.includes(texte(f.statut)));

/**
 * La condition de déblocage est-elle remplie ? Facturation : une facture des lunettes partie (dépôt ou envoi noté, statut
 * « envoyée » ou entièrement « payée » ; jamais une facture encore à faire sur la plateforme, « émise », « payée en
 * partie » ou « en retard » sans dépôt noté), ou le dossier « Payé ». Paiement : une facture entièrement payée (pas
 * encore à faire sur la plateforme), ou le dossier « Payé ». « Autre condition » ou condition non précisée : jamais toute seule (l'opticien lève l'attente).
 * « Aucune » : rien à attendre. Un accord ne vaut ni commande ni facture : il ne débloque jamais rien.
 */
export function conditionRemplie(condition: Deblocage | null, e: Pick<EtatLunettes, "factures" | "etape">): { remplie: boolean; le: string | null } {
  if (condition === "aucune") return { remplie: true, le: null };
  const paye = e.etape === "paye";
  if (condition === "facturation") {
    const parties = e.factures.filter(facturePartie);
    const le = parties.map((f) => dateDeDepot(f.details) ?? "").filter(Boolean).sort().pop() ?? null;
    return { remplie: parties.length > 0 || paye, le };
  }
  if (condition === "paiement") return { remplie: paye || e.factures.some((f) => texte(f.statut) === "payee" && !factureAFaire(f)), le: null };
  return { remplie: false, le: null };
}

/**
 * La demande lentilles doit-elle attendre, à cause d'une demande lunettes à part ? La règle l'exige, une demande
 * lunettes est en cours ou faite, et la condition de déblocage n'est pas remplie.
 */
export function blocageLentilles(r: RegleMixte | null | undefined, e: EtatLunettes): boolean {
  return attenteRequise(r) && pecLunettesActive(e) && !conditionRemplie(r!.deblocage, e).remplie;
}

// ---------------------------------------------------------------------------
// L'attente rangée dans dossiers.attente
// ---------------------------------------------------------------------------
export const GENRE_ATTENTE_LUNETTES = "facturation_lunettes";
/** L'attente levée (par l'opticien ou par Miya) : gardée pour ne pas la reposer, sans rien bloquer. */
export const GENRE_ATTENTE_LEVEE = "facturation_lunettes_levee";

export type AttenteLunettes = {
  genre: typeof GENRE_ATTENTE_LUNETTES;
  /** Le dossier lunettes dans Miya dont la facturation débloque ; null : lunettes faites hors de Miya (déblocage à la main). */
  dossier_lunettes: string | null;
  plateforme: string;
  condition: Deblocage | null;
  depuis: string;
  /** D'où vient l'attente : la vente (sous-dossier), une ligne de vente (lentilles plus tard, lot), l'historique lu par Miya. */
  source: "vente" | "lentilles" | "historique";
  /** La mission qui a lu l'historique (source « historique »). */
  mission_id?: string;
};

export function attenteLunettes(o: {
  regle: RegleMixte; dossierLunettes: string | null; source: AttenteLunettes["source"]; maintenant: Date; missionId?: string | null;
}): AttenteLunettes {
  return {
    genre: GENRE_ATTENTE_LUNETTES, dossier_lunettes: o.dossierLunettes, plateforme: o.regle.plateforme, condition: o.regle.deblocage,
    depuis: o.maintenant.toISOString(), source: o.source, ...(o.missionId ? { mission_id: o.missionId } : {}),
  };
}

function lireAttente(v: unknown): AttenteLunettes | null {
  const a = objet(v);
  if (a.genre !== GENRE_ATTENTE_LUNETTES) return null;
  const condition = (["facturation", "paiement", "autre", "aucune"] as const).find((c) => c === a.condition) ?? null;
  const source = (["vente", "lentilles", "historique"] as const).find((s) => s === a.source) ?? "vente";
  return {
    genre: GENRE_ATTENTE_LUNETTES, dossier_lunettes: texte(a.dossier_lunettes) || null, plateforme: texte(a.plateforme),
    condition, depuis: texte(a.depuis), source, ...(texte(a.mission_id) ? { mission_id: texte(a.mission_id) } : {}),
  };
}

/**
 * L'attente « facturation des lunettes » du dossier, ou null. Aussi quand le dossier est passé « En attente de
 * document » entre-temps : l'attente des lunettes est alors gardée dans `attente.lunettes`.
 */
export function attenteFacturationLunettes(attente: unknown): AttenteLunettes | null {
  return lireAttente(attente) ?? lireAttente(objet(attente).lunettes);
}

/**
 * Ce qui reste dans dossiers.attente quand l'attente d'un document se termine : l'attente des lunettes qu'elle avait
 * gardée (attente.lunettes), sinon null comme avant.
 */
export function attenteApresDocument(attente: unknown): AttenteLunettes | null {
  // Aux deux niveaux : rangée dans l'attente du document, ou en tête (étape changée à la main pendant l'attente)
  return lireAttente(attente) ?? lireAttente(objet(attente).lunettes);
}

/**
 * L'attente du dossier est-elle, en tête, celle des lunettes (et non celle d'un document) ? Une reprise sur document ne
 * la traite jamais comme une attente de document (dossier passé à la main « Sans suite » ou « En attente de document »).
 */
export const attenteLunettesEnTete = (attente: unknown): boolean => !!lireAttente(attente);

/** Un dossier « Clos » ou « Sans suite » : aucune demande lentilles ne part pour lui, son attente ne s'affiche plus. */
export const dossierFerme = (etape: string | null | undefined): boolean => ["clos", "sans_suite"].includes(texte(etape));

/**
 * L'attente d'un document posée sur un dossier qui attendait déjà la facturation des lunettes : l'attente des lunettes
 * est gardée dedans (rien ne la perd). Toute autre attente : la nouvelle telle quelle.
 */
export function attenteDocumentAvecLunettes<T extends Record<string, unknown>>(nouvelle: T, avant: unknown): T | (T & { lunettes: AttenteLunettes }) {
  const lunettes = attenteFacturationLunettes(avant);
  return lunettes ? { ...nouvelle, lunettes } : nouvelle;
}

/** L'attente levée : gardée sous un autre genre (rien ne la repose, rien ne bloque). */
export function attenteLevee(a: AttenteLunettes, o: { le: Date; par: "opticien" | "miya"; motif: string }) {
  return { genre: GENRE_ATTENTE_LEVEE, levee_le: o.le.toISOString(), par: o.par, motif: o.motif, avant: a };
}

/** « En attente de facturation des lunettes » (le statut demandé par l'opticienne), ou du paiement. */
export function libelleAttente(a: Pick<AttenteLunettes, "condition">): string {
  return a.condition === "paiement" ? "En attente du paiement des lunettes" : "En attente de facturation des lunettes";
}

/** Ce qui débloquera la demande, en une phrase pour l'opticien. */
export function phraseDeblocage(a: Pick<AttenteLunettes, "condition" | "dossier_lunettes" | "plateforme">): string {
  const p = a.plateforme ? ` sur ${a.plateforme}` : "";
  if (!a.dossier_lunettes || a.condition === "autre" || !a.condition) {
    return `Miya ne peut pas voir elle-même quand la demande lentilles devient possible${p} : cliquez « Les lunettes sont facturées » quand c'est le cas.`;
  }
  return a.condition === "paiement"
    ? `La demande lentilles partira toute seule dès que les lunettes seront payées. Vous pouvez aussi cliquer « Les lunettes sont facturées ».`
    : `La demande lentilles partira toute seule dès que les lunettes seront facturées${p}. Vous pouvez aussi cliquer « Les lunettes sont facturées ».`;
}

/**
 * La « Prochaine action » de la fiche pendant l'attente (carte « Où en est le dossier », 90 signes au plus : la
 * plateforme est déjà sur la ligne « État »).
 */
export function prochaineActionAttente(a: Pick<AttenteLunettes, "condition">): string {
  return `Attendre ${a.condition === "paiement" ? "le paiement" : "la facturation"} des lunettes, ou cliquer « Les lunettes sont facturées ».`;
}

/** Ce que l'opticien lit quand une demande n'est pas lancée sur un dossier en attente. */
export function messageAttenteLunettes(a: Pick<AttenteLunettes, "condition" | "dossier_lunettes" | "plateforme">): string {
  const p = a.plateforme ? ` (${a.plateforme})` : "";
  const quoi = a.condition === "paiement" ? "le paiement des lunettes" : "la facturation des lunettes";
  return `Ce dossier lentilles attend ${quoi}${p} : je ne lance pas de demande de prise en charge maintenant. ${phraseDeblocage(a)}`;
}

/** La mission engage-t-elle une demande de prise en charge (opération principale ou une des autres) ? */
export const demandeUnePec = (ops: { principale: string | null; autres: readonly string[] }): boolean =>
  ops.principale === "auto.pec" || ops.autres.includes("auto.pec");

/**
 * La mission peut-elle faire une demande de prise en charge ? Opérations connues (parcours publié, départ de vente,
 * ancienne mission « envoyer la PEC ») : d'après elles. Action inconnue (toutes les opérations par prudence) : d'après
 * son titre (« Demande de prise en charge », « PEC », « tiers payant »), sauf annulation et suivi.
 */
export function engageUnePec(o: { operations: { principale: string | null; autres: readonly string[] } | null; titre?: string | null }): boolean {
  if (o.operations) return demandeUnePec(o.operations);
  const t = sansAccent(texte(o.titre)).replace(/[’']/g, " ");
  return /\b(pec|prises? en charge|tiers payant)\b/.test(t) && !/\b(annul\w*|suivi|suivre|relance\w*|refus\w*)\b/.test(t);
}

// ---------------------------------------------------------------------------
// Même bénéficiaire
// ---------------------------------------------------------------------------
/** Le nom du client ramené à l'essentiel (« DUPONT Marie » = « Marie Dupont »). */
export function cleBeneficiaire(titre: string | null | undefined): string {
  return sansAccent(texte(titre)).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).sort().join(" ");
}

/** La date de naissance connue d'un dossier (fiche de la vente, ou champ du dossier), AAAA-MM-JJ ou "". */
export function naissanceDuDossier(champs: unknown): string {
  const c = objet(champs);
  const v = texte(objet(objet(objet(c.vente).fiche).client).naissance) || texte(c.date_naissance);
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "";
}

/** Ce qui distingue deux clients du même nom : date de naissance, n° de la fiche client du logiciel, téléphone. */
export type IdentiteClient = { naissance?: string; numeroClient?: string; telephone?: string };

/** L'identité connue d'un dossier (fiche de la vente, ou champs du dossier) : seulement les valeurs présentes. */
export function identiteDuDossier(champs: unknown): IdentiteClient {
  const c = objet(champs);
  const client = objet(objet(objet(c.vente).fiche).client);
  const naissance = naissanceDuDossier(champs);
  const numeroClient = texte(client.numeroClient) || texte(c.numero_client);
  const telephone = texte(client.telephone) || texte(c.telephone);
  return { ...(naissance ? { naissance } : {}), ...(numeroClient ? { numeroClient } : {}), ...(telephone ? { telephone } : {}) };
}

/** Le téléphone ramené à ses 9 derniers chiffres (« +33 6… » = « 06… ») ; "" s'il en a moins. */
const neufChiffres = (t: string | undefined) => { const c = (t ?? "").replace(/\D+/g, ""); return c.length >= 9 ? c.slice(-9) : ""; };

/**
 * Deux dossiers du même bénéficiaire : même nom (dans n'importe quel ordre), puis, dans cet ordre, la première chose
 * connue des deux côtés décide : date de naissance, n° de fiche client du logiciel, téléphone. Rien de connu des deux
 * côtés : le nom seul (le robot vérifie ensuite dans le logiciel).
 */
export function memeBeneficiaire(a: { titre: string | null | undefined } & IdentiteClient, b: { titre: string | null | undefined } & IdentiteClient): boolean {
  const ka = cleBeneficiaire(a.titre);
  if (!ka || ka !== cleBeneficiaire(b.titre)) return false;
  if (a.naissance && b.naissance) return a.naissance === b.naissance;
  const na = sansAccent(texte(a.numeroClient)).replace(/\s+/g, ""), nb = sansAccent(texte(b.numeroClient)).replace(/\s+/g, "");
  if (na && nb) return na === nb;
  const ta = neufChiffres(a.telephone), tb = neufChiffres(b.telephone);
  if (ta && tb) return ta === tb;
  return true;
}

/** Le dossier est-il un dossier lunettes (tout type sauf « Lentilles ») ? */
export const dossierLunettes = (type: string | null | undefined): boolean => texte(type) !== "Lentilles";

// ---------------------------------------------------------------------------
// Ce que le robot reçoit (texte écrit par le site dans missions.instructions : lisible par tout robot)
// ---------------------------------------------------------------------------
export type SituationMixte = "mixte" | "lentilles" | "lunettes";
const DEBUT = "CONSIGNE PRIORITAIRE — lunettes et lentilles d'un même client";
const FIN = "FIN DE LA CONSIGNE LUNETTES ET LENTILLES.";

/** Le dossier : un équipement mixte (une seule demande), des lentilles, ou des lunettes. */
export function situationDuDossier(d: { type?: string | null; vente?: unknown }): SituationMixte {
  const v = objet(d.vente);
  if (v.mixte === true) return "mixte";
  if (texte(d.type) === "Lentilles" || texte(v.equipement) === "Lentilles") return "lentilles";
  return "lunettes";
}

/** Les valeurs que terminer_mission accepte pour « historique_equipements » (outil du robot). */
export const HISTORIQUES = ["aucun", "lunettes_facturees", "lunettes_accordees_non_facturees", "lentilles_faites", "les_deux_faits"] as const;
export type Historique = (typeof HISTORIQUES)[number];

/**
 * Le bloc de consigne, pour une plateforme dont la règle agit (regleAgit). Les cinq cas de l'opticienne sont écrits
 * selon le dossier : un dossier mixte les reçoit tous ; un dossier lentilles ne fait jamais de demande pour des lunettes,
 * un dossier lunettes jamais pour des lentilles (aucune demande pour un équipement que le dossier ne contient pas).
 */
export function consigneMixte(r: RegleMixte, situation: SituationMixte, maintenant: Date): string {
  const p = `« ${r.plateforme} »`;
  const annee = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric" }).format(maintenant);
  const ce = situation === "mixte" ? "lunettes ET lentilles pour ce client, en une seule demande de prise en charge mixte"
    : situation === "lentilles" ? "des lentilles" : "des lunettes";
  const attendre = attenteRequise(r);
  const quoiAttendre = r.deblocage === "paiement" ? "tant que les lunettes ne sont pas payées" : r.deblocage === "facturation" ? "tant que les lunettes ne sont pas facturées"
    : "sans l'accord de l'opticien";
  const terminer = "termine la mission en l'expliquant dans le compte rendu (terminer_mission, succes = true, statut_pec = null)";
  // « Lunettes accordées mais pas encore facturées » : seulement pour un dossier qui demande des lentilles
  const lunettesAccordees = attendre
    ? `- Lunettes accordées mais pas encore facturées : NE fais PAS la demande des lentilles ${quoiAttendre} ; ne refais pas non plus une demande ` +
      "lunettes déjà accordée. Termine la mission (terminer_mission, succes = true, statut_pec = null) en écrivant dans le compte rendu la visite et " +
      "l'accord lunettes trouvés, avec historique_equipements = « lunettes_accordees_non_facturees » : Miya met la demande des lentilles en attente."
    : r.simultanees === "oui"
      ? `- Lunettes accordées mais pas encore facturées : ${p} permet deux demandes en même temps ; demande de prise en charge des lentilles si elles sont éligibles.`
      : `- Lunettes accordées mais pas encore facturées : la fiche de ${p} ne dit pas si deux demandes peuvent coexister ; ne fais pas la demande des ` +
        `lentilles, ${terminer}, avec la visite et l'accord lunettes trouvés.`;
  const cas = situation === "mixte" ? [
    `- Aucun équipement fait cette année : si les lunettes et les lentilles sont demandées et éligibles, UNE seule demande de prise en charge mixte sur ${p} (voir 3).`,
    `- Lunettes déjà facturées sur ${p} : demande de prise en charge des lentilles seules, si elles sont éligibles.`,
    lunettesAccordees,
    "- Lentilles déjà faites : vérifie si une demande de prise en charge des lunettes seules est possible, et fais-la seulement si elle l'est.",
    "- Lunettes et lentilles déjà faites : vérifie les droits restants, un renouvellement possible ou une dérogation ; fais la demande que ces droits " +
      `permettent, sinon ${terminer}.`,
  ] : situation === "lentilles" ? [
    "- Aucun équipement fait cette année : la demande de prise en charge des lentilles prévue par la procédure.",
    `- Lunettes déjà facturées sur ${p} : demande de prise en charge des lentilles seules, si elles sont éligibles.`,
    lunettesAccordees,
    "- Lentilles déjà faites cette année : vérifie les droits restants ou un renouvellement possible des lentilles ; fais la demande des lentilles si " +
      `ces droits la permettent, sinon ${terminer}.`,
    "- Ce dossier ne contient que des lentilles : ne fais JAMAIS de demande de prise en charge pour des lunettes depuis ce dossier.",
  ] : [
    "- Aucun équipement fait cette année : la demande de prise en charge des lunettes prévue par la procédure.",
    "- Lentilles déjà faites, sans lunettes : demande de prise en charge des lunettes seules, si elles sont éligibles.",
    "- Lunettes déjà faites, accordées ou facturées cette année : ne refais jamais une demande déjà accordée ; vérifie les droits restants, un " +
      `renouvellement possible ou une dérogation ; fais la demande des lunettes si ces droits la permettent, sinon ${terminer}.`,
    "- Ce dossier ne contient que des lunettes : ne fais JAMAIS de demande de prise en charge pour des lentilles depuis ce dossier.",
  ];
  const lignes = [
    `${DEBUT} sur ${p} (règle de la fiche de la plateforme dans Miya : elle passe avant les étapes de la procédure ci-dessous ; les autorisations ` +
      "du magasin écrites plus bas, comme « Je m'en occupe », « Préparer sans envoyer » ou « Je valide », restent toujours prioritaires).",
    `Ce dossier : ${ce}.`,
    `1. Avant toute demande de prise en charge, consulte EN LECTURE SEULE les visites de l'année civile en cours (depuis le 1er janvier ${annee}) de ce ` +
      "bénéficiaire dans le logiciel du magasin : sa fiche client, ses visites et leur état (Devis, Vente, Vente facturée), et la liste des prises en " +
      "charge (sur MyEasy : menu Tiers Payant). Note les équipements déjà faits (lunettes, lentilles), les accords et s'ils sont facturés. " +
      "La visite, l'accord et les pièces de CE dossier ne sont pas un équipement précédent. Ne modifie jamais une ancienne visite.",
    "2. Puis adapte ce que tu fais :",
    ...cas,
  ];
  if (situation === "mixte") {
    lignes.push(
      "3. Équipement mixte, une seule demande :",
      "- une seule visite lunettes dans le logiciel ; compose normalement l'équipement lunettes ;",
      "- ajoute les lentilles dans la rubrique Divers de cette visite, avec leurs références, quantités et tarifs (lus sur le devis, la vente ou le " +
        "catalogue du logiciel : n'invente aucun tarif ; s'il en manque un, demande-le à l'opticien avec demander_prise_en_main) ;",
      `- fais UNE seule demande de prise en charge mixte sur ${p} ;`,
      "- rattache les deux ordonnances et l'accord à cette même visite.",
    );
  }
  if (r.saisie) lignes.push(`Mode de saisie noté sur la fiche de ${p} : ${r.saisie}`);
  lignes.push(
    "Un accord ne vaut ni commande ni facture.",
    "En terminant (terminer_mission), si l'outil a le champ historique_equipements, remplis-le avec ce que tu as trouvé à l'étape 1 " +
      `(${HISTORIQUES.join(", ")}).`,
    FIN,
  );
  return lignes.join("\n");
}

/**
 * Les instructions avec la consigne (en tête, ou juste après le bloc de reprise), ou sans elle quand la règle ne change
 * rien (regleAgit : « PEC mixtes » = Non ou « PEC simultanées » = Oui seuls n'ajoutent aucune consigne). Rejouable : l'ancien bloc est toujours retiré avant d'écrire le nouveau.
 */
export function instructionsAvecPecMixte(instructions: string | null | undefined, r: RegleMixte | null, situation: SituationMixte, maintenant: Date): string {
  const t = retirerBloc(instructions ?? "", DEBUT, FIN);
  if (!regleAgit(r)) return t;
  return poserEnTete(t, `${consigneMixte(r, situation, maintenant)}\n\n`);
}

const DEBUT_ATTENTE = "CE DOSSIER LENTILLES ATTEND LA FACTURATION DES LUNETTES";
const FIN_ATTENTE = "FIN DE L'ATTENTE DES LUNETTES.";

/**
 * Une mission qui ne fait pas de demande (action quelconque lancée sur le dossier) part quand même avec ce rappel en
 * tête : aucune demande de prise en charge des lentilles tant que l'attente n'est pas levée.
 */
export function instructionsAvecAttenteLunettes(instructions: string | null | undefined, a: AttenteLunettes | null): string {
  const t = retirerBloc(instructions ?? "", DEBUT_ATTENTE, FIN_ATTENTE);
  if (!a) return t;
  const quoi = a.condition === "paiement" ? "le paiement" : "la facturation";
  const bloc = `${DEBUT_ATTENTE}${a.plateforme ? ` (${a.plateforme})` : ""} : ne fais AUCUNE demande de prise en charge pour les lentilles dans ` +
    `cette mission, même si une étape le prévoit ; la demande partira après ${quoi} des lunettes.\n${FIN_ATTENTE}\n\n`;
  return poserEnTete(t, bloc);
}

function retirerBloc(t: string, debut: string, fin: string): string {
  const i = t.indexOf(debut);
  if (i < 0) return t;
  const j = t.indexOf(fin, i);
  return j < 0 ? t : t.slice(0, i) + t.slice(j + fin.length).replace(/^\n+/, "");
}

/** En tête des instructions, ou juste après le bloc de reprise d'une mission déjà commencée. */
function poserEnTete(t: string, bloc: string): string {
  if (t.startsWith(ENTETE_REPRISE)) {
    const i = t.indexOf("\n\n");
    if (i >= 0) return `${t.slice(0, i + 2)}${bloc}${t.slice(i + 2)}`;
    return `${t}\n\n${bloc.trimEnd()}`;
  }
  return bloc + t;
}

/** Ce que la mission garde dans donnees.pec_mixte (la règle du jour et la situation du dossier). */
export function donneesPecMixte(r: RegleMixte, situation: SituationMixte) {
  return { plateforme: r.plateforme, mixte: r.mixte, simultanees: r.simultanees, deblocage: r.deblocage, situation };
}

// ---------------------------------------------------------------------------
// L'historique noté par le robot en fin de mission (resultat.historique_equipements)
// ---------------------------------------------------------------------------
export function lireHistorique(resultat: unknown): Historique | null {
  const v = sansAccent(texte(objet(resultat).historique_equipements)).replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");
  return (HISTORIQUES as readonly string[]).includes(v) ? v as Historique : null;
}

/**
 * Ce que le site fait de l'historique lu par Miya : des lunettes accordées mais pas facturées, sur une plateforme qui
 * fait attendre la deuxième demande, et aucune demande faite sur ce dossier :
 * - dossier de lentilles : il attend (« attente_lentilles ») ;
 * - équipement mixte : un sous-dossier lentilles lié qui attend (« enfant_en_attente »), le dossier continue en lunettes.
 * Tout autre cas : rien.
 */
export function decisionHistorique(o: {
  historique: Historique | null; regle: RegleMixte | null | undefined; situation: SituationMixte; pecs: readonly { statut?: string | null }[];
}): "attente_lentilles" | "enfant_en_attente" | "rien" {
  if (o.historique !== "lunettes_accordees_non_facturees" || !attenteRequise(o.regle)) return "rien";
  if (o.pecs.some((p) => p.statut === "envoyee" || p.statut === "accordee")) return "rien";
  return o.situation === "lentilles" ? "attente_lentilles" : o.situation === "mixte" ? "enfant_en_attente" : "rien";
}

/**
 * Une pièce d'un dossier mixte qui est l'ordonnance lentilles : nommée par Miya « NOM PRENOM ORDONNANCE LENTILLES
 * 2026.pdf » (lib/nom-document.ts), ou encore « lentilles - … » (nom d'origine).
 */
export const ordonnanceLentilles = (nom: string | null | undefined): boolean => {
  const n = sansAccent(texte(nom));
  return /(^|\s)ordonnances?\s+(de\s+)?lentilles?\b/.test(n) || /^lentilles?\s+-\s/.test(n);
};
