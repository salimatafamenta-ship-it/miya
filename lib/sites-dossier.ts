// Les sites du dossier donnés à une mission (22/12 : la facturation d'un dossier SP Santé n'avait que MyEasy, parce que
// la version SP Santé de « Envoyer la facture à la mutuelle » n'avait pas d'étapes ; l'accès SP Santé du magasin
// n'était jamais donné). Une mission lancée sur un dossier reçoit aussi les accès du magasin reliés à la plateforme et à
// la mutuelle du dossier, quand elle peut en avoir besoin. Accès du magasin seulement : seuls leurs identifiants
// d'accès (acces.id) partent dans la mission, jamais un identifiant de connexion ni un mot de passe.
// Fonctions pures : aucune lecture de base ici (lecture et message : lib/savoirs.ts, sitesDuDossierPourMission).
import { PARCOURS } from "./departs";
import { accesDeLaFiche, memeSite, methodeDuCanal, siteNomme, type AccesConnu, type ChoixDeVersion, type VersionAction } from "./versions-action";
import type { SiteAApprendre } from "./robot-confirmation";
import type { OperationsMission } from "./garde-mission";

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
  const plat = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  return Object.entries(reponses).some(([k, v]) => {
    if (!k.startsWith("plateforme-") || !k.endsWith(".passage")) return false;
    const sujet = k.slice("plateforme-".length, -".passage".length);
    return (plat(sujet) === plat(nom) || memeSite(sujet, nom)) && /en direct/i.test(v);
  });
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
  const plat = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  const cles = Object.keys(reponses).filter((k) => k.startsWith("plateforme-") && k.endsWith(`.${cle}`));
  const sujet = (k: string) => k.slice("plateforme-".length, -(cle.length + 1));
  const k = cles.find((x) => plat(sujet(x)) === plat(nom)) ?? cles.find((x) => memeSite(sujet(x), nom));
  return k ? String(reponses[k] ?? "").trim() : "";
}

/**
 * Les sites du dossier qu'aucune version utilisable n'a encore appris, pour les actions de la mission qui ont des
 * versions par plateforme ou mutuelle : la version du site n'existe pas, ou elle existe sans étapes. Une version écartée
 * pour une autre raison (« depuis mon logiciel », « par e-mail », « Je ne l'utilise pas ») ne compte pas : la mission ne
 * va pas sur ce site. La plateforme du dossier d'abord ; une mutuelle seulement sans plateforme nommée et si le magasin
 * a répondu qu'elle passe « Par son site, en direct ». Le filtre « le magasin a l'accès » se fait ensuite
 * (lib/savoirs.ts) : un site sans accès est déjà signalé par « Ajoutez l'accès … ».
 */
export function sitesNonAppris(o: {
  actions: readonly { id: string; titre: string; choix: ChoixDeVersion | undefined }[];
  versions: readonly VersionAction[]; magasin: string; logiciels?: readonly string[];
  plateformes: readonly string[]; mutuelles?: readonly string[]; reponses?: Readonly<Record<string, string>>;
}): SiteAApprendre[] {
  const reponses = o.reponses ?? {};
  const plateformes = o.plateformes.filter(siteNomme);
  const visees = plateformes.length ? plateformes : (o.mutuelles ?? []).filter((m) => siteNomme(m) && mutuelleEnDirect(m, reponses));
  const plat = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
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
