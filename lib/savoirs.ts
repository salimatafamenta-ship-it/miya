import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { creerTache } from "@/lib/taches-ecriture";

import { blocRegles, etapesDe, nomsDesSites, procedureDepuisEtapes, sitesComplementairesDe, type MiniTache } from "@/lib/taches-miya";
import { accesPropresDuMagasin } from "@/lib/sites-mission";
import { choisirVersion, lignesRegles, marquerNonUtilises, reponsesDesFiches, type AccesConnu, type ChoixDeVersion, type VersionAction } from "@/lib/versions-action";
import {
  accesDesSitesDuDossier, consigneSitesDuDossier, emporteSitesDuDossier, instructionsAvecSitesDuDossier, messageAccesDossierManquant, nomsAccessibles,
  nomsDeLaMission, nomsPourLesSites, sitesNonAppris, versionDeSite, type NomsSites,
} from "@/lib/sites-dossier";
import { chargerCatalogueSites } from "@/lib/catalogue-sites";
import { instructionsAvecSitesAApprendre, lignesDeLaFiche, methodesSansSitesAApprendre, type SiteAApprendre } from "@/lib/robot-confirmation";
import { memePlateforme } from "@/lib/facturation-portail";
import { avecReglagesDeBase, demanderSiNouveau, type Connaissances } from "@/lib/connaissances-serveur";
import { cartesCompletes, chargerDefautsPlateformes, chargerFacturationPortail } from "@/lib/cartes-plateformes";
import { donneesAvecReglePortail, idsHorsPortail, instructionsAvecFacturationPortail, nommeLePortail, portailSansRobot, regleDeMission, regleFacturationPortail, siteAApprendreDuPortail, type ReglePortail } from "@/lib/facturation-portail";
import { estMissionFacturation, portailALaReprise } from "@/lib/facture-logiciel";
import { decisionDoubleFacture, refaitUneFacture, type FactureGardee } from "@/lib/double-facture";
import { contexteDossier, MAX_PIECES_MISSION, nomsDuDossier, venteDuDossier, type PecMission } from "@/lib/contexte-dossier";
import { gardeMission, instructionsSavoir, messageDejaEnCours, messagePecDejaEnvoyee, operationsConnues, operationsDuSavoir, pecDejaEnvoyee, type DecisionsVente, type OperationsMission } from "@/lib/garde-mission";
import { sujetsDe } from "@/lib/connaissances";
import { etapesPourVente, sansActionsFaites } from "@/lib/points-depart";
import { consignesPlateformeAJour, estChoixVente, type ChoixVente } from "@/lib/vente";
import { missionEnCoursDuDossier } from "@/lib/missions";
import { autresAvecMessagerie } from "@/lib/messagerie-mission";
import { CONSIGNE_A_FORMER } from "@/lib/tache-confier";
import { pasAvantALaCreation } from "@/lib/depart-a-la-creation";
import { donneesPecMixte, engageUnePec, instructionsAvecAttenteLunettes, instructionsAvecPecMixte, messageAttenteLunettes } from "@/lib/pec-mixte";
import { estBrouillonDeDepart, pecMixteDeLaMission } from "@/lib/pec-mixte-lecture";

type Savoir = { id: string; titre: string; procedure: string; acces_id: string | null };

/**
 * Procédure complète d'une tâche : ses mini-tâches sont remplacées par leurs étapes du moment
 * (corriger une mini-tâche corrige toutes les tâches qui l'utilisent). Renvoie aussi les sites
 * des mini-tâches utilisées, pour les ajouter à la mission.
 */
/**
 * vente : les choix de la vente, pour ne garder que les étapes « seulement si / sinon » qui la concernent.
 * plateformes, mutuelles : ce que la vente, le dossier ou la carte nomment. logiciels : les accès « logiciel » du
 * magasin (seul repli sans nom). reponses : ses réponses « portail, logiciel, e-mail, je ne l'utilise pas ».
 */
export type ChoixVersion = {
  magasin: string; plateformes: string[]; acces: string[]; vente?: ChoixVente | null;
  mutuelles?: string[]; logiciels?: string[]; reponses?: Record<string, string>;
  /** Point de départ d'une vente : les premières actions du parcours, déjà faites par le magasin, ne sont pas reprises. */
  actionsFaites?: number;
  /**
   * Les plateformes et mutuelles dont le magasin a un accès utilisable (sitesDuDossierPourMission, « trouves ») : une
   * mutuelle accessible, sans plateforme nommée, est un site du dossier comme une plateforme (23/12).
   */
  accessibles?: string[];
};

// La mise en texte d'un dossier pour le robot : une seule fonction, utilisée par tous les lancements.
export { contexteDossier };

export async function procedureComplete(db: SupabaseClient, savoirId: string, choix?: ChoixVersion) {
  const { data: sf } = await db.from("savoir_faire").select("etapes, procedure, regles, commun_valide_le, declencheur").eq("id", savoirId).maybeSingle();
  if (!sf) return null;
  const { data: rows } = await db.from("savoir_faire").select("id, titre, etapes, procedure, site, regles, commun_valide_le").eq("declencheur", "etape");
  // Pour une vente, les blocs « seulement si / sinon » du parcours qui concernent un autre cas (RA, lentilles,
  // facturation C2S…) ne sont pas donnés au robot. Le tri ne descend pas à l'intérieur des actions : une étape
  // conditionnelle au milieu d'une action peut porter la suite de la chaîne (la demande de prise en charge est
  // rangée derrière « seulement si lunettes »), et la retirer couperait cette suite.
  const pourVente = (liste: ReturnType<typeof etapesDe>) => choix?.vente ? etapesPourVente(liste, choix.vente) : liste;
  const minis = new Map<string, MiniTache & { site: string | null }>(
    (rows ?? []).map((r) => // Miya ne lit que les règles que le créateur a validées (« Tout est bon »)
    [r.id as string, { id: r.id, titre: r.titre, etapes: etapesDe(r), site: r.site, regles: r.commun_valide_le ? lignesRegles(r.regles) : [] }]));
  // Pour un dossier : chaque action est suivie dans la version du logiciel, de la plateforme ou de la mutuelle
  // concernés, quand cette version existe et a ses étapes. Le nom et les règles restent ceux de l'action.
  const versions: { action: string; texte: string }[] = [];
  // Ce que le robot doit savoir du choix : une version nommée par le dossier mais non suivie, et pourquoi
  const methodes: { action: string; texte: string }[] = [];
  // Les versions lues (pour savoir ensuite si une action utilisée a des versions par plateforme ou mutuelle)
  let versionsLues: VersionAction[] = [];
  // Le choix de version de chaque action (pour trouver ensuite les sites du dossier qu'aucune version n'a appris)
  const choixParAction = new Map<string, ChoixDeVersion>();
  if (choix) {
    // « fiche » dit si la version est celle d'un logiciel, d'une plateforme ou d'une mutuelle ; avant la mise à jour
    // de la base qui l'ajoute, la lecture se fait sans elle
    let { data: liens } = await db.from("methodes_competences").select("competence_id, methode_id, magasin_id, plateforme, fiche");
    if (!liens) ({ data: liens } = await db.from("methodes_competences").select("competence_id, methode_id, magasin_id, plateforme") as { data: typeof liens });
    versionsLues = (liens ?? []) as VersionAction[];
    for (const [id, action] of [...minis]) {
      const c = choisirVersion((liens ?? []) as VersionAction[], id, choix.magasin, {
        plateformes: choix.plateformes, mutuelles: choix.mutuelles, acces: choix.acces, logiciels: choix.logiciels,
        siteAction: action.site, reponses: choix.reponses,
      }, (m) => (minis.get(m)?.etapes.length ?? 0) > 0);
      choixParAction.set(id, c);
      for (const e of c.ecartees) methodes.push({ action: id, texte: `« ${action.titre} » : la version ${e.plateforme} n'est pas suivie, car ${e.motif}.` });
      const v = c.version;
      const version = v ? minis.get(v.methode_id) : undefined;
      if (!v || !version) continue;
      minis.set(id, { ...action, titre: `${action.titre} (version ${v.plateforme})`, etapes: version.etapes, site: version.site });
      versions.push({ action: id, texte: `${action.titre} → ${v.plateforme}` });
    }
  }
  // Action lancée seule (« Autres tâches ») : suivie elle aussi dans la version choisie pour le dossier (étapes apprises
  // de la version SP Santé…), comme quand un parcours l'appelle
  const versionRacine = choix ? choixParAction.get(savoirId)?.version ?? null : null;
  const racine = versionRacine ? minis.get(savoirId) : undefined;
  const suivieEnVersion = !!racine?.etapes.length;
  const etapes = pourVente(sansActionsFaites(suivieEnVersion ? racine!.etapes : etapesDe(sf), choix?.actionsFaites ?? 0));
  // Sites des mini-tâches utilisées (y compris les mini-tâches imbriquées)
  const sites = new Set<string>();
  const accesIds = new Set<string>(sitesComplementairesDe(etapes));
  // Les sites complémentaires du parcours (rangés sur sa première étape) valent même quand le point de départ de la
  // vente saute cette étape : ils sont lus sur toutes les étapes enregistrées, avec leurs noms
  const enregistrees = etapesDe(sf);
  for (const id of enregistrees[0]?.autres_acces_ids ?? []) if (id) accesIds.add(id);
  for (const n of nomsDesSites(enregistrees.slice(0, 1), false)) sites.add(n);
  // Actions réellement utilisées par cette mission : seules leurs versions écartées sont signalées au robot
  const utilisees = new Set<string>([savoirId]);
  const parcourir = (l: typeof etapes, vues: string[]) => l.forEach((e) => {
    if (e.acces_id) accesIds.add(e.acces_id);
    for (const id of e.autres_acces_ids ?? []) accesIds.add(id);
    // Leurs noms : un autre magasin y retrouve SES accès du même nom (lib/sites-mission.ts)
    for (const n of nomsDesSites([e])) sites.add(n);
    const m = e.brique ? minis.get(e.brique) : undefined;
    if (!m || vues.includes(m.id)) return;
    utilisees.add(m.id);
    if (m.site) sites.add(m.site);
    parcourir(m.etapes, [...vues, m.id]);
  });
  parcourir(etapes, []);
  if (suivieEnVersion && racine?.site) sites.add(racine.site);
  // Une procédure coupée au point de départ se réécrit depuis les étapes, même sans action reliée
  const corps = etapes.some((e) => e.brique) || choix?.actionsFaites || suivieEnVersion ? procedureDepuisEtapes(etapes, minis) : (sf.procedure || procedureDepuisEtapes(etapes));
  // Lancée seule, une action porte aussi ses propres règles
  const procedure = corps + blocRegles(sf.commun_valide_le ? lignesRegles(sf.regles) : [], corps).replace("\n   Règles", "\nRègles").replace(/\n   - /g, "\n- ");
  // Une action utilisée qui a des versions par plateforme ou mutuelle : la mission emporte les sites du dossier
  const versionsParSite = versionsLues.some((v) => utilisees.has(v.competence_id) && (v.magasin_id === null || v.magasin_id === choix?.magasin)
    && versionDeSite(v, choix?.logiciels ?? []));
  // Sites du dossier qu'aucune version n'a appris (version absente ou sans étapes) : la mission suivra leur fiche
  const nonAppris = choix ? sitesNonAppris({
    actions: [...utilisees].map((id) => ({ id, titre: minis.get(id)?.titre ?? "", choix: choixParAction.get(id) })),
    versions: versionsLues, magasin: choix.magasin, logiciels: choix.logiciels, plateformes: choix.plateformes, mutuelles: choix.mutuelles,
    reponses: choix.reponses, accessibles: choix.accessibles,
  }) : [];
  return {
    procedure, sites: [...sites], accesIds: [...accesIds], nonAppris,
    versions: versions.filter((v) => utilisees.has(v.action)).map((v) => v.texte),
    methodes: methodes.filter((m) => utilisees.has(m.action)).map((m) => m.texte), declencheur: (sf.declencheur as string | null) ?? null,
    versionsParSite };
}

/**
 * Les accès du magasin reliés à la plateforme et à la mutuelle d'un dossier (accesDesSitesDuDossier), pour une mission
 * qui en a besoin (emporteSitesDuDossier). Lecture limitée au magasin : noms, types et adresses des accès, jamais un
 * identifiant ni un mot de passe. « manquants » : à dire à l'opticien (prevenirAccesManquants) une fois la mission créée.
 * « trouves » : les noms dont le magasin a un accès utilisable ; « consigne » : le bloc « site du dossier » des
 * instructions (consigneSitesDuDossier). « reponses » : celles des fiches, avec les réglages de base (sinon celles du
 * magasin seules).
 */
export async function sitesDuDossierPourMission(db: SupabaseClient, ownerId: string, o: {
  noms: { plateformes: readonly string[]; mutuelles: readonly string[] }; parametres: Record<string, unknown> | null; dejaPris: readonly string[];
  reponses?: Readonly<Record<string, string>>;
}): Promise<{ ids: string[]; manquants: string[]; trouves: string[]; consigne: string }> {
  const vide = { ids: [], manquants: [], trouves: [], consigne: "" };
  if (!o.noms.plateformes.length && !o.noms.mutuelles.length) return vide;
  const { data, error } = await db.from("acces").select("id, nom, type, url").eq("owner_id", ownerId).order("created_at");
  if (error) return vide;
  const reponses = o.reponses ?? reponsesDesFiches(o.parametres?.connaissances);
  const liste = marquerNonUtilises((data ?? []) as AccesConnu[], reponses);
  // Les noms du dossier dont le magasin a un accès utilisable (pour les sites pas encore appris)
  const trouves = nomsAccessibles(liste, o.noms, reponses);
  return { ...accesDesSitesDuDossier(liste, o.noms, o.dejaPris, reponses), trouves, consigne: consigneSitesDuDossier(liste, o.noms, reponses) };
}

/**
 * Les plateformes et mutuelles d'une mission relues avec le catalogue de la créatrice et les réponses du magasin
 * (nomsPourLesSites) : « ALMERYS » tapé comme mutuelle compte comme plateforme. Catalogue illisible : les noms tels quels.
 */
export async function nomsDesSitesDeMission(db: SupabaseClient, noms: { plateformes: readonly string[]; mutuelles: readonly string[] },
  reponses: Readonly<Record<string, string>>): Promise<NomsSites> {
  if (!noms.plateformes.length && !noms.mutuelles.length) return { plateformes: [], mutuelles: [] };
  return nomsPourLesSites(noms, { catalogue: await chargerCatalogueSites(db), reponses });
}

/**
 * Les sites pas encore appris d'une mission (procedureComplete, nonAppris) dont le magasin a l'accès (« trouves »), avec
 * les réponses utiles de leur fiche (réponses du magasin et de la norme, mises à plat : reponsesDesFiches). Les libellés
 * des champs de la norme sont lus s'ils sont lisibles ; sinon la clé sert de libellé. Jamais un secret.
 */
export async function sitesAApprendrePourMission(db: SupabaseClient, nonAppris: readonly SiteAApprendre[] | undefined, trouves: readonly string[],
  reponses: Readonly<Record<string, string>>): Promise<{ sites: SiteAApprendre[]; fiches: Record<string, string[]> }> {
  const plat = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  const sites = (nonAppris ?? []).filter((s) => s.noms.some((n) => trouves.some((t) => plat(t) === plat(n) || memePlateforme(t, n))))
    .map((s) => ({ ...s, noms: [...s.noms, ...trouves.filter((t) => s.noms.some((n) => plat(t) === plat(n) || memePlateforme(t, n)))]
      .filter((x, i, l) => l.findIndex((y) => plat(y) === plat(x)) === i) }));
  if (!sites.length) return { sites: [], fiches: {} };
  const libelles: Record<string, string> = {};
  try {
    const { data } = await db.from("champs_norme").select("cle, nom, genre").in("genre", ["plateforme", "mutuelle"]);
    for (const c of (data ?? []) as { cle: string; nom: string }[]) if (c.cle && c.nom && !libelles[c.cle]) libelles[c.cle] = c.nom;
  } catch { /* libellés illisibles : la clé sert de libellé */ }
  const fiches: Record<string, string[]> = {};
  for (const s of sites) {
    if (fiches[s.plateforme]) continue;
    fiches[s.plateforme] = s.noms.map((n) => lignesDeLaFiche(n, reponses, libelles)).find((l) => l.length) ?? [];
  }
  return { sites, fiches };
}

/**
 * Les accès d'une mission sans ceux du portail d'une mutuelle qui n'accepte pas les robots (règle « sans_portail »,
 * lib/facturation-portail.ts) : ni le logiciel ni la messagerie ne sont jamais retirés. Lecture limitée au magasin
 * `ownerId` : noms, types et adresses, jamais un identifiant ni un mot de passe. Règle sans cette marque, liste vide ou
 * lecture impossible : la liste telle quelle (la consigne de la mission et le garde-fou du robot restent en place).
 */
export async function autresSansPortail(db: SupabaseClient, ownerId: string, ids: readonly string[], regle: ReglePortail | null | undefined): Promise<string[]> {
  if (!portailSansRobot(regle) || !ids.length) return [...ids];
  try {
    const { data, error } = await db.from("acces").select("id, nom, type, url").eq("owner_id", ownerId).in("id", [...ids]);
    if (error || !Array.isArray(data)) return [...ids];
    return idsHorsPortail(ids, data as { id: string; nom: string | null; type: string | null; url: string | null }[], regle);
  } catch {
    return [...ids];
  }
}

/** « Ajoutez l'accès … dans Sites & accès » dans la conversation du dossier, une seule fois par site et par dossier. */
export async function prevenirAccesManquants(db: SupabaseClient, ownerId: string, dossierId: string, manquants: readonly string[]) {
  for (const site of manquants) {
    const texte = messageAccesDossierManquant(site);
    const { data: deja } = await db.from("observations").select("id").eq("owner_id", ownerId).eq("dossier_id", dossierId).eq("texte", texte).limit(1);
    if (deja?.length) continue;
    await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte });
  }
}

/**
 * Ce qu'une mission emporte d'un dossier : sa mise en texte, ses pièces encore présentes, les choix de la vente
 * et les noms qu'il donne (mutuelle, plateforme). Toujours limité au magasin : un dossier d'un autre magasin rend null.
 */
export async function dossierPourMission(db: SupabaseClient, ownerId: string, dossierId: string) {
  const { data: dossier } = await db.from("dossiers").select("titre, type, etape, champs").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
  if (!dossier) return null;
  const [{ data: pecs }, { data: docs }, { data: factures }] = await Promise.all([
    db.from("prises_en_charge").select("statut, numero_pec, organisme, plateforme, montant_demande, montant_accorde, date_validite, motif, updated_at, details")
      .eq("dossier_id", dossierId).eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(1),
    db.from("documents").select("id, nom, expire_le").eq("dossier_id", dossierId).eq("owner_id", ownerId).order("created_at", { ascending: false }),
    // Les factures du dossier : le robot sait qu'elles existent dans le logiciel et si elles sont envoyées
    db.from("factures").select("numero, statut, details").eq("dossier_id", dossierId).eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(5),
  ]);
  const pec = ((pecs ?? [])[0] as PecMission | undefined) ?? null;
  // Seulement les pièces encore présentes : une ordonnance temporaire dont le délai est passé n'est plus jointe
  const maintenant = new Date().toISOString();
  const toutes = ((docs ?? []) as { id: string; nom: string; expire_le?: string | null }[])
    .filter((d) => !d.expire_le || d.expire_le > maintenant).map(({ id, nom }) => ({ id, nom }));
  const pieces = toutes.slice(0, MAX_PIECES_MISSION);
  return {
    contexte: contexteDossier({ dossier: dossier as { titre: string; type: string | null; etape: string | null; champs: unknown }, pec, pieces, piecesNonJointes: toutes.length - pieces.length, factures: (factures ?? []) as { numero: string; statut: string; details?: unknown }[] }),
    documentIds: pieces.map((p) => p.id), vente: venteDuDossier(dossier.champs), noms: nomsDuDossier(dossier.champs, pec),
  };
}

/**
 * Crée la mission qui fait exécuter un savoir-faire appris par le robot (maintenant ou planifié).
 * Lancée depuis un dossier sans contexte fourni, elle emporte le dossier : informations, pièces et choix de la vente.
 * Depuis un dossier ou planifiée, elle applique les autorisations du magasin : rend null, après avoir prévenu
 * l'opticien, s'il s'occupe lui-même de l'opération principale.
 */
export async function missionDepuisSavoir(
  db: SupabaseClient, ownerId: string, sf: Savoir, origine: "manuel" | "planifie" | "vente", dossierId: string | null = null,
  contexte = "", documentIds: string[] = [], vente?: Record<string, unknown>,
  options: {
    /** Appliquer les autorisations même sans dossier (tâche lancée par l'opticien depuis le tableau de bord). */ autorisations?: boolean;
    /** Identifiant imposé : celui de l'étape du parcours qui lance cette action, pour suivre l'étape. */ id?: string;
    /** Ce que l'opticien précise au lancement (référence à rechercher…), ajouté aux informations du dossier. */ complement?: string;
    /**
     * Opérations du parcours d'où vient l'action (étape lancée seule) : les autorisations du magasin s'appliquent à
     * celles-ci plutôt qu'à l'action, qui n'en nomme aucune.
     */ operations?: OperationsMission | null;
    /**
     * Point de départ d'une vente « J'ai déjà commencé » : les premières actions du parcours, déjà faites par le
     * magasin, ne sont pas envoyées au robot, et la consigne de départ est écrite en tête de la procédure.
     */ pointDeDepart?: { actionsFaites: number; consigne: string };
    /**
     * Tâche non publiée lancée par la créatrice sur son dossier (« à former ») : la consigne d'apprentissage EN TÊTE
     * des instructions et donnees.a_former (Miya la fait seule, selon les autorisations du magasin ; ses gestes deviennent une proposition).
     */ aFormer?: boolean;
    /**
     * Les choix faits pour cette vente, opération par opération (« Qui fait la suite », « Validation avant envoi »,
     * autorisations figées à la vente) : appliqués par la garde en plus de ceux du magasin, seulement plus prudents.
     */ decisionsVente?: DecisionsVente;
  } = {},
) {
  // Jamais deux fois la même opération sur un dossier : la mission déjà en cours est rendue, rien n'est créé
  if (dossierId) {
    const deja = await missionEnCoursDuDossier(db, ownerId, dossierId, { type: "executer_savoir_faire", savoirFaireId: sf.id });
    if (deja) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: messageDejaEnCours(sf.titre) });
      return deja;
    }
  }
  const { data: mag } = await db.from("magasins").select("autonomie, parametres").eq("owner_id", ownerId).maybeSingle();
  const parametres = (mag?.parametres as Record<string, unknown> | null) ?? null;
  const { data: accesMagasin } = await db.from("acces").select("nom, type").eq("owner_id", ownerId);
  // Lancée depuis un dossier sans rien d'autre : la mission emporte ce que le dossier contient
  const duDossier = dossierId && !contexte ? await dossierPourMission(db, ownerId, dossierId) : null;
  const texte = [contexte || duDossier?.contexte || "", options.complement?.trim() ?? ""].filter(Boolean).join("\n");
  const pieces = documentIds.length ? documentIds : duDossier?.documentIds ?? [];
  const choixVente = vente ?? duDossier?.vente;
  const reponses = reponsesDesFiches(avecReglagesDeBase((parametres?.connaissances ?? {}) as Connaissances, await chargerDefautsPlateformes(db)));
  // Plateforme et mutuelle du dossier ou de la vente, relues avec le catalogue (« ALMERYS » tapé comme mutuelle est une
  // plateforme) et les réponses du magasin
  const noms = await nomsDesSitesDeMission(db, duDossier?.noms ?? nomsDuDossier({ vente: choixVente, mutuelle: choixVente?.mutuelle }), reponses);
  // Mission d'un dossier : les accès du magasin à ces sites, lus une fois. Une mutuelle dont le magasin a l'accès, sans
  // plateforme nommée, est traitée comme une plateforme (version du site, ou site à apprendre ; aucune question)
  const lus = dossierId ? await sitesDuDossierPourMission(db, ownerId, { noms, parametres, dejaPris: [], reponses }) : null;
  const complete = await procedureComplete(db, sf.id, {
    magasin: ownerId, plateformes: noms.plateformes, mutuelles: noms.mutuelles, reponses,
    acces: (accesMagasin ?? []).map((a) => a.nom as string),
    logiciels: (accesMagasin ?? []).filter((a) => a.type === "logiciel").map((a) => a.nom as string),
    vente: estChoixVente(choixVente) ? choixVente : null, actionsFaites: options.pointDeDepart?.actionsFaites ?? 0,
    accessibles: lus?.trouves,
  });
  const operations = operationsDuSavoir({ id: sf.id, declencheur: complete?.declencheur });
  // Une demande de prise en charge déjà envoyée ou accordée sur ce dossier : pas de nouvelle demande
  if (dossierId && operations.principale === "auto.pec") {
    const { data: pecs } = await db.from("prises_en_charge").select("statut, numero_pec, organisme")
      .eq("owner_id", ownerId).eq("dossier_id", dossierId).order("created_at", { ascending: false });
    const envoyee = pecDejaEnvoyee(pecs ?? []);
    if (envoyee) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: messagePecDejaEnvoyee(envoyee) });
      return null;
    }
  }
  // Lunettes et lentilles d'un même client (lib/pec-mixte.ts) : un dossier lentilles qui attend la facturation des
  // lunettes ne lance aucune demande de prise en charge (vente, lot, planification, lancement à la main) ; sinon la règle
  // de la plateforme (La norme), si elle en a une, passe en tête des instructions. Sans règle : rien ne change.
  // Ce que fait CETTE mission : son parcours publié ; une étape lancée seule (options.id) d'après son action (son titre),
  // jamais d'après tout le parcours d'où elle vient ; un point de départ « déjà commencé » (PEC envoyée, accord reçu,
  // commande, facture) ne fait jamais de demande
  const connues = operationsConnues({ id: sf.id, declencheur: complete?.declencheur });
  const engage = !options.pointDeDepart && !estBrouillonDeDepart(sf.id)
    && engageUnePec({ operations: connues ?? (options.id ? null : options.operations ?? null), titre: sf.titre });
  const pecMixte = dossierId ? await pecMixteDeLaMission(db, ownerId, dossierId, noms, { regle: engage }) : null;
  if (pecMixte?.attente && engage) {
    await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: messageAttenteLunettes(pecMixte.attente) });
    return null;
  }
  const reglePecMixte = engage ? pecMixte?.regle ?? null : null;
  const avecPecMixte = (t: string) => pecMixte?.attente ? instructionsAvecAttenteLunettes(t, pecMixte.attente)
    : reglePecMixte ? instructionsAvecPecMixte(t, reglePecMixte, pecMixte!.situation, new Date()) : t;
  // Jamais deux factures pour un dossier (lib/double-facture.ts) : une mission qui refait une facture est refusée si une
  // facture est déjà émise, sauf pour reprendre l'envoi d'une facture déjà faite (consigne en tête : pas de nouvelle facture)
  let consigneFactureFaite = "";
  if (dossierId && refaitUneFacture({ principale: (options.operations ?? operations).principale, titre: sf.titre })) {
    const { data: fs, error: erreurFactures } = await db.from("factures").select("numero, statut, details").eq("owner_id", ownerId).eq("dossier_id", dossierId);
    const decision = decisionDoubleFacture(erreurFactures ? null : (fs ?? []) as FactureGardee[]);
    if (decision.genre === "refus") {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: decision.message });
      return null;
    }
    if (decision.genre === "envoi_seul") {
      // L'état de l'envoi relu (lib/envoi-par-miya-serveur.ts) : jamais de double dépôt (Miya dit l'avoir déposée, une de
      // ses missions s'en occupe, accès manquant…) ; « À envoyer par Miya » : la consigne avec le dépôt
      const { gardeEnvoiSeul } = await import("@/lib/envoi-par-miya-serveur");
      const { consigneFactureFaite: consigne } = await import("@/lib/envoi-par-miya");
      const envoi = await gardeEnvoiSeul(db, ownerId, dossierId, decision.numero);
      if (envoi.genre === "refus") {
        await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: envoi.message });
        return null;
      }
      consigneFactureFaite = `${consigne(envoi) || decision.consigne}\n\n`;
    }
  }
  // Autorisations du magasin, opération par opération : pour toute mission d'un dossier ou planifiée
  const garde = dossierId || origine === "planifie" || options.autorisations
    ? gardeMission(options.operations ?? operations, parametres, mag?.autonomie as string | null, origine, sf.titre, options.decisionsVente)
    : null;
  if (garde && !garde.creer) {
    await creerTache(db, ownerId, { type: "autre", source: "agent", dossier_id: dossierId, titre: `${sf.titre} : à faire par vous`, detail: garde.message ?? "" });
    if (dossierId) await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: garde.message ?? "" });
    return null;
  }
  await demanderSiNouveau(db, ownerId, sujetsDe({ typeMission: "executer_savoir_faire" }));
  // Sites des mini-tâches et sites complémentaires : toujours les accès de CE magasin (le même accès s'il est à lui,
  // sinon le sien du même nom) ; un accès d'un autre magasin n'est jamais donné à la mission
  const autresSet = new Set<string>(await accesPropresDuMagasin(db, ownerId,
    { ids: complete?.accesIds ?? [], noms: complete?.sites ?? [], principal: sf.acces_id ?? null, parametres }));
  // Mission d'un dossier : les accès du magasin reliés à la plateforme et à la mutuelle du dossier, quand elle peut en avoir
  // besoin (une mission sans dossier ne change pas)
  const emporte = (ops: OperationsMission) => emporteSitesDuDossier({ savoirId: sf.id, operations: ops, versionsParSite: complete?.versionsParSite });
  const dejaPris = [...autresSet, ...(sf.acces_id ? [sf.acces_id] : [])];
  const sitesDossier = lus && (emporte(operations) || (options.operations ? emporte(options.operations) : false))
    ? { ...lus, ids: lus.ids.filter((id) => !dejaPris.includes(id)) }
    : null;
  for (const id of sitesDossier?.ids ?? []) autresSet.add(id);
  // Site du dossier qu'aucune version n'a appris, dont le magasin a l'accès : « suivez sa fiche » en tête des instructions,
  // et la règle dans donnees (ce que Miya y fait devient une proposition d'étapes ; aucune question en plus)
  const apprendre = sitesDossier ? await sitesAApprendrePourMission(db, complete?.nonAppris, sitesDossier.trouves, reponses) : null;
  // Mission de facturation : la messagerie du magasin, pour envoyer la facture (sauf « Je m'en occupe » pour cet envoi)
  const autres = await autresAvecMessagerie(db, ownerId, {
    type: "executer_savoir_faire", titre: sf.titre, donnees: { savoir_faire_id: sf.id, ...(choixVente ? { vente: choixVente } : {}) },
  }, { autres: [...autresSet], principal: sf.acces_id, magasin: { parametres, autonomie: (mag?.autonomie as string | null) ?? null } });
  // Plateforme où l'opticien facture lui-même (« Qui facture sur le portail », La norme) : la mission de facturation fait
  // la facture dans le logiciel, relève les valeurs et ne facture jamais sur le portail (consigne en tête des instructions,
  // règle gardée dans donnees pour le garde-fou du robot et l'enregistrement de la facture)
  const donneesFacture = { savoir_faire_id: sf.id, ...(choixVente ? { vente: choixVente } : {}) };
  const portail = missionQuiFacture({ type: "executer_savoir_faire", titre: sf.titre, donnees: donneesFacture })
    ? regleFacturationPortail(noms, (await chargerFacturationPortail(db)) ?? []) : null;
  // Portail d'une mutuelle qui n'accepte pas les robots (Ociane Matmut) : ni parmi les sites de la mission, ni parmi
  // les sites à apprendre, ni réclamé à l'opticien (« Ajoutez l'accès … ») ; la consigne dit de ne jamais l'ouvrir
  const autresMission = await autresSansPortail(db, ownerId, autres, portail);
  const aApprendre = apprendre ? { ...apprendre, sites: apprendre.sites.filter((s) => !siteAApprendreDuPortail(s, portail)) } : null;
  const manquants = (sitesDossier?.manquants ?? []).filter((n) => !portailSansRobot(portail) || !nommeLePortail(n, portail));
  const statut = garde ? garde.statut : "en_attente";
  // Vente confiée à Miya : le délai du magasin est posé dès l'insertion, le robot ne peut pas la prendre avant
  const pasAvant = pasAvantALaCreation({ origine, statut, vente: choixVente, parametres, maintenant: new Date() });
  const { data, error } = await db.from("missions").insert({
    ...(options.id ? { id: options.id } : {}),
    owner_id: ownerId, acces_id: sf.acces_id, autres_acces_ids: autresMission, type: "executer_savoir_faire", dossier_id: dossierId,
    document_ids: pieces,
    titre: sf.titre,
    // Le site du dossier (plateforme, ou mutuelle en direct) : où aller, sans rien demander à l'opticien
    instructions: avecPecMixte((options.aFormer ? `${CONSIGNE_A_FORMER}\n\n` : "") + consigneFactureFaite + instructionsAvecSitesAApprendre(instructionsAvecFacturationPortail(instructionsAvecSitesDuDossier(instructionsSavoir({
      titre: sf.titre, procedure: [options.pointDeDepart?.consigne, complete?.procedure || sf.procedure].filter(Boolean).join("\n"), contexte: texte, source: contexte ? "opticien" : "dossier",
      autorisations: garde?.consignes, methodes: methodesSansSitesAApprendre(complete?.methodes, aApprendre?.sites ?? []),
    }), sitesDossier?.consigne ?? ""), portail), aApprendre?.sites ?? [], aApprendre?.fiches)),
    donnees: { savoir_faire_id: sf.id, origine, ...(choixVente ? { vente: choixVente } : {}), ...(complete?.versions.length ? { versions: complete.versions } : {}),
      ...(portail ? { facturation_portail: portail } : {}), ...(aApprendre?.sites.length ? { sites_a_apprendre: aApprendre.sites } : {}),
      ...(reglePecMixte ? { pec_mixte: donneesPecMixte(reglePecMixte, pecMixte!.situation) } : {}),
      ...(options.aFormer ? { a_former: true } : {}), ...(pasAvant ? { pas_avant: pasAvant } : {}) },
    statut,
  }).select("id").single();
  // Deux clics sur la même étape : la mission existe déjà sous cet identifiant, c'est elle qui est suivie
  if (error?.code === "23505" && options.id) return options.id;
  if (data?.id && dossierId && manquants.length) await prevenirAccesManquants(db, ownerId, dossierId, manquants);
  return (data?.id as string) ?? null;
}

/**
 * La mission facture-t-elle dans le logiciel ? Lecture du site (estMissionFacturation) : une vente « À facturer » garde
 * son choix dans les missions lancées ensuite depuis le dossier, mais un suivi des paiements, une annulation ou une
 * commande ne facture pas (la lecture du robot, estMissionDeFacturation, les compte : la consigne leur ferait refaire
 * une facture).
 */
export function missionQuiFacture(m: { type: string; titre?: string | null; donnees?: unknown }): boolean {
  return estMissionFacturation(m);
}

/**
 * À la relance d'une mission de facturation d'un dossier : « Qui facture sur le portail » relu aujourd'hui pour la
 * plateforme du dossier (le réglage a pu changer, ou la mission a été créée avant lui). Une mission qui ne facture pas
 * et porte encore la règle la perd ({ regle: null }). Rend null quand rien n'est à revoir : mission sans dossier, qui
 * ne facture pas et n'a pas la règle, ou lecture impossible (rien n'est alors changé). Lecture limitée au magasin `ownerId`.
 */
export async function facturationPortailALaRelance(db: SupabaseClient, ownerId: string, m: {
  type: string; titre?: string | null; donnees?: unknown; instructions?: string | null; dossier_id?: string | null;
}): Promise<{ regle: ReglePortail | null } | null> {
  const revoir = portailALaReprise(m);
  if (!revoir) return null;
  if (revoir === "retirer") return { regle: null };
  const [{ data: dossier, error }, { data: pecs }] = await Promise.all([
    db.from("dossiers").select("champs").eq("id", m.dossier_id).eq("owner_id", ownerId).maybeSingle(),
    db.from("prises_en_charge").select("organisme, plateforme").eq("dossier_id", m.dossier_id).eq("owner_id", ownerId)
      .order("created_at", { ascending: false }).limit(1),
  ]);
  if (error || !dossier) return null;
  const cartes = await chargerFacturationPortail(db);
  if (!cartes) return null;
  const regle = regleFacturationPortail(nomsDuDossier(dossier.champs, ((pecs ?? [])[0] as PecMission | undefined) ?? null), cartes);
  // Lecture incomplète aujourd'hui (cartes des mutuelles ou liens mutuelle → plateforme illisibles) : une règle déjà
  // posée (pour Ociane Matmut, ou la seule plateforme d'une mutuelle…) n'est pas retirée pour autant, comme le classement
  if (!regle && !cartesCompletes(cartes) && regleDeMission(m.donnees, m.instructions)) return null;
  return { regle };
}

/**
 * Ce qu'une reprise de mission écrit pour « Qui facture sur le portail » : les instructions (déjà préparées pour la
 * reprise) avec la consigne relue, ou sans elle, et `donnees` avec la règle du jour (null : `donnees` ne change pas).
 * Lecture impossible : les instructions données et aucun changement de `donnees`. À appeler par tout chemin de reprise.
 */
export async function repriseAvecFacturationPortail(db: SupabaseClient, ownerId: string, m: {
  type: string; titre?: string | null; donnees?: unknown; instructions?: string | null; dossier_id?: string | null;
}, instructions: string | null): Promise<{ instructions: string | null; donnees: Record<string, unknown> | null }> {
  // Le site du dossier relu aujourd'hui (instructionsSitesALaReprise) : écrit par tous les chemins qui passent ici
  const avecSites = await instructionsSitesALaReprise(db, ownerId, m, instructions);
  const portail = await facturationPortailALaRelance(db, ownerId, m);
  if (!portail) return { instructions: avecSites, donnees: null };
  return {
    instructions: avecSites == null && !portail.regle ? avecSites : instructionsAvecFacturationPortail(avecSites, portail.regle),
    donnees: donneesAvecReglePortail(m.donnees, portail.regle),
  };
}

/** Heure, jour de semaine (1 = lundi) et jour du mois, à l'heure de Paris. */
function maintenantParis() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris", hour: "numeric", hourCycle: "h23", weekday: "short", day: "numeric",
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const jours = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return { heure: Number(p.hour), jourSemaine: jours.indexOf(String(p.weekday)) + 1, jourMois: Number(p.day) };
}

/** Appelé toutes les heures : lance les savoir-faire planifiés arrivés à échéance. */
export async function executerPlanifications(admin: SupabaseClient) {
  const { heure, jourSemaine, jourMois } = maintenantParis();
  const { data: plans } = await admin.from("planifications")
    .select("id, owner_id, frequence, heure, jour_semaine, jour_mois, derniere_execution, savoir_faire(id, titre, procedure, acces_id)")
    .eq("actif", true).eq("heure", heure);
  let lances = 0;
  for (const p of plans ?? []) {
    const jourOk = p.frequence === "quotidien"
      || (p.frequence === "hebdomadaire" && p.jour_semaine === jourSemaine)
      || (p.frequence === "mensuel" && p.jour_mois === jourMois);
    const dejaFait = p.derniere_execution && Date.now() - new Date(p.derniere_execution).getTime() < 20 * 3600_000;
    const sf = p.savoir_faire as unknown as Savoir | null;
    if (!jourOk || dejaFait || !sf) continue;
    const missionId = await missionDepuisSavoir(admin, p.owner_id, sf, "planifie");
    await admin.from("planifications").update({ derniere_execution: new Date().toISOString() }).eq("id", p.id);
    if (missionId) lances++;
  }
  return lances;
}

/**
 * Les sites que la tâche d'une mission donne AUJOURD'HUI au magasin de la mission : sites complémentaires du parcours,
 * accès des étapes et sites des actions reliées, dans la version du dossier. 22/12 : un site complémentaire ajouté à
 * la tâche après la création de la mission n'arrivait jamais au robot (« la mission n'a accès qu'à MyEasy »). 23/12 :
 * aussi les accès du magasin à la plateforme et à la mutuelle de la mission (dossier, demande de tâche, vente) quand
 * elle en a besoin, comme à sa création : un accès ajouté après « Ajoutez l'accès … » rejoint la mission qui repart,
 * même pour une demande libre du formulaire de demande de tâche (sans parcours : toutes les opérations).
 * Lecture impossible ou mission sans tâche : liste vide, rien ne change.
 */
export async function accesDeLaTacheDuMoment(db: SupabaseClient, ownerId: string, m: {
  donnees?: unknown; dossier_id?: string | null; acces_id?: string | null;
}): Promise<string[]> {
  return (await sitesDeLaTacheDuMoment(db, ownerId, m)).ids;
}

/**
 * Les sites de la tâche d'une mission aujourd'hui (accesDeLaTacheDuMoment) et le bloc « site du dossier » de ses
 * instructions relu avec les noms et les accès du moment (consigneSitesDuDossier ; "" : rien à écrire, le bloc est
 * retiré). « consigne » null : mission sans tâche, ou lecture impossible (les instructions ne changent pas).
 */
async function sitesDeLaTacheDuMoment(db: SupabaseClient, ownerId: string, m: {
  donnees?: unknown; dossier_id?: string | null; acces_id?: string | null;
}): Promise<{ ids: string[]; consigne: string | null }> {
  const d = m.donnees && typeof m.donnees === "object" && !Array.isArray(m.donnees) ? m.donnees as Record<string, unknown> : {};
  const savoirId = typeof d.savoir_faire_id === "string" ? d.savoir_faire_id : null;
  // Demande libre du formulaire de demande de tâche : pas de parcours, mais sa plateforme et sa mutuelle comptent
  const libre = !savoirId && !!d.tache && typeof d.tache === "object";
  if (!savoirId && !libre) return { ids: [], consigne: null };
  try {
    const [{ data: mag }, { data: accesMagasin }] = await Promise.all([
      db.from("magasins").select("parametres").eq("owner_id", ownerId).maybeSingle(),
      db.from("acces").select("nom, type").eq("owner_id", ownerId),
    ]);
    const parametres = (mag?.parametres as Record<string, unknown> | null) ?? null;
    const duDossier = m.dossier_id ? await dossierPourMission(db, ownerId, m.dossier_id) : null;
    const venteLue = estChoixVente(d.vente) ? d.vente : duDossier?.vente;
    const reponses = reponsesDesFiches(avecReglagesDeBase((parametres?.connaissances ?? {}) as Connaissances, await chargerDefautsPlateformes(db)));
    // Les noms du dossier, ou de la vente, plus ceux de la demande de tâche (donnees.tache.demande.perimetre)
    const noms = await nomsDesSitesDeMission(db,
      nomsDeLaMission(duDossier?.noms ?? nomsDuDossier({ vente: venteLue, mutuelle: (venteLue as { mutuelle?: unknown } | undefined)?.mutuelle }), { tache: d.tache }),
      reponses);
    const lus = noms.plateformes.length || noms.mutuelles.length
      ? await sitesDuDossierPourMission(db, ownerId, { noms, parametres, dejaPris: [], reponses }) : null;
    if (!savoirId) {
      // Demande libre : toutes les opérations, comme à sa création (creerMissionTache)
      const emporte = !!lus && emporteSitesDuDossier({ savoirId: null, operations: operationsDuSavoir({}) });
      return { ids: emporte ? lus.ids.filter((id) => id !== m.acces_id) : [], consigne: emporte ? lus.consigne : "" };
    }
    const complete = await procedureComplete(db, savoirId, {
      magasin: ownerId, plateformes: noms.plateformes, mutuelles: noms.mutuelles, reponses,
      acces: (accesMagasin ?? []).map((a) => a.nom as string),
      logiciels: (accesMagasin ?? []).filter((a) => a.type === "logiciel").map((a) => a.nom as string),
      vente: estChoixVente(venteLue) ? venteLue : null, accessibles: lus?.trouves,
    });
    if (!complete) return { ids: [], consigne: null };
    const propres = await accesPropresDuMagasin(db, ownerId, { ids: complete.accesIds, noms: complete.sites, principal: m.acces_id ?? null, parametres });
    // Les accès de la plateforme et de la mutuelle, pour une tâche qui en a besoin (emporteSitesDuDossier)
    const emporte = lus && emporteSitesDuDossier({
      savoirId, operations: operationsDuSavoir({ id: savoirId, declencheur: complete.declencheur }), versionsParSite: complete.versionsParSite,
    });
    const duSite = emporte ? lus.ids.filter((id) => id !== m.acces_id && !propres.includes(id)) : [];
    return { ids: [...propres, ...duSite], consigne: emporte ? lus.consigne : "" };
  } catch {
    return { ids: [], consigne: null };
  }
}

/**
 * À chaque reprise d'une mission (relance, réponse dans la conversation, relance d'étape, document reçu, départ d'une
 * mission prévue) : le bloc « site du dossier » est réécrit avec les noms et les accès du moment (un accès ajouté
 * depuis « Ajoutez l'accès … » y figure), et les anciennes phrases de la vente (« ne choisis pas un portail seulement
 * parce qu'un accès existe », « portail à faire confirmer par l'opticien ») sont remplacées (consignesPlateformeAJour).
 * Le robot en service, même ancien, lit ces instructions. Lecture impossible : seules les anciennes phrases changent.
 */
export async function instructionsSitesALaReprise(db: SupabaseClient, ownerId: string, m: {
  donnees?: unknown; dossier_id?: string | null; acces_id?: string | null;
}, instructions: string | null): Promise<string | null> {
  if (instructions == null) return instructions;
  const aJour = consignesPlateformeAJour(instructions);
  const { consigne } = await sitesDeLaTacheDuMoment(db, ownerId, m);
  return consigne === null ? aJour : instructionsAvecSitesDuDossier(aJour, consigne);
}

/**
 * Les sites d'une mission qui repart (relance, reprise depuis la conversation, « vérifié, reprendre ») : ceux qu'elle
 * avait, plus ceux que sa tâche donne aujourd'hui au magasin, plus la messagerie d'une facturation. Rien n'est retiré,
 * sauf le portail d'une mutuelle qui n'accepte pas les robots quand la facturation de la mission y est faite par
 * l'opticien (règle relue aujourd'hui, sinon celle de la mission : autresSansPortail).
 */
export async function autresALaReprise(db: SupabaseClient, ownerId: string, m: {
  type: string; titre: string; donnees?: unknown; dossier_id?: string | null; acces_id?: string | null; autres_acces_ids?: readonly string[] | null;
  instructions?: string | null;
}): Promise<string[]> {
  const principal = m.acces_id ?? null;
  const avant = [...(m.autres_acces_ids ?? [])];
  try {
    // Les sites qu'elle avait, de ce magasin seulement (une mission créée avant le 22/12 a pu garder ceux de la
    // créatrice) ; lecture impossible : ils restent tels quels
    const [lus, deLaTache] = await Promise.all([
      avant.length ? db.from("acces").select("id").eq("owner_id", ownerId).in("id", avant) : Promise.resolve({ data: [], error: null }),
      accesDeLaTacheDuMoment(db, ownerId, m),
    ]);
    const siens = lus.error ? avant : avant.filter((id) => (lus.data ?? []).some((a: { id: string }) => a.id === id));
    const union = [...new Set([...siens, ...deLaTache])].filter((id) => id && id !== principal);
    const autres = await autresAvecMessagerie(db, ownerId, { type: m.type, titre: m.titre, donnees: m.donnees }, { autres: union, principal });
    const relue = await facturationPortailALaRelance(db, ownerId, { ...m, instructions: m.instructions ?? null }).catch(() => null);
    return await autresSansPortail(db, ownerId, autres, relue ? relue.regle : regleDeMission(m.donnees, m.instructions));
  } catch {
    return avant;
  }
}
