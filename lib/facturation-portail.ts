// Plateformes où l'opticien facture lui-même sur le portail (22/12 : Mercer Pro Santé refuse la facturation depuis le
// Chrome piloté par Miya, erreur 403). Réglage de « La norme », par plateforme : « Qui facture sur le portail »,
// rangé dans cartes_catalogue.reponses.facturation_portail. Vide ou « Miya facture sur le portail » : comme avant.
// Même réglage pour une mutuelle qui a son propre portail (23/12 : Ociane Matmut n'accepte pas les robots), sur la
// carte de la mutuelle : il vaut quand le dossier ne nomme aucune plateforme, ou nomme le portail de cette mutuelle.
// Pour une telle plateforme, Miya fait et vérifie la facture dans le logiciel, relève ce qu'il faut pour facturer
// sur le portail, ne clique jamais sur « Facturer » du portail et termine la mission : l'opticien facture ensuite.
// Fonctions pures (testées dans tests/facturation-portail.test.ts), utilisées par le site et par le robot.
import { ENTETE_REPRISE } from "./reprise-mission";

/** Clé du réglage dans cartes_catalogue.reponses (et champ de « La norme », genres plateforme et mutuelle). */
export const CLE_FACTURATION_PORTAIL = "facturation_portail";
/** Les choix proposés dans « La norme » (le premier est aussi le fonctionnement quand rien n'est réglé). */
export const CHOIX_FACTURATION_PORTAIL = ["Miya facture sur le portail", "L'opticien facture lui-même sur le portail"] as const;

/** La règle d'une mission, gardée dans missions.donnees.facturation_portail. */
export type ReglePortail = {
  par: "opticien";
  /**
   * Nom de la plateforme (ou de la mutuelle qui a son propre portail), tel que le catalogue le donne (sinon tel que
   * le dossier le donne).
   */
  plateforme: string;
  /** Tous les noms sous lesquels la plateforme peut apparaître (catalogue, dossier) : pour reconnaître son site. */
  noms: string[];
};

/**
 * Ce qu'il faut d'une carte du catalogue : l'identifiant de sa plateforme (ou de sa mutuelle), son nom au catalogue
 * et ses réponses.
 */
export type CarteFacturationPortail = { plateforme_id?: string | null; mutuelle_id?: string | null; nom?: string | null; reponses?: unknown };

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const slugP = (s: string) => sansAccent(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * La réponse dit-elle que l'opticien facture lui-même ? « opticien » (valeur courte) ou le libellé du choix
 * (« L'opticien facture lui-même sur le portail »). Vide, « miya », « Miya facture sur le portail » : non.
 */
export function valeurFactureParOpticien(v: unknown): boolean {
  const t = sansAccent(texte(Array.isArray(v) ? v.join(" ") : v));
  return /\bopticien/.test(t);
}

/**
 * Deux noms désignent-ils la même plateforme (ou la même mutuelle) ? Tolérant : « Mercer » et « Mercer Pro Santé »,
 * « Mercer ProSanté » et « Mercer Pro-Santé », « OCIANE » et « Ociane Matmut ». Un nom de moins de 3 lettres ne
 * reconnaît rien d'autre que lui-même ; la fin d'un nom ne reconnaît rien (« Matmut » n'est pas « Ociane Matmut »).
 */
export function memePlateforme(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = slugP(a ?? ""), y = slugP(b ?? "");
  if (!x || !y) return false;
  if (x === y || x.replace(/-/g, "") === y.replace(/-/g, "")) return true;
  const [court, long] = x.length <= y.length ? [x, y] : [y, x];
  return court.length >= 3 && long.startsWith(`${court}-`);
}

/**
 * La plateforme (ou la mutuelle) est-elle réglée « L'opticien facture lui-même sur le portail » ? Reconnue par son
 * identifiant, sinon par son nom (correspondance tolérante). Inconnue ou sans réglage : non (Miya facture, comme avant).
 */
export function factureParOpticien(
  plateforme: string | { id?: string | null; nom?: string | null } | null | undefined, cartes: readonly CarteFacturationPortail[],
): boolean {
  return !!carteDe(plateforme, cartes);
}

/**
 * La carte « opticien » qui correspond à cette plateforme (ou mutuelle), ou undefined. Par le nom, les cartes des
 * plateformes passent avant celles des mutuelles (l'ordre de la liste, voir chargerFacturationPortail).
 */
function carteDe(plateforme: string | { id?: string | null; nom?: string | null } | null | undefined, cartes: readonly CarteFacturationPortail[]) {
  if (!plateforme) return undefined;
  const p = typeof plateforme === "string" ? { id: plateforme, nom: plateforme } : plateforme;
  const opticien = cartes.filter((c) => valeurFactureParOpticien(objet(c.reponses)[CLE_FACTURATION_PORTAIL]));
  return (p.id ? opticien.find((c) => (c.plateforme_id && c.plateforme_id === p.id) || (c.mutuelle_id && c.mutuelle_id === p.id)) : undefined)
    ?? (p.nom ? opticien.find((c) => memePlateforme(c.nom, p.nom)) : undefined);
}

/**
 * La règle d'une mission d'après les noms que le dossier donne (nomsDuDossier) : la première plateforme nommée réglée
 * « opticien », ou null. Les mutuelles ne comptent que si le dossier ne nomme aucune plateforme : une demande faite
 * sur Almerys pour la mutuelle « Mercer » (ou « Ociane Matmut ») se facture sur Almerys, comme avant. Une mutuelle qui
 * a son propre portail et réglée « opticien » (Ociane Matmut) vaut aussi quand la plateforme nommée est ce portail.
 */
export function regleFacturationPortail(
  noms: { plateformes: readonly string[]; mutuelles?: readonly string[] }, cartes: readonly CarteFacturationPortail[],
): ReglePortail | null {
  const plateformes = noms.plateformes.filter((n) => n.trim());
  for (const nom of plateformes.length ? plateformes : (noms.mutuelles ?? [])) {
    const carte = carteDe({ nom }, cartes);
    if (!carte) continue;
    const plateforme = texte(carte.nom) || nom.trim();
    const tous = [plateforme, nom.trim()].filter((x, i, l) => x && l.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
    return { par: "opticien", plateforme, noms: tous };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Consigne écrite dans missions.instructions (lue par le robot en service, même ancien)
// ---------------------------------------------------------------------------
const DEBUT = "CONSIGNE PRIORITAIRE — facturation sur le portail";
const FIN = "FIN DE LA CONSIGNE DE FACTURATION SUR LE PORTAIL.";

/** Le bloc de consigne pour une mission de facturation sur une plateforme (ou le portail d'une mutuelle) réglée « opticien ». */
export function consigneFacturationPortail(r: ReglePortail): string {
  const p = `« ${r.plateforme} »`;
  return [
    `${DEBUT} ${p} (règle de Miya : elle passe avant les étapes de la procédure ci-dessous).`,
    `Sur ${p}, c'est l'opticien qui facture lui-même. Tu ne factures JAMAIS sur ce portail.`,
    "1. Fais la facture dans le logiciel du magasin comme d'habitude, vérifie-la, puis télécharge-la pour qu'elle reste dans le dossier.",
    "2. Relève : le numéro de la facture dans le logiciel, sa date, le montant pris en charge (part payée par la plateforme ou la mutuelle), et le numéro " +
      "d'accord de prise en charge (dans le dossier, ou sur le portail en consultant la demande, sans rien modifier). " +
      "La date de délivrance est la date de la facture. Si le portail refuse l'accès (blocage, vérification anti-robot, " +
      "erreur 403), n'insiste pas et ne cherche aucun moyen de passer : la valeur s'écrit « non relevé ».",
    `3. Sur ${p}, ne clique sur aucun bouton de facturation (« Facturer », « Facturer PEC », « Valider la facture », ` +
      "« Transmettre la facture »…) et ne confirme aucune facturation.",
    "4. Termine la mission avec terminer_mission : succes = true ; numero = le numéro de la facture dans le logiciel ; " +
      "montant_accorde = le montant pris en charge (null si tu ne l'as pas lu) ; statut_pec = null ; date_validite = null ; motif = null ; " +
      `resume sur ce modèle : « Facture n°… émise le JJ/MM/AAAA dans le logiciel, non facturée sur ${r.plateforme} (à facturer par ` +
      "l'opticien). Accord de prise en charge n°… Date de délivrance JJ/MM/AAAA. Montant pris en charge … € ». " +
      "Une valeur que tu n'as pas lue s'écrit « non relevé » : n'invente rien.",
    FIN,
  ].join("\n");
}

/**
 * Les instructions d'une mission avec la consigne de la plateforme (en tête, ou juste après le bloc de reprise), ou
 * sans elle quand la règle est nulle. Rejouable : l'ancien bloc est toujours retiré avant d'écrire le nouveau.
 */
export function instructionsAvecFacturationPortail(instructions: string | null | undefined, r: ReglePortail | null): string {
  let t = instructions ?? "";
  const debut = t.indexOf(DEBUT);
  if (debut >= 0) {
    const fin = t.indexOf(FIN, debut);
    if (fin >= 0) t = t.slice(0, debut) + t.slice(fin + FIN.length).replace(/^\n+/, "");
  }
  if (!r) return t;
  const bloc = `${consigneFacturationPortail(r)}\n\n`;
  if (t.startsWith(ENTETE_REPRISE)) {
    const i = t.indexOf("\n\n");
    if (i >= 0) return `${t.slice(0, i + 2)}${bloc}${t.slice(i + 2)}`;
    return `${t}\n\n${bloc.trimEnd()}`;
  }
  return bloc + t;
}

/**
 * La règle d'une mission : missions.donnees.facturation_portail, sinon le bloc de consigne lu dans ses instructions
 * (mission préparée par un autre chemin). null : Miya facture sur le portail comme avant.
 */
export function regleDeMission(donnees: unknown, instructions?: string | null): ReglePortail | null {
  const d = objet(objet(donnees).facturation_portail);
  const plateforme = texte(d.plateforme);
  if (d.par === "opticien" && plateforme) {
    const noms = Array.isArray(d.noms) ? d.noms.map(texte).filter(Boolean) : [];
    return { par: "opticien", plateforme, noms: noms.length ? noms : [plateforme] };
  }
  const lu = new RegExp(`${DEBUT} « ([^»\\n]{2,80}) »`).exec(instructions ?? "");
  return lu ? { par: "opticien", plateforme: lu[1].trim(), noms: [lu[1].trim()] } : null;
}

/**
 * missions.donnees avec la règle du jour (ajoutée, remplacée, ou retirée si elle est nulle), en gardant tout le reste.
 * null : rien ne change, inutile d'écrire.
 */
export function donneesAvecReglePortail(donnees: unknown, r: ReglePortail | null): Record<string, unknown> | null {
  const d = objet(donnees);
  // La base range les clés d'un objet dans son propre ordre : la comparaison se fait champ par champ
  const cle = (x: ReglePortail | null) => (x ? JSON.stringify([x.par, x.plateforme, x.noms]) : "");
  const avant = "facturation_portail" in d ? regleDeMission({ facturation_portail: d.facturation_portail }) : null;
  if (cle(avant) === cle(r) && ("facturation_portail" in d) === !!r) return null;
  const { facturation_portail: _ancienne, ...reste } = d;
  return r ? { ...reste, facturation_portail: r } : reste;
}

// ---------------------------------------------------------------------------
// Garde-fou du robot : aucun clic de facturation sur le site de cette plateforme
// ---------------------------------------------------------------------------
const GENERIQUES = new Set(["sante", "pro", "plateforme", "portail", "tiers", "payant", "mutuelle", "mutuelles", "optique", "groupe",
  "service", "services", "espace", "professionnel", "professionnels", "www", "net", "com", "connexion"]);

/**
 * Les mots qui reconnaissent la plateforme dans le nom d'un accès ou une adresse (« mercer » pour « Mercer Pro Santé »,
 * « ociane » et « matmut » pour « Ociane Matmut »).
 */
export function motsCles(nom: string): string[] {
  const mots = slugP(nom).split("-").filter((m) => m.length >= 4 && !GENERIQUES.has(m));
  return mots.length ? mots : [slugP(nom).replace(/-/g, "")].filter((m) => m.length >= 4);
}

/**
 * Le robot est-il sur le site de cette plateforme ? L'adresse de la page la nomme (même si le robot y est arrivé par un
 * lien ou un onglet ouvert depuis le logiciel), ou bien le nom de l'accès ou son adresse la nomment. Le nom et
 * l'adresse de l'accès du logiciel du magasin ou de la messagerie ne comptent pas : la facture se fait et s'envoie là.
 */
export function surSiteDeLaPlateforme(site: { nom?: string | null; url?: string | null; type?: string | null }, pageUrl: string | null | undefined, r: ReglePortail | null): boolean {
  if (!r) return false;
  const hote = (u: string | null | undefined) => { try { return new URL(u ?? "").hostname.toLowerCase().replace(/[^a-z0-9]/g, ""); } catch { return ""; } };
  const cles = [...new Set(r.noms.flatMap(motsCles))];
  const page = hote(pageUrl);
  if (page && cles.some((c) => page.includes(c))) return true;
  if (site.type === "logiciel" || site.type === "email") return false;
  const lieux = [slugP(site.nom ?? "").replace(/-/g, ""), hote(site.url)].filter(Boolean);
  return r.noms.some((n) => memePlateforme(n, site.nom)) || cles.some((c) => lieux.some((l) => l.includes(c)));
}

// Ce qui reste permis sur le portail : consulter, chercher, télécharger, imprimer, fermer
const CONSULTER = /\b(recherch|consult|visualis|voir|afficher|telecharg|imprim|filtr|liste|historique|retour|fermer|annuler|detail)/;
const VERBE_FACTURER = /\bfactur(er|ez)\b/;
const NOM_FACTURE = /\bfactur(e|es|ation)\b/;
const ACTION = /\b(valider|validez|transmettre|transmettez|envoyer|envoyez|deposer|deposez|soumettre|soumettez|confirmer|confirmez|emettre|creer|generer|enregistrer|saisir)\b/;
const CONFIRMATION = /^(oui|ok|d accord|confirmer|je confirme|valider|continuer|enregistrer|oui,? .*)$/;

/**
 * Le bouton fait-il facturer sur le portail ? « Facturer », « Facturer PEC », « Valider la facture », « Transmettre
 * la facture »…, ou une confirmation (« Oui », « OK », « Confirmer ») sur un écran qui parle de facturer
 * (« Voulez-vous réellement facturer cette PEC ? »). Consulter, chercher, télécharger ou imprimer reste permis.
 */
export function estBoutonFacturationPortail(libelle: string | null | undefined, ecran?: string | null): boolean {
  const l = sansAccent(texte(libelle)).replace(/[’'`]/g, " ").replace(/\s+/g, " ").trim();
  if (!l) return false;
  // Consulter reste permis, sauf avec un verbe d'action (« Valider et imprimer la facture »)
  if (CONSULTER.test(l) && !ACTION.test(l) && !/^factur/.test(l)) return false;
  if (VERBE_FACTURER.test(l)) return true;
  if (NOM_FACTURE.test(l) && ACTION.test(l)) return true;
  const e = sansAccent(texte(ecran));
  return CONFIRMATION.test(l) && /\bfactur/.test(e);
}

/** Ce que le robot répond à l'IA quand il refuse un clic de facturation sur ce portail. */
export function messageRefusFacturationPortail(r: ReglePortail, libelle: string): string {
  return `Geste refusé : « ${r.plateforme} » est facturée par l'opticien. Ne clique pas sur « ${texte(libelle).slice(0, 60)} » et ne ` +
    "cherche aucun autre moyen de facturer sur ce portail : termine la mission avec les valeurs relevées (terminer_mission, " +
    "succes = true, numero = n° de la facture du logiciel, et dans le compte rendu : n° d'accord, date de délivrance, montant pris en charge).";
}

/** Ce que l'opticien lit dans le journal de la mission. */
export function journalRefusFacturationPortail(r: ReglePortail, libelle: string): string {
  return `« ${texte(libelle).slice(0, 60)} » non cliqué : sur ${r.plateforme}, c'est vous qui facturez. Miya relève les valeurs pour votre liste.`;
}

// ---------------------------------------------------------------------------
// Fin de mission : ce que l'opticien devra saisir sur le portail
// ---------------------------------------------------------------------------
/** Gardé dans factures.details.portail. Une valeur non relevée reste vide : jamais inventée. */
export type ValeursPortail = { plateforme: string; accord: string; date_delivrance: string; montant: number | null };

const isoDe = (m: RegExpExecArray | null) => {
  if (!m) return "";
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  return Number.isNaN(new Date(`${iso}T00:00:00Z`).getTime()) ? "" : iso;
};
function montantLu(v: string): number | null {
  const brut = v.replace(/[\s\u00a0\u202f€]/g, "");
  const s = brut.includes(",") ? brut.replace(/\./g, "").replace(",", ".") : brut;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

// N° d'accord : « Accord (de prise en charge | de PEC) n° X », « N° / Numéro d'accord (de prise en charge) : X ».
// Le « n° » suit directement « accord » : « PEC accordée : facture n°5438 » ne donne pas d'accord. Les groupes de
// chiffres séparés par une espace (« 2026 123456 ») restent ensemble, sans avaler une date qui suit.
const SUITE_ACCORD = String.raw`(?:\s+de\s+(?:prise\s+en\s+charge|pec))?`;
const NUMERO = String.raw`(?:n\s*°|n\s*o\b|num[ée]ro)`;
const ACCORD = new RegExp(
  String.raw`(?:\baccord${SUITE_ACCORD}\s*:?\s*${NUMERO}|\b${NUMERO}\s+d['’]\s*accord${SUITE_ACCORD})\s*:?\s*([A-Za-z0-9][A-Za-z0-9/_-]*(?:[ \u00a0]\d[\d_-]*(?![\d/]))*)`, "i");

/**
 * Les valeurs rendues par la mission (resultat de terminer_mission) : n° d'accord, date de délivrance (celle dite,
 * sinon la date de la facture dite par le compte rendu, règle de l'opticienne), montant pris en charge
 * (montant_accorde, sinon le compte rendu). Rien de deviné : une valeur absente reste vide.
 */
export function valeursPortail(resultat: unknown, r: ReglePortail): ValeursPortail {
  const res = objet(resultat);
  const cr = [texte(res.resume), texte(res.motif)].join(" ");
  const accord = ACCORD.exec(cr)?.[1]?.replace(/\s+/g, " ").trim() ?? "";
  const delivrance = isoDe(/d[ée]livrance[^0-9\n.;]{0,20}(\d{2})\/(\d{2})\/(\d{4})/i.exec(cr))
    || isoDe(/[ée]mise?s? le (\d{2})\/(\d{2})\/(\d{4})/i.exec(cr));
  const dit = typeof res.montant_accorde === "number" && Number.isFinite(res.montant_accorde) && res.montant_accorde > 0 ? res.montant_accorde : null;
  const lu = /montant pris en charge\s*(?::|de\b)?\s*(\d[\d\s\u00a0.,]*)/i.exec(cr)?.[1];
  return {
    plateforme: r.plateforme,
    accord: /\d/.test(accord) ? accord : "",
    date_delivrance: delivrance,
    montant: dit ?? (lu ? montantLu(lu.trim().replace(/[.,]$/, "")) : null),
  };
}

// ---------------------------------------------------------------------------
// Fiche du dossier : « Facturé sur le logiciel, pas sur la plateforme » (saisie de l'opticien)
// ---------------------------------------------------------------------------
type PecProposee = { plateforme?: string | null; organisme?: string | null; numero_pec?: string | null; statut?: string | null; created_at?: string | null };

/**
 * La plateforme proposée dans le formulaire : celle que le dossier nomme et qui est réglée « L'opticien facture
 * lui-même » (nom du catalogue), sinon la première plateforme que le dossier nomme, sinon rien (l'opticien l'écrit).
 */
export function plateformeProposee(noms: { plateformes: readonly string[]; mutuelles?: readonly string[] }, cartes: readonly CarteFacturationPortail[]): string {
  return regleFacturationPortail(noms, cartes)?.plateforme ?? noms.plateformes[0]?.trim() ?? "";
}

/**
 * Le n° d'accord proposé : celui de la demande de prise en charge accordée la plus récente sur cette plateforme (sinon
 * accordée tout court, sinon rien). Jamais un numéro d'une demande refusée ou annulée.
 */
export function accordPropose(pecs: readonly PecProposee[], plateforme: string): string {
  const valables = [...pecs].filter((p) => texte(p.numero_pec) && !["refusee", "annulee", "annulation_demandee"].includes(texte(p.statut)))
    .sort((a, b) => texte(b.created_at).localeCompare(texte(a.created_at)));
  const surPlateforme = (p: PecProposee) => !!plateforme && (memePlateforme(p.plateforme, plateforme) || memePlateforme(p.organisme, plateforme));
  const accordee = (p: PecProposee) => texte(p.statut) === "accordee";
  const p = valables.find((x) => surPlateforme(x) && accordee(x)) ?? valables.find(surPlateforme) ?? valables.find(accordee);
  return texte(p?.numero_pec);
}

/** « de Mercer Pro Santé », « d’Ociane Matmut » : pour écrire « sur le site de … » sans faute. */
export function deNom(nom: string): string {
  const n = nom.trim();
  return /^[aeiouyàâäéèêëîïôöùûü]/i.test(n) ? `d’${n}` : `de ${n}`;
}

/**
 * Ce que l'opticien saisit pour une facture faite dans le logiciel et à facturer par lui sur la plateforme :
 * la plateforme (obligatoire), le n° d'accord (facultatif), la date de délivrance (= date de la facture) et le
 * montant pris en charge (facultatif). Rien n'est deviné : une valeur absente reste vide.
 */
export function portailSaisi(v: { plateforme: unknown; accord: unknown; date: string; montant: number | null }): ValeursPortail | { erreur: string } {
  const plateforme = texte(v.plateforme).replace(/\s+/g, " ");
  if (plateforme.length < 2 || plateforme.length > 120) return { erreur: "Indiquez la plateforme ou le portail où vous facturerez (par exemple Mercer Pro Santé ou Ociane Matmut)." };
  const accord = texte(v.accord).replace(/\s+/g, " ");
  if (accord.length > 80) return { erreur: "Le n° d’accord est trop long (80 caractères au plus)." };
  return { plateforme, accord, date_delivrance: v.date, montant: v.montant != null && v.montant > 0 ? v.montant : null };
}
