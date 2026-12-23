// 23/12, l'opticienne : « quand je sélectionne la plateforme, Miya va sur la plateforme et fait le nécessaire ; quand
// c'est une mutuelle en direct, elle me demande à chaque fois sur quel site aller. Je veux le même fonctionnement. »
// Une mutuelle dont le magasin a l'accès est traitée comme une plateforme ; un nom de plateforme tapé comme mutuelle est
// une plateforme ; les champs du formulaire de demande de tâche comptent ; aucune question sur le site.
// Noms d'organismes réels (permis), aucun nom de client ni numéro réel.
import test from "node:test";
import assert from "node:assert/strict";
import {
  accesDesSitesDuDossier, consigneSitesDuDossier, instructionsAvecSitesDuDossier, messageAccesDossierManquant, mutuelleParPlateforme,
  nomsAccessibles, nomsAvecFormulaire, nomsDeLaMission, nomsPourLesSites, plateformeDuCatalogue, sitesNonAppris,
} from "../lib/sites-dossier";
import { choisirVersion, type AccesConnu, type VersionAction } from "../lib/versions-action";
import { ENTETE_REPRISE } from "../lib/reprise-mission";
import { readFileSync } from "node:fs";

// Le catalogue de la créatrice (extrait) : ALMERYS est une plateforme, APGIS et Ociane Matmut des mutuelles
const CATALOGUE = {
  plateformes: ["Almerys", "Viamedis", "SP Santé", "iSanté", "Santéclair", "Mercer Pro Santé", "Hélium (Gestion Santé)", "TP+"],
  mutuelles: ["APGIS", "Ociane Matmut", "Génération", "Groupama", "Solimut"],
};

// Les accès du magasin (cas réels du 22-23/12) : APGIS sous son nom, OCIANE et SP Santé sous leur adresse
const ACCES: AccesConnu[] = [
  { id: "logiciel", nom: "MyEasy", type: "logiciel", url: "https://login.myeasyoptic.com" },
  { id: "mail", nom: "Messagerie", type: "email", url: "https://mail.exemple.fr" },
  { id: "apgis", nom: "APGIS", type: "portail_mutuelle", url: "https://espaceprofessionnel.apgis.com/" },
  { id: "ociane", nom: "espace-professionnels-sante.ociane.matmut.fr", type: "portail_mutuelle", url: "https://espace-professionnels-sante.ociane.matmut.fr/accueil" },
  { id: "sp", nom: "www.spsante.fr", type: "portail_mutuelle", url: "https://www.spsante.fr/login" },
  { id: "almerys", nom: "Almerys", type: "plateforme", url: "https://www.almerys.com" },
];

test("catalogue : « ALMERYS » tapé comme mutuelle est la plateforme Almerys ; une vraie mutuelle reste une mutuelle", () => {
  assert.equal(plateformeDuCatalogue("ALMERYS", CATALOGUE), "Almerys");
  assert.equal(plateformeDuCatalogue("Mercer", CATALOGUE), "Mercer Pro Santé");
  assert.equal(plateformeDuCatalogue("Hélium", CATALOGUE), "Hélium (Gestion Santé)");
  assert.equal(plateformeDuCatalogue("APGIS", CATALOGUE), null);
  assert.equal(plateformeDuCatalogue("OCIANE", CATALOGUE), null, "« OCIANE » désigne la mutuelle Ociane Matmut");
  assert.equal(plateformeDuCatalogue("Génération", CATALOGUE), null);
  assert.equal(plateformeDuCatalogue("Je ne sais pas", CATALOGUE), null);
  assert.equal(plateformeDuCatalogue("ALMERYS", null), null, "catalogue illisible : rien n'est reclassé");
  // Un nom trop court ne reconnaît rien d'autre que lui-même
  assert.equal(plateformeDuCatalogue("TP", CATALOGUE), null);
  assert.equal(plateformeDuCatalogue("tp+", CATALOGUE), "TP+");
});

test("noms des sites : sans plateforme nommée, la plateforme du catalogue et celle donnée par le magasin passent en plateforme", () => {
  assert.deepEqual(nomsPourLesSites({ plateformes: [], mutuelles: ["ALMERYS"] }, { catalogue: CATALOGUE }), { plateformes: ["Almerys"], mutuelles: [] });
  assert.deepEqual(nomsPourLesSites({ plateformes: [], mutuelles: ["APGIS"] }, { catalogue: CATALOGUE }), { plateformes: [], mutuelles: ["APGIS"] });
  // Une plateforme nommée reste la seule plateforme (la demande passe par elle, comme avant)
  assert.deepEqual(nomsPourLesSites({ plateformes: ["Viamedis"], mutuelles: ["ALMERYS"] }, { catalogue: CATALOGUE }), { plateformes: ["Viamedis"], mutuelles: ["ALMERYS"] });
  // « Par une plateforme : Santéclair » répondu par le magasin pour cette mutuelle
  const reponses = { "plateforme-groupama.passage": "Par une plateforme", "plateforme-groupama.passage_plateforme": "Santéclair" };
  assert.deepEqual(nomsPourLesSites({ plateformes: [], mutuelles: ["Groupama"] }, { catalogue: CATALOGUE, reponses }), { plateformes: ["Santéclair"], mutuelles: ["Groupama"] });
  assert.equal(mutuelleParPlateforme("Groupama", reponses), true);
  assert.equal(mutuelleParPlateforme("Groupama", { "plateforme-groupama.passage": "Selon la carte du client" }), true);
  assert.equal(mutuelleParPlateforme("Groupama", { "plateforme-groupama.passage": "Par son site, en direct" }), false);
  // Sans doublon, réponses d'attente écartées
  assert.deepEqual(nomsPourLesSites({ plateformes: ["Je ne sais pas"], mutuelles: ["APGIS", "apgis"] }), { plateformes: [], mutuelles: ["APGIS"] });
});

test("formulaire de demande de tâche : sa plateforme et sa mutuelle s'ajoutent à celles du dossier, avec ou sans dossier", () => {
  assert.deepEqual(nomsAvecFormulaire(null, { mutuelle: "APGIS" }), { plateformes: [], mutuelles: ["APGIS"] });
  assert.deepEqual(nomsAvecFormulaire({ plateformes: [], mutuelles: ["Génération"] }, { plateforme: "SP Santé", mutuelle: "génération" }),
    { plateformes: ["SP Santé"], mutuelles: ["Génération"] });
  assert.deepEqual(nomsAvecFormulaire({ plateformes: [], mutuelles: [] }, { plateforme: "", mutuelle: "Je ne sais pas" }), { plateformes: [], mutuelles: [] });
  // Une mission déjà créée : dossier + donnees.tache.demande.perimetre + donnees.vente
  assert.deepEqual(nomsDeLaMission(null, { tache: { demande: { perimetre: { mutuelle: "OCIANE" } } } }), { plateformes: [], mutuelles: ["OCIANE"] });
  assert.deepEqual(nomsDeLaMission({ plateformes: [], mutuelles: ["APGIS"] }, { vente: { mutuelle: "APGIS", plateforme: "Je ne sais pas" } }),
    { plateformes: [], mutuelles: ["APGIS"] });
  assert.deepEqual(nomsDeLaMission(null, null), { plateformes: [], mutuelles: [] });
});

test("accès du magasin : par nom ou par adresse, comme pour une plateforme", () => {
  assert.deepEqual(nomsAccessibles(ACCES, { plateformes: [], mutuelles: ["APGIS", "OCIANE", "SP Santé", "Génération"] }), ["APGIS", "OCIANE", "SP Santé"]);
  // L'accès de la mutuelle rejoint la mission ; une mutuelle sans accès ni réponse « en direct » n'est pas réclamée à la création
  assert.deepEqual(accesDesSitesDuDossier(ACCES, { plateformes: [], mutuelles: ["OCIANE"] }), { ids: ["ociane"], manquants: [] });
  assert.deepEqual(accesDesSitesDuDossier(ACCES, { plateformes: [], mutuelles: ["Génération"] }), { ids: [], manquants: [] });
});

// L'action « Demander la prise en charge » a des versions par site (Almerys, Viamedis) ; aucune pour APGIS ou OCIANE
const VERSIONS: VersionAction[] = [
  { competence_id: "a15", methode_id: "v-almerys", magasin_id: null, plateforme: "Almerys", fiche: "p:1" },
  { competence_id: "a15", methode_id: "v-viamedis", magasin_id: null, plateforme: "Viamedis", fiche: "p:2" },
  { competence_id: "a15", methode_id: "v-apgis", magasin_id: null, plateforme: "APGIS", fiche: "m:3" },
];
const avecEtapes = (id: string) => id === "v-almerys" || id === "v-apgis";
const choix = (plateformes: string[], mutuelles: string[], reponses = {}) => choisirVersion(VERSIONS, "a15", "m1",
  { plateformes, mutuelles, acces: ["MyEasy", "APGIS"], logiciels: ["MyEasy"], siteAction: null, reponses }, avecEtapes);

test("mutuelle avec accès : site « à apprendre » comme une plateforme (aucune réponse « en direct » nécessaire)", () => {
  const action = (c: ReturnType<typeof choix>) => [{ id: "a15", titre: "Demander la prise en charge", choix: c }];
  // OCIANE : aucune version ; le magasin a l'accès → site à apprendre (Miya suit la fiche)
  const ociane = sitesNonAppris({ actions: action(choix([], ["OCIANE"])), versions: VERSIONS, magasin: "m1", logiciels: ["MyEasy"],
    plateformes: [], mutuelles: ["OCIANE"], accessibles: ["OCIANE"] });
  assert.deepEqual(ociane.map((s) => [s.plateforme, s.action_id]), [["OCIANE", "a15"]]);
  // Sans accès et sans réponse « en direct » : rien (comme avant)
  assert.deepEqual(sitesNonAppris({ actions: action(choix([], ["OCIANE"])), versions: VERSIONS, magasin: "m1", plateformes: [], mutuelles: ["OCIANE"] }), []);
  // La réponse « Par son site, en direct » reste un autre moyen
  assert.equal(sitesNonAppris({ actions: action(choix([], ["OCIANE"])), versions: VERSIONS, magasin: "m1", plateformes: [], mutuelles: ["OCIANE"],
    reponses: { "plateforme-ociane.passage": "Par son site, en direct" } }).length, 1);
  // Le magasin a répondu qu'elle passe par une plateforme : jamais « en direct », même avec l'accès
  assert.deepEqual(sitesNonAppris({ actions: action(choix([], ["OCIANE"])), versions: VERSIONS, magasin: "m1", plateformes: [], mutuelles: ["OCIANE"],
    accessibles: ["OCIANE"], reponses: { "plateforme-ociane.passage": "Selon la carte du client" } }), []);
  // APGIS a sa version avec étapes : elle est choisie (« nommee »), rien à apprendre
  const apgis = choix([], ["APGIS"]);
  assert.equal(apgis.version?.methode_id, "v-apgis");
  assert.deepEqual(sitesNonAppris({ actions: action(apgis), versions: VERSIONS, magasin: "m1", plateformes: [], mutuelles: ["APGIS"], accessibles: ["APGIS"] }), []);
  // Une plateforme nommée garde la priorité : la mutuelle accessible n'est pas un site à apprendre
  const viamedis = sitesNonAppris({ actions: action(choix(["Viamedis"], ["OCIANE"])), versions: VERSIONS, magasin: "m1", logiciels: ["MyEasy"],
    plateformes: ["Viamedis"], mutuelles: ["OCIANE"], accessibles: ["OCIANE"] });
  assert.deepEqual(viamedis.map((s) => s.plateforme), ["Viamedis"]);
});

test("« ALMERYS » tapé comme mutuelle : la version Almerys de l'action est choisie, comme pour une plateforme", () => {
  const noms = nomsPourLesSites({ plateformes: [], mutuelles: ["ALMERYS"] }, { catalogue: CATALOGUE });
  const c = choix(noms.plateformes, noms.mutuelles);
  assert.equal(c.version?.methode_id, "v-almerys");
  assert.equal(c.raison, "nommee");
});

test("consigne du site du dossier : l'accès à ouvrir, aucune question ; sans accès, « Ajoutez l'accès … » et la mission s'arrête", () => {
  const avec = consigneSitesDuDossier(ACCES, { plateformes: [], mutuelles: ["OCIANE"] });
  assert.match(avec, /^CONSIGNE PRIORITAIRE — site du dossier/);
  assert.match(avec, /- OCIANE \(mutuelle du dossier, en direct par son site\) : accès « espace-professionnels-sante\.ociane\.matmut\.fr » du magasin/);
  assert.match(avec, /ouvre-le toi-même avec ouvrir_site et connecte-toi, sans demander à l'opticien sur quel site aller/);
  assert.doesNotMatch(avec, /identifiant|mot de passe|https?:/);
  const sans = consigneSitesDuDossier(ACCES, { plateformes: [], mutuelles: ["Génération"] });
  assert.match(sans, /- Génération \(mutuelle du dossier\) : aucun accès à ce nom dans « Sites & accès » du magasin\./);
  assert.ok(sans.includes(`termine la mission (terminer_mission, succes = false) avec ce compte rendu : « ${messageAccesDossierManquant("Génération")} »`));
  assert.match(sans, /ne demande pas à l'opticien sur quel site aller/);
  // Plateforme nommée : seule elle est citée
  const plateforme = consigneSitesDuDossier(ACCES, { plateformes: ["Almerys"], mutuelles: ["APGIS"] });
  assert.match(plateforme, /- Almerys \(plateforme du dossier\) : accès « Almerys »/);
  assert.doesNotMatch(plateforme, /APGIS/);
  // Mutuelle qui passe par une plateforme (selon la carte), « Je ne l'utilise pas », rien de nommé : pas de bloc
  assert.equal(consigneSitesDuDossier(ACCES, { plateformes: [], mutuelles: ["OCIANE"] }, { "plateforme-ociane.passage": "Selon la carte du client" }), "");
  assert.equal(consigneSitesDuDossier(ACCES.map((a) => (a.id === "apgis" ? { ...a, indisponible: true } : a)), { plateformes: [], mutuelles: ["APGIS"] }), "");
  assert.equal(consigneSitesDuDossier(ACCES, { plateformes: [], mutuelles: [] }), "");
});

test("bloc du site du dossier : en tête, après la reprise, remplacé sans doublon, retiré quand il est vide", () => {
  const bloc = consigneSitesDuDossier(ACCES, { plateformes: [], mutuelles: ["APGIS"] });
  const une = instructionsAvecSitesDuDossier("Exécute la tâche.", bloc);
  assert.ok(une.startsWith(bloc));
  assert.equal(instructionsAvecSitesDuDossier(une, bloc), une, "rejouable");
  assert.equal(instructionsAvecSitesDuDossier(une, ""), "Exécute la tâche.");
  const reprise = `${ENTETE_REPRISE} rappel\n\nExécute la tâche.`;
  assert.equal(instructionsAvecSitesDuDossier(reprise, bloc), `${ENTETE_REPRISE} rappel\n\n${bloc}\n\nExécute la tâche.`);
});

test("catalogue de la créatrice : seulement les lignes sans magasin ; lecture impossible : null", async () => {
  const { chargerCatalogueSites } = await import("../lib/catalogue-sites");
  const filtres: string[] = [];
  const base = (erreur: boolean) => ({
    from: (table: string) => ({
      select: () => ({
        is: (c: string, v: unknown) => {
          filtres.push(`${table}.${c}=${String(v)}`);
          const data = table === "plateformes_tp" ? [{ nom: "Almerys" }, { nom: " Viamedis " }, { nom: "" }] : [{ nom: "APGIS" }];
          return Promise.resolve(erreur && table === "plateformes_tp" ? { data: null, error: { message: "x" } } : { data, error: null });
        },
      }),
    }),
  }) as never;
  assert.deepEqual(await chargerCatalogueSites(base(false)), { plateformes: ["Almerys", "Viamedis"], mutuelles: ["APGIS"] });
  assert.deepEqual(filtres, ["plateformes_tp.owner_id=null", "mutuelles.owner_id=null"]);
  assert.equal(await chargerCatalogueSites(base(true)), null);
});

const source = (f: string) => readFileSync(f, "utf8");
const corps = (texte: string, debut: string, fin: string) => {
  const i = texte.indexOf(debut);
  assert.ok(i >= 0, debut);
  return texte.slice(i, texte.indexOf(fin, i + debut.length));
};

test("demande de tâche : plateforme et mutuelle du formulaire comptent, avec ou sans dossier, et le bloc du site va dans les instructions", () => {
  const f = corps(source("lib/tache-serveur.ts"), "export async function creerMissionTache", "\nexport async function ");
  assert.match(f, /nomsDesSitesDeMission\(db, nomsAvecFormulaire\(duDossier\?\.noms, demande\.perimetre\), reponsesFiches\)/);
  // Les accès sont lus dès qu'un nom existe (pas seulement avec un dossier)
  assert.match(f, /const lus = plateformes\.length \|\| mutuelles\.length\s*\?\s*await sitesDuDossierPourMission/);
  assert.match(f, /accessibles: lus\?\.trouves/);
  assert.match(f, /const sitesDossier = lus && emporteSitesDuDossier/);
  assert.match(f, /instructionsAvecSitesDuDossier\(ligneEcrite\.instructions, sitesDossier\.consigne\)/);
});

test("Nouvelle vente et parcours : catalogue, accès de la mutuelle et bloc du site ; à la reprise, les accès de la demande de tâche", () => {
  const s = source("lib/savoirs.ts");
  const mission = corps(s, "export async function missionDepuisSavoir", "\nexport function missionQuiFacture");
  assert.match(mission, /nomsDesSitesDeMission\(db, duDossier\?\.noms \?\? nomsDuDossier/);
  assert.match(mission, /accessibles: lus\?\.trouves/);
  assert.match(mission, /instructionsAvecSitesDuDossier\(instructionsSavoir\(/);
  const reprise = corps(s, "export async function accesDeLaTacheDuMoment", "\nexport async function ");
  assert.match(reprise, /nomsDeLaMission\(/);
  assert.match(reprise, /\{ tache: d\.tache \}/);
  assert.match(reprise, /lus\.ids\.filter/);
});
