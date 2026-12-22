// Le site ouvert en route, côté base (appelé par ouvrir_site dans worker/robot.ts) : le site rejoint la mission
// (missions.autres_acces_ids, ajout seulement) et ce que Miya sait de lui est chargé exactement comme au départ :
// procédures du magasin et partagées pour ce site, fiche de sa plateforme ou mutuelle (savoirsCatalogue), leçons
// validées, règles mutuelles et tiers payant qui le concernent, guide MyEasy. Le site est déclaré « pas encore appris »
// action par action, comme au départ (siteAApprendreEnRoute). Toute lecture impossible : le site s'ouvre quand même,
// les garde-fous restent en place. Rien d'un autre magasin : chaque lecture du magasin est limitée à mission.owner_id.
import { savoirsCatalogue, type DocumentationMission } from "./catalogue-mission";
import { GUIDE_MYEASY, estMyEasy } from "./guides/myeasy";
import { etapesDe } from "./taches-miya";
import type { SiteAApprendre } from "./robot-confirmation";
import type { VersionAction } from "./versions-action";
import {
  actionsDeLaMission, autresAccesApresAjout, consigneSiteAApprendreEnRoute, journalSiteAjoute, reglesNouvelles, savoirsNouveaux,
  siteAApprendreEnRoute, type DejaRecu,
} from "./robot-site-en-route";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };
type Site = { id: string; nom: string; url?: string | null; type?: string | null };

/** Les actions de la mission et leurs versions par site, lues une fois par mission. */
export type VersionsDeMission = {
  actions: { id: string; titre: string }[]; versions: VersionAction[]; avecEtapes: Set<string>;
  actionMission: { id: string; titre: string } | null; plateformesConnues: string[];
};

/** L'état de la mission que le site ouvert en route complète (les tableaux et objets sont ceux du robot, modifiés sur place). */
export type EtatEnRoute = {
  mission: { id: string; owner_id: string; autres_acces_ids?: string[] | null };
  /** Le site principal de la mission (jamais ajouté à autres_acces_ids). */
  principalId: string;
  /** Les sites de la mission (le robot y ajoute le site ouvert après l'appel). */
  sites: readonly Site[];
  dejaRecu: DejaRecu;
  /** La liste de lire_documentation. */
  documents: DocumentationMission[];
  sitesAApprendre: SiteAApprendre[];
  donnees: Record<string, unknown>;
  journal: { t: string; texte: string }[];
  /** Règles mutuelles et tiers payant déjà données (texte). */
  reglesRecues: string;
  /** Le guide MyEasy a-t-il déjà été donné ? */
  guideMyEasy: boolean;
  /** La tâche de la mission (donnees.savoir_faire_id). */
  tacheId: string | null;
  /** Noms des accès « logiciel » du magasin (une version à leur nom n'est pas une version de plateforme). */
  logiciels: readonly string[];
  /** Plateformes et mutuelles nommées par le dossier. */
  nomsDossier: readonly string[];
  /** Texte des règles mutuelles pour ces accès (texteReglesMutuelles, limité au magasin). */
  regles: (accesIds: string[]) => Promise<string>;
  /** Lu au premier site ouvert en route ; null : illisible. */
  versionsMission?: VersionsDeMission | null;
};

/** Les actions de la mission, leurs versions par site et les noms du catalogue : null si illisible. */
export async function lireVersionsDeMission(db: Db, tacheId: string | null): Promise<VersionsDeMission | null> {
  try {
    const [tache, rows, pl, mu] = await Promise.all([
      tacheId ? db.from("savoir_faire").select("id, titre, etapes, procedure").eq("id", tacheId).maybeSingle() : { data: null },
      db.from("savoir_faire").select("id, titre, etapes, procedure").eq("declencheur", "etape"),
      // Catalogue commun seulement (noms servant à reconnaître un accès rangé en « autre »)
      db.from("plateformes_tp").select("nom").is("owner_id", null),
      db.from("mutuelles").select("nom").is("owner_id", null),
    ]);
    if (rows.error) return null;
    // « fiche » dit si la version est celle d'un logiciel, d'une plateforme ou d'une mutuelle ; lue sans elle avant la mise à jour de la base
    let liens = await db.from("methodes_competences").select("competence_id, methode_id, magasin_id, plateforme, fiche");
    if (liens.error) liens = await db.from("methodes_competences").select("competence_id, methode_id, magasin_id, plateforme");
    if (liens.error) return null;
    type Ligne = { id: string; titre: string | null; etapes?: unknown; procedure?: string | null };
    const actions = new Map(((rows.data ?? []) as Ligne[]).map((r) => [r.id, { id: r.id, titre: r.titre ?? "", etapes: etapesDe(r) }]));
    const t = tache.data as Ligne | null;
    const liste = actionsDeLaMission(tacheId, t ? { id: t.id, etapes: etapesDe(t) } : null, actions);
    const noms = [...((pl.data ?? []) as { nom: string }[]), ...((mu.data ?? []) as { nom: string }[])].map((x) => String(x.nom ?? "")).filter(Boolean);
    return {
      actions: liste, versions: (liens.data ?? []) as VersionAction[],
      avecEtapes: new Set([...actions.values()].filter((a) => a.etapes.length > 0).map((a) => a.id)),
      actionMission: liste.find((a) => a.id === tacheId) ?? null, plateformesConnues: noms,
    };
  } catch { return null; }
}

/**
 * Le site ouvert en route rejoint la mission avec ce que Miya sait de lui. Rend le texte pour l'IA ; complète l'état
 * (ce qui est reçu, documentation, sites pas encore appris, règles, journal) et écrit la mission.
 */
export async function ajouterSiteEnRoute(db: Db, e: EtatEnRoute, cible: Site): Promise<string> {
  const m = e.mission;
  const lus = await Promise.all([
    db.from("savoir_faire").select("id, titre, procedure").eq("statut", "valide").eq("owner_id", m.owner_id).eq("acces_id", cible.id),
    db.from("savoir_faire").select("id, titre, procedure").eq("statut", "valide").eq("partage", true).eq("site", cible.nom),
    savoirsCatalogue(db, m.owner_id, [cible.id]),
    db.from("lecons").select("texte").eq("agent_id", `robot:${cible.nom}`).eq("statut", "validee"),
  ]).catch(() => null);
  type Proc = { id: string; titre: string; procedure: string | null };
  const propresSite = (lus?.[0].data ?? []) as Proc[], partagesSite = (lus?.[1].data ?? []) as Proc[];
  const leconsNomSite = (lus?.[3].data ?? []) as { texte: string }[];
  const catalogueSite = lus?.[2] ?? { procedures: [], lecons: [], documents: [], consignes: [] };
  const proceduresSite = [...new Map([...propresSite, ...partagesSite, ...catalogueSite.procedures]
    .filter((x) => x.procedure).map((x) => [x.id, x as { id: string; titre: string; procedure: string }])).values()];
  const recu = savoirsNouveaux(cible.nom, {
    procedures: proceduresSite, lecons: [...leconsNomSite.map((l) => String(l.texte)), ...catalogueSite.lecons],
    consignes: catalogueSite.consignes, documents: catalogueSite.documents,
  }, e.dejaRecu);
  e.dejaRecu = recu.deja;
  for (const d of recu.documents) if (!e.documents.some((x) => x.id === d.id)) e.documents.push(d);

  // Règles mutuelles et tiers payant de ce site (communes publiées + version du magasin) : seulement les nouvelles
  const regles = reglesNouvelles(e.reglesRecues, await e.regles([...e.sites.map((s) => s.id), cible.id]).catch(() => ""));
  if (regles) e.reglesRecues = `${e.reglesRecues}\n${regles}`;
  const guide = !e.guideMyEasy && estMyEasy(cible.url ?? "", cible.nom);
  if (guide) e.guideMyEasy = true;

  // Pas encore appris, action par action, comme au départ
  if (e.versionsMission === undefined) e.versionsMission = await lireVersionsDeMission(db, e.tacheId);
  const vm = e.versionsMission;
  const aApprendre = siteAApprendreEnRoute({
    cible, connus: e.sitesAApprendre, procedures: proceduresSite.length,
    ...(vm ? {
      actions: vm.actions, versions: vm.versions, magasin: m.owner_id, logiciels: e.logiciels, aDesEtapes: (id: string) => vm.avecEtapes.has(id),
      actionMission: vm.actionMission,
    } : {}),
    plateformesConnues: [...(vm?.plateformesConnues ?? []), ...e.nomsDossier],
  });
  if (aApprendre) { e.sitesAApprendre.push(aApprendre); e.donnees.sites_a_apprendre = [...e.sitesAApprendre]; }

  // La mission garde le site (conversation du dossier, reprise) : liste relue juste avant, ajout seulement
  try {
    const { data: lue } = await db.from("missions").select("autres_acces_ids").eq("id", m.id).eq("owner_id", m.owner_id).maybeSingle();
    const ids = autresAccesApresAjout((lue?.autres_acces_ids as string[] | null | undefined) ?? m.autres_acces_ids, e.principalId, cible.id);
    if (ids) m.autres_acces_ids = ids;
    if (ids || aApprendre) {
      await db.from("missions").update({ ...(ids ? { autres_acces_ids: ids } : {}), ...(aApprendre ? { donnees: e.donnees } : {}) })
        .eq("id", m.id).eq("owner_id", m.owner_id);
    }
  } catch (err) { console.error("Site ajouté à la mission non enregistré :", err); }
  e.journal.push({ t: new Date().toISOString(), texte: journalSiteAjoute(cible.nom) });
  return [recu.texte, regles, guide ? GUIDE_MYEASY : "", aApprendre ? consigneSiteAApprendreEnRoute(cible.nom) : ""].filter(Boolean).join("\n\n");
}
