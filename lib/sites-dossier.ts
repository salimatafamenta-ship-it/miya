// Les sites du dossier donnés à une mission (22/12 : la facturation d'un dossier SP Santé n'avait que MyEasy, parce que
// la version SP Santé de « Envoyer la facture à la mutuelle » n'avait pas d'étapes ; l'accès SP Santé du magasin
// n'était jamais donné). Une mission lancée sur un dossier reçoit aussi les accès du magasin reliés à la plateforme et à
// la mutuelle du dossier, quand elle peut en avoir besoin. Accès du magasin seulement : seuls leurs identifiants
// d'accès (acces.id) partent dans la mission, jamais un identifiant de connexion ni un mot de passe.
// 23/12 (l'opticienne : « avec la plateforme, Miya y va et fait le nécessaire ; avec une mutuelle en direct, elle me
// demande à chaque fois sur quel site aller ; je veux le même fonctionnement ») : sans plateforme nommée, une mutuelle
// dont le magasin a l'accès (nom ou adresse) est traitée comme une plateforme (version du site, sinon site à apprendre,
// et un bloc « site du dossier » en tête des instructions qui dit quel accès ouvrir) ; un nom de plateforme du catalogue
// tapé comme mutuelle (« ALMERYS ») est une plateforme ; la plateforme et la mutuelle de la demande de tâche comptent.
// Fonctions pures : aucune lecture de base ici (lecture et message : lib/savoirs.ts, sitesDuDossierPourMission).
import { PARCOURS } from "./departs";
import { accesDeLaFiche, memeSite, methodeDuCanal, siteNomme, type AccesConnu, type ChoixDeVersion, type VersionAction } from "./versions-action";
import { memePlateforme } from "./facturation-portail";
import { ENTETE_REPRISE } from "./reprise-mission";
import type { SiteAApprendre } from "./robot-confirmation";
import type { OperationsMission } from "./garde-mission";

const plat = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

/** Les opérations qui se font chez la plateforme ou la mutuelle : prise en charge, dérogation, facturation, paiements. */
export const OPERATIONS_DES_SITES = new Set<string>([
  "auto.pec", "auto.modifier_pec", "auto.annuler_pec", "auto.derogation",
  "auto.facture", "auto.teletransmission", "auto.envoi_facture", "auto.relance", "auto.lettrage",
]);
/** Les parcours qui consultent la plateforme ou la mutuelle sans rien envoyer (contrôle, suivi d'une demande). */
const PARCOURS_DES_SITES = new Set<string>([PARCOURS.controle, PARCOURS.suivi_pec, PARCOURS.refus, PARCOURS.suivi_paiements]);

/**
 * Une version d'action faite chez une plateforme ou une mutuelle (fiche « p: » ou « m: »). Sans fiche (avant la mise à
 * jour de la base qui l'ajoute), toute version qui ne porte pas le nom d'un logiciel du magasin compte.
 */
export function versionDeSite(v: Pick<VersionAction, "fiche" | "plateforme">, logiciels: readonly string[] = []): boolean {
  const genre = (v.fiche ?? "").slice(0, 2);
  if (genre === "p:" || genre === "m:") return true;
  if (genre) return false;
  return !logiciels.some((l) => memeSite(l, v.plateforme));
}

/**
 * La mission a-t-elle besoin des sites du dossier ? Oui si sa chaîne contient une action qui a des versions par
 * plateforme ou mutuelle (« versionsParSite », procedureComplete), si elle touche la prise en charge, la facturation,
 * les paiements, un refus, une dérogation ou un contrôle (operationsDuSavoir), ou pour une demande libre (toutes les
 * opérations). Une commande de verres ou un devis seuls n'en ont pas besoin.
 */
export function emporteSitesDuDossier(o: { savoirId: string | null; operations: OperationsMission; versionsParSite?: boolean }): boolean {
  if (o.versionsParSite) return true;
  if (o.savoirId && PARCOURS_DES_SITES.has(o.savoirId)) return true;
  return [...(o.operations.principale ? [o.operations.principale] : []), ...o.operations.autres].some((op) => OPERATIONS_DES_SITES.has(op));
}

/**
 * Le magasin a-t-il répondu que cette mutuelle passe « Par son site, en direct » ? (réponses des fiches mises à plat,
 * reponsesDesFiches : « plateforme-<nom>.passage »).
 */
export function mutuelleEnDirect(nom: string, reponses: Readonly<Record<string, string>>): boolean {
  return Object.entries(reponses).some(([k, v]) => {
    if (!k.startsWith("plateforme-") || !k.endsWith(".passage")) return false;
    const sujet = k.slice("plateforme-".length, -".passage".length);
    return (plat(sujet) === plat(nom) || memeSite(sujet, nom)) && /en direct/i.test(v);
  });
}

/**
 * Le magasin a-t-il répondu que cette mutuelle passe par une plateforme (« Par une plateforme », « Selon la carte du
 * client ») ? Alors elle n'est pas « en direct », même si le magasin a un accès à son nom.
 */
export function mutuelleParPlateforme(nom: string, reponses: Readonly<Record<string, string>>): boolean {
  return /par une plateforme|selon la carte/i.test(reponseDuSite(reponses, nom, "passage"));
}

/** Le catalogue commun de la créatrice (plateformes_tp et mutuelles sans magasin) : des noms seulement. */
export type CatalogueSites = { plateformes: readonly string[]; mutuelles?: readonly string[] };

/**
 * Un nom tapé comme mutuelle qui est en fait une plateforme du catalogue (23/12 : « ALMERYS ») : rend le nom du
 * catalogue, sinon null. Le même nom d'abord ; sinon un nom reconnu (memePlateforme, ou memeSite à partir de 5 lettres),
 * seulement s'il ne désigne qu'une plateforme et aucune mutuelle du catalogue.
 */
export function plateformeDuCatalogue(nom: string, catalogue: CatalogueSites | null | undefined): string | null {
  if (!catalogue || !siteNomme(nom)) return null;
  const tel = catalogue.plateformes.find((p) => p.trim().toLowerCase() === nom.trim().toLowerCase());
  if (tel) return tel;
  // Un nom de moins de 3 lettres (« TP ») ne reconnaît rien d'autre que lui-même
  const n = plat(nom);
  if (n.length < 3) return null;
  const exacte = catalogue.plateformes.find((p) => plat(p) === n);
  if (exacte) return exacte;
  const proche = (x: string) => plat(x) === n || memePlateforme(x, nom) || (Math.min(plat(x).length, n.length) >= 5 && memeSite(nom, x));
  if ((catalogue.mutuelles ?? []).some(proche)) return null;
  const trouvees = catalogue.plateformes.filter(proche);
  return trouvees.length === 1 ? trouvees[0] : null;
}

export type NomsSites = { plateformes: string[]; mutuelles: string[] };

/**
 * Les plateformes et mutuelles qui désignent les sites d'une mission (dossier, formulaire de demande de tâche, Nouvelle
 * vente), relues avec le catalogue et les réponses du magasin. Une plateforme nommée reste la seule plateforme (la
 * demande passe par elle, comme avant). Sans plateforme nommée : un nom de mutuelle qui est une plateforme du catalogue
 * compte comme plateforme ; une mutuelle dont le magasin a répondu « Par une plateforme : <nom> » amène cette
 * plateforme (comme choisirVersion). Sans doublon ; une réponse d'attente (« Je ne sais pas »…) ne nomme rien.
 */
export function nomsPourLesSites(
  noms: { plateformes: readonly string[]; mutuelles: readonly string[] },
  o: { catalogue?: CatalogueSites | null; reponses?: Readonly<Record<string, string>> } = {},
): NomsSites {
  const ajouter = (l: string[], nom: string) => {
    const t = (nom ?? "").trim();
    if (siteNomme(t) && plat(t) && !l.some((x) => plat(x) === plat(t))) l.push(t);
  };
  const plateformes: string[] = [], mutuelles: string[] = [];
  for (const p of noms.plateformes) ajouter(plateformes, p);
  const nommee = plateformes.length > 0;
  for (const m of noms.mutuelles) {
    const p = nommee ? null : plateformeDuCatalogue(m, o.catalogue);
    if (p) ajouter(plateformes, p); else ajouter(mutuelles, m);
  }
  if (!plateformes.length) {
    for (const m of mutuelles) {
      const passage = reponseDuSite(o.reponses ?? {}, m, "passage");
      if (/par une plateforme/i.test(passage)) ajouter(plateformes, reponseDuSite(o.reponses ?? {}, m, "passage_plateforme"));
    }
  }
  return { plateformes, mutuelles };
}

/**
 * La plateforme choisie dans un formulaire (Nouvelle vente, demande de tâche) : son nom, ou pour « Autre » le nom lu sur
 * la carte et tapé par l'opticien (`plateforme_autre`, ou `fiche.organisme.plateformeAutre` d'une vente enregistrée).
 * « Je ne sais pas / À identifier » ne nomme rien : chaîne vide.
 */
export function plateformeDuFormulaire(formulaire: unknown): string {
  const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
  const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const f = objet(formulaire);
  const p = texte(f.plateforme);
  if (siteNomme(p)) return p;
  if (p && !/^autre$/i.test(p)) return "";
  const autre = texte(f.plateforme_autre) || texte(f.plateformeAutre) || texte(objet(objet(f.fiche).organisme).plateformeAutre);
  return siteNomme(autre) ? autre : "";
}

/** Les plateformes et mutuelles tapées dans un formulaire (demande de tâche, vente) ajoutées à celles du dossier. */
export function nomsAvecFormulaire(
  noms: { plateformes: readonly string[]; mutuelles: readonly string[] } | null | undefined,
  formulaire: { plateforme?: unknown; mutuelle?: unknown } | null | undefined,
): NomsSites {
  const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const plateformes = [...(noms?.plateformes ?? [])], mutuelles = [...(noms?.mutuelles ?? [])];
  // « Autre » : le nom lu sur la carte compte comme plateforme nommée (23/12)
  const p = plateformeDuFormulaire(formulaire), m = texte(formulaire?.mutuelle);
  if (p && siteNomme(p) && !plateformes.some((x) => plat(x) === plat(p))) plateformes.push(p);
  if (m && siteNomme(m) && !mutuelles.some((x) => plat(x) === plat(m))) mutuelles.push(m);
  return { plateformes, mutuelles };
}

/**
 * Les noms d'une mission déjà créée : ceux de son dossier, plus la plateforme et la mutuelle de sa demande de tâche
 * (donnees.tache.demande.perimetre) et de sa vente (donnees.vente). Lecture tolérante : rien de lisible, rien d'ajouté.
 */
export function nomsDeLaMission(dossier: { plateformes: readonly string[]; mutuelles: readonly string[] } | null | undefined, donnees: unknown): NomsSites {
  const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
  const d = objet(donnees);
  const perimetre = objet(objet(objet(d.tache).demande).perimetre);
  return nomsAvecFormulaire(nomsAvecFormulaire(dossier, perimetre), objet(d.vente));
}

/**
 * Les noms (plateformes, mutuelles) dont le magasin a un accès utilisable (même reconnaissance que accesDesSitesDuDossier).
 * Une mutuelle dont le magasin fait la demande « Depuis mon logiciel » ou « Par email » n'en est pas : elle ne passe pas
 * par son site, même si le magasin a son accès (23/12).
 */
export function nomsAccessibles(liste: readonly AccesConnu[], noms: { plateformes: readonly string[]; mutuelles: readonly string[] },
  reponses: Readonly<Record<string, string>> = {}): string[] {
  const sites = liste.filter((a) => a.type !== "logiciel" && a.type !== "email");
  const utilisable = (n: string) => siteNomme(n) && accesDeLaFiche(sites, { nom: n }).some((a) => !a.indisponible);
  return [...noms.plateformes.filter(utilisable), ...noms.mutuelles.filter((m) => utilisable(m) && !demandeHorsDuSite(reponses, m))];
}

/**
 * Le magasin a-t-il répondu faire la demande chez ce site « Depuis mon logiciel », « Par email » ou « Je ne l'utilise
 * pas » (réponse « canal ») ? Alors la demande ne se fait pas sur son site.
 */
export function demandeHorsDuSite(reponses: Readonly<Record<string, string>>, nom: string): boolean {
  const m = methodeDuCanal(reponseDuSite(reponses, nom, "canal"));
  return m === "logiciel" || m === "email" || m === "non_utilise";
}

/**
 * Ce qui se fait sur le site d'une plateforme ou d'une mutuelle, d'après les réponses du magasin : la demande de prise en
 * charge (« canal »), la facture (« reglement ») et le suivi des paiements (« suivi_paiement »). Sans réponse, tout se
 * fait sur le site (comme avant). « ailleurs » : ce que le magasin fait autrement (logiciel, e-mail, Noémie).
 */
export function operationsSurLeSite(reponses: Readonly<Record<string, string>>, nom: string): { surLeSite: string[]; ailleurs: string[]; nonUtilise: boolean } {
  const canal = methodeDuCanal(reponseDuSite(reponses, nom, "canal"));
  const reglement = reponseDuSite(reponses, nom, "reglement");
  const suivi = reponseDuSite(reponses, nom, "suivi_paiement");
  const surLeSite: string[] = [], ailleurs: string[] = [];
  if (canal === "logiciel") ailleurs.push("la demande de prise en charge depuis son logiciel");
  else if (canal === "email") ailleurs.push("la demande de prise en charge par e-mail");
  else surLeSite.push("prise en charge");
  if (/t[ée]l[ée]transmission/i.test(reglement)) ailleurs.push("la facture par télétransmission depuis son logiciel");
  else if (/e-?mail/i.test(reglement)) ailleurs.push("l'envoi de la facture par e-mail");
  else surLeSite.push("facture");
  if (suivi && !/portail|site/i.test(suivi)) {
    ailleurs.push(/no[ée]mie/i.test(suivi) ? "le suivi des paiements avec les retours Noémie dans son logiciel" : "le suivi des paiements hors de ce site");
  } else surLeSite.push("paiements", "suivi");
  return { surLeSite, ailleurs, nonUtilise: canal === "non_utilise" };
}

/**
 * Les accès du magasin qui correspondent à la plateforme et à la mutuelle du dossier (par nom, ou adresse qui le
 * nomme ; le vrai compte avant le favori), sans le logiciel ni la messagerie, sans un accès indisponible (« Je ne
 * l'utilise pas »), sans doublon ni ceux déjà pris (« dejaPris »). « manquants » : les sites nommés que le magasin n'a
 * pas du tout : une plateforme nommée ; une mutuelle seulement si aucune plateforme n'est nommée et que le magasin a
 * répondu qu'elle passe par son site, en direct (sinon elle passe peut-être par une plateforme : rien n'est réclamé).
 */
export function accesDesSitesDuDossier(
  liste: readonly AccesConnu[], noms: { plateformes: readonly string[]; mutuelles: readonly string[] }, dejaPris: readonly string[] = [],
  reponses: Readonly<Record<string, string>> = {},
): { ids: string[]; manquants: string[] } {
  const sites = liste.filter((a) => a.type !== "logiciel" && a.type !== "email");
  const plateformes = noms.plateformes.filter(siteNomme);
  const mutuelles = noms.mutuelles.filter(siteNomme);
  const ids: string[] = [];
  const manquants: string[] = [];
  const chercher = (nom: string, signaler: boolean) => {
    const trouves = accesDeLaFiche(sites, { nom });
    const utilisable = trouves.find((a) => !a.indisponible);
    if (utilisable) { if (!dejaPris.includes(utilisable.id) && !ids.includes(utilisable.id)) ids.push(utilisable.id); return; }
    if (!trouves.length && signaler && !manquants.some((m) => m.toLowerCase() === nom.trim().toLowerCase())) manquants.push(nom.trim());
  };
  for (const p of plateformes) chercher(p, true);
  for (const m of mutuelles) chercher(m, !plateformes.length && mutuelleEnDirect(m, reponses));
  return { ids, manquants };
}

/** Ce que l'opticien lit, une seule fois par dossier, quand le magasin n'a pas l'accès au site du dossier. */
export const messageAccesDossierManquant = (site: string) =>
  `Ajoutez l'accès ${site} dans « Sites & accès » : sans lui, Miya ne peut pas aller sur ${site} pour ce dossier.`;

// ---------------------------------------------------------------------------
// Le site du dossier écrit dans les instructions (23/12 : « quand c'est une mutuelle en direct, Miya me demande à chaque
// fois sur quel site aller ; je veux le même fonctionnement que pour une plateforme »). Écrit par le site dans
// missions.instructions : le robot en service, même ancien, le lit.
// ---------------------------------------------------------------------------
/** Première ligne du bloc « site du dossier » (sert aussi au robot : la mission a besoin des sites du dossier). */
export const DEBUT_SITES = "CONSIGNE PRIORITAIRE — site du dossier";
const FIN_SITES = "FIN DE LA CONSIGNE DU SITE DU DOSSIER.";

/**
 * Le bloc des instructions qui dit où se fait ce qui se fait chez la plateforme ou la mutuelle : la plateforme nommée,
 * sinon la mutuelle (sauf si le magasin a répondu qu'elle passe par une plateforme), avec le nom de l'accès du magasin à
 * ouvrir ; sans accès, aucune question à l'opticien : la mission s'arrête avec « Ajoutez l'accès … ». Un accès
 * « Je ne l'utilise pas » n'est pas cité. Ce que le magasin fait depuis son logiciel ou par e-mail (réponses « canal »,
 * « reglement », « suivi_paiement ») n'est jamais dit « sur le site » (operationsSurLeSite). Sans plateforme nommée et
 * sans réponse « Par son site, en direct » du magasin, une plateforme de tiers payant écrite sur la carte du client
 * dont le magasin a l'accès passe avant la mutuelle. Vide quand rien n'est nommé. Des noms seulement, jamais un identifiant.
 */
export function consigneSitesDuDossier(liste: readonly AccesConnu[], noms: { plateformes: readonly string[]; mutuelles: readonly string[] },
  reponses: Readonly<Record<string, string>> = {}): string {
  const sites = liste.filter((a) => a.type !== "logiciel" && a.type !== "email");
  const plateformes = noms.plateformes.filter(siteNomme);
  const visees = plateformes.length
    ? plateformes.map((nom) => ({ nom, genre: "plateforme du dossier" }))
    : noms.mutuelles.filter((m) => siteNomme(m) && !mutuelleParPlateforme(m, reponses)).map((nom) => ({ nom, genre: "mutuelle du dossier" }));
  const lignes: string[] = [], ouverts: string[] = [], sansAcces: string[] = [];
  let carte = false;
  for (const { nom, genre } of visees) {
    const ops = operationsSurLeSite(reponses, nom);
    if (ops.nonUtilise) continue;
    const trouves = accesDeLaFiche(sites, { nom });
    const a = trouves.find((x) => !x.indisponible);
    const direct = !plateformes.length && !ops.ailleurs.some((x) => x.startsWith("la demande"));
    const ailleurs = ops.ailleurs.length ? ` Le magasin fait ${ops.ailleurs.join(", ")} : pas sur ce site, suis la procédure pour cela.` : "";
    // Sans réponse « en direct » du magasin, la carte du client peut nommer une plateforme : elle passe avant
    if (!plateformes.length && !mutuelleEnDirect(nom, reponses)) carte = true;
    if (a && ops.surLeSite.length) {
      lignes.push(`- ${nom} (${genre}${direct ? ", en direct par son site" : ""}) : accès « ${a.nom} » du magasin, dans les sites de cette mission.${ailleurs}`);
      ouverts.push(`Quand une étape se fait chez ${plateformes.length ? "la plateforme" : "la mutuelle"} ${nom.trim()} (${ops.surLeSite.join(", ")}), elle se fait ` +
        `sur « ${a.nom} » : ouvre-le toi-même avec ouvrir_site et connecte-toi, sans demander à l'opticien sur quel site aller.`);
    } else if (a) {
      lignes.push(`- ${nom} (${genre}) : accès « ${a.nom} » du magasin.${ailleurs}`);
    } else if (!trouves.length && ops.surLeSite.length) {
      lignes.push(`- ${nom} (${genre}) : aucun accès à ce nom dans « Sites & accès » du magasin.${ailleurs}`);
      sansAcces.push(nom.trim());
    } else if (!trouves.length) {
      lignes.push(`- ${nom} (${genre}) :${ailleurs} Aucun accès à ce site n'est nécessaire pour cela.`);
    }
  }
  if (!lignes.length) return "";
  const parties = [`${DEBUT_SITES} (règle de Miya : elle passe avant les étapes de la procédure ci-dessous).`, ...lignes, ...ouverts];
  if (ouverts.length) parties.push("Les autres consignes prioritaires de cette mission s'appliquent sur ce site.");
  if (carte && (ouverts.length || sansAcces.length)) {
    parties.push("Seule exception : si la carte mutuelle du client nomme une plateforme de tiers payant dont le magasin a l'accès " +
      "(dans les sites de cette mission ou les autres sites du magasin), va sur cette plateforme.");
  }
  for (const nom of sansAcces) {
    parties.push(`Pour ${nom} : ne demande pas à l'opticien sur quel site aller. ` +
      `Si l'étape doit se faire sur ${nom} et qu'aucun site de cette mission ni des autres sites du magasin ne porte ce nom ou son adresse, ` +
      `termine la mission (terminer_mission, succes = false) avec ce compte rendu : « ${messageAccesDossierManquant(nom)} »`);
  }
  parties.push(FIN_SITES);
  return parties.join("\n");
}

/**
 * Les instructions avec le bloc du site du dossier (en tête, ou juste après le bloc de reprise), ou sans lui quand il
 * est vide. Rejouable : l'ancien bloc est toujours retiré avant d'écrire le nouveau.
 */
export function instructionsAvecSitesDuDossier(instructions: string | null | undefined, bloc: string): string {
  let t = instructions ?? "";
  const debut = t.indexOf(DEBUT_SITES);
  if (debut >= 0) {
    const fin = t.indexOf(FIN_SITES, debut);
    if (fin >= 0) t = t.slice(0, debut) + t.slice(fin + FIN_SITES.length).replace(/^\n+/, "");
  }
  if (!bloc.trim()) return t;
  if (t.startsWith(ENTETE_REPRISE)) {
    const i = t.indexOf("\n\n");
    if (i >= 0) return `${t.slice(0, i + 2)}${bloc}\n\n${t.slice(i + 2)}`;
    return `${t}\n\n${bloc}`;
  }
  return t ? `${bloc}\n\n${t}` : bloc;
}

/**
 * Pour la conversation du dossier : la plateforme et la mutuelle du dossier, et si le magasin a leur accès. Une tâche
 * qui en a besoin (emporteSitesDuDossier) les emporte ; l'assistant ne dit donc plus « la mission n'a accès qu'à… »
 * quand l'accès existe. Des noms seulement, jamais un identifiant ni un mot de passe.
 */
export function ligneSitesDuDossier(noms: { plateformes: readonly string[]; mutuelles: readonly string[] }, acces: readonly AccesConnu[]): string {
  const sites = acces.filter((a) => a.type !== "logiciel" && a.type !== "email");
  const lignes = [
    ...noms.plateformes.filter(siteNomme).map((nom) => ({ nom, genre: "plateforme" })),
    ...noms.mutuelles.filter(siteNomme).map((nom) => ({ nom, genre: "mutuelle" })),
  ].map(({ nom, genre }) => `- ${nom} (${genre}) : ${accesDeLaFiche(sites, { nom }).length
    ? "accès enregistré dans « Sites & accès » ; une tâche de prise en charge, de facturation, de paiement ou de contrôle lancée maintenant sur ce dossier l'emporte"
    : "aucun accès enregistré dans « Sites & accès »"}`);
  return lignes.length ? `Sites de ce dossier :\n${lignes.join("\n")}` : "Sites de ce dossier : aucune plateforme ni mutuelle nommée.";
}

/** La réponse du magasin (ou de la norme) pour un site : « plateforme-<nom>.<clé> », la clé exacte d'abord, sinon le même site. */
function reponseDuSite(reponses: Readonly<Record<string, string>>, nom: string, cle: string): string {
  const cles = Object.keys(reponses).filter((k) => k.startsWith("plateforme-") && k.endsWith(`.${cle}`));
  const sujet = (k: string) => k.slice("plateforme-".length, -(cle.length + 1));
  const k = cles.find((x) => plat(sujet(x)) === plat(nom)) ?? cles.find((x) => memeSite(sujet(x), nom));
  return k ? String(reponses[k] ?? "").trim() : "";
}

/**
 * Les sites du dossier qu'aucune version utilisable n'a encore appris, pour les actions de la mission qui ont des
 * versions par plateforme ou mutuelle : la version du site n'existe pas, ou elle existe sans étapes. Une version écartée
 * pour une autre raison (« depuis mon logiciel », « par e-mail », « Je ne l'utilise pas ») ne compte pas : la mission ne
 * va pas sur ce site. La plateforme du dossier d'abord ; une mutuelle seulement sans plateforme nommée, quand elle passe
 * en direct : le magasin a un accès utilisable à son nom (« accessibles », 23/12 : même fonctionnement qu'une
 * plateforme), ou il a répondu qu'elle passe « Par son site, en direct » ; jamais si le magasin a répondu qu'elle passe
 * par une plateforme. Le filtre « le magasin a l'accès » se fait ensuite (lib/savoirs.ts) : un site sans accès est déjà
 * signalé par « Ajoutez l'accès … ».
 */
export function sitesNonAppris(o: {
  actions: readonly { id: string; titre: string; choix: ChoixDeVersion | undefined }[];
  versions: readonly VersionAction[]; magasin: string; logiciels?: readonly string[];
  plateformes: readonly string[]; mutuelles?: readonly string[]; reponses?: Readonly<Record<string, string>>;
  /** Noms du dossier dont le magasin a un accès utilisable (sitesDuDossierPourMission, « trouves »). */
  accessibles?: readonly string[];
}): SiteAApprendre[] {
  const reponses = o.reponses ?? {};
  const plateformes = o.plateformes.filter(siteNomme);
  const accessible = (m: string) => (o.accessibles ?? []).some((n) => plat(n) === plat(m) || memePlateforme(n, m));
  const visees = plateformes.length ? plateformes
    : (o.mutuelles ?? []).filter((m) => siteNomme(m) && !mutuelleParPlateforme(m, reponses) && (accessible(m) || mutuelleEnDirect(m, reponses)));
  const meme = (a: string, b: string) => (plat(a).length > 1 && plat(a) === plat(b)) || memeSite(a, b);
  const sites: SiteAApprendre[] = [];
  for (const a of o.actions) {
    if (a.choix?.raison === "nommee") continue;
    const deSite = o.versions.filter((v) => v.competence_id === a.id && (v.magasin_id === null || v.magasin_id === o.magasin) && versionDeSite(v, o.logiciels ?? []));
    if (!deSite.length) continue;
    for (const nom of visees) {
      const v = deSite.find((x) => x.magasin_id === o.magasin && meme(nom, x.plateforme)) ?? deSite.find((x) => meme(nom, x.plateforme));
      if (v) {
        // Version présente : seulement si elle est écartée faute d'étapes
        const ecartee = a.choix?.ecartees.find((e) => e.plateforme === v.plateforme);
        if (!ecartee || !/pas encore d'étapes/.test(ecartee.motif)) continue;
      } else {
        const m = methodeDuCanal(reponseDuSite(reponses, nom, "canal"));
        if (m === "logiciel" || m === "email" || m === "non_utilise") continue;
      }
      const plateforme = v?.plateforme ?? nom.trim();
      const noms = [nom.trim(), plateforme].filter((x, i, l) => x && l.findIndex((y) => plat(y) === plat(x)) === i);
      sites.push({ plateforme, noms, action_id: a.id, action: a.titre, version_id: v?.methode_id ?? null, fiche: v?.fiche ?? null });
    }
  }
  return sites;
}
