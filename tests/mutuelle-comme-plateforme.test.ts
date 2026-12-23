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

// ——— Relecture du 23/12 ———

test("Nouvelle vente « Je ne sais pas » avec l'accès de la mutuelle : aucune phrase ne contredit le bloc du site du dossier", async () => {
  const { lireFiche, lignesFiche, PLATEFORME_INCONNUE, PLATEFORME_AUTRE } = await import("../lib/vente");
  const { nomsDuDossier } = await import("../lib/contexte-dossier");
  const formulaire = (champs: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ type: "Lunettes", ...champs })) f.set(k, v);
    const lue = lireFiche(f);
    assert.ok(lue.fiche, lue.erreur);
    return lue.fiche;
  };
  const CONTRAIRE = /ne choisis pas un portail|seulement parce qu'un accès existe|n'en choisis aucun|faire confirmer|à confirmer par l'opticien/;
  // Mutuelle tapée « OCIANE », plateforme laissée sur « Je ne sais pas / À identifier » (cas du 22-23/12)
  const inconnue = formulaire({ mutuelle: "OCIANE", plateforme: PLATEFORME_INCONNUE });
  const noms = nomsDuDossier({ vente: { mutuelle: "OCIANE", plateforme: PLATEFORME_INCONNUE, fiche: inconnue } });
  assert.deepEqual(noms, { plateformes: [], mutuelles: ["OCIANE"] });
  const instructions = instructionsAvecSitesDuDossier(`Informations :\n${lignesFiche(inconnue).join("\n")}`, consigneSitesDuDossier(ACCES, noms));
  assert.match(instructions, /^CONSIGNE PRIORITAIRE — site du dossier/);
  assert.match(instructions, /accès « espace-professionnels-sante\.ociane\.matmut\.fr »/);
  assert.match(instructions, /plateforme : à identifier sur la carte du client \(la plateforme de tiers payant écrite sur la carte ; sinon le site du dossier indiqué en tête/);
  assert.match(instructions, /Ne demande pas à l'opticien sur quel site aller/);
  assert.doesNotMatch(instructions, CONTRAIRE);
  // « Autre » + nom lu sur la carte : c'est la plateforme du dossier (comptée comme telle), jamais à faire confirmer
  const autre = formulaire({ mutuelle: "APGIS", plateforme: PLATEFORME_AUTRE, plateforme_autre: "SP Santé" });
  const nomsAutre = nomsDuDossier({ vente: { mutuelle: "APGIS", plateforme: PLATEFORME_AUTRE, fiche: autre } });
  assert.deepEqual(nomsAutre, { plateformes: ["SP Santé"], mutuelles: ["APGIS"] });
  const avecAutre = instructionsAvecSitesDuDossier(lignesFiche(autre).join("\n"), consigneSitesDuDossier(ACCES, nomsAutre));
  assert.match(avecAutre, /- SP Santé \(plateforme du dossier\) : accès « www\.spsante\.fr »/);
  assert.match(avecAutre, /SP Santé \(nom lu sur la carte par l'opticien\) : c'est la plateforme de ce dossier ; suis la consigne « site du dossier »/);
  assert.doesNotMatch(avecAutre, CONTRAIRE);
});

test("« Autre » compte comme plateforme : vente, formulaire de demande de tâche ; « Je ne sais pas » ne compte pas", async () => {
  const { plateformeDuFormulaire } = await import("../lib/sites-dossier");
  assert.equal(plateformeDuFormulaire({ plateforme: "Autre", plateforme_autre: " SP Santé " }), "SP Santé");
  assert.equal(plateformeDuFormulaire({ plateforme: "Autre", fiche: { organisme: { plateformeAutre: "Viamedis" } } }), "Viamedis");
  assert.equal(plateformeDuFormulaire({ plateforme: "Autre", plateforme_autre: "" }), "");
  assert.equal(plateformeDuFormulaire({ plateforme: "Je ne sais pas", plateforme_autre: "Viamedis" }), "", "seul « Autre » lit le nom tapé");
  assert.equal(plateformeDuFormulaire({ plateforme: "Almerys" }), "Almerys");
  const demande: { plateforme?: unknown; mutuelle?: unknown } = { plateforme: "Autre", mutuelle: "APGIS" };
  Object.assign(demande, { plateforme_autre: "SP Santé" });
  assert.deepEqual(nomsAvecFormulaire(null, demande), { plateformes: ["SP Santé"], mutuelles: ["APGIS"] });
});

test("anciennes phrases de la vente (missions d'avant le 23/12) : remplacées à la reprise, le reste ne bouge pas", async () => {
  const { consignesPlateformeAJour, PLATEFORME_A_IDENTIFIER, plateformeAutreLue } = await import("../lib/vente");
  const avant = "Mutuelle : OCIANE, plateforme : à identifier sur la carte (ne choisis pas un portail seulement parce qu'un accès existe)\n" +
    "Mutuelle : APGIS, plateforme : Autre (nom lu sur la carte : MCA) — portail à faire confirmer par l'opticien, n'en choisis aucun toi-même\n" +
    "Mutuelle : MGEN, plateforme : Autre — portail à faire confirmer par l'opticien, n'en choisis aucun toi-même\nExécute la tâche.";
  const apres = consignesPlateformeAJour(avant);
  assert.ok(apres.includes(`Mutuelle : OCIANE, plateforme : ${PLATEFORME_A_IDENTIFIER}\n`));
  assert.ok(apres.includes(`Mutuelle : APGIS, plateforme : ${plateformeAutreLue("MCA")}\n`));
  assert.ok(apres.includes(`Mutuelle : MGEN, plateforme : ${plateformeAutreLue("")}\n`));
  assert.ok(apres.endsWith("\nExécute la tâche."));
  assert.doesNotMatch(apres, /ne choisis pas un portail|n'en choisis aucun|faire confirmer/);
  assert.equal(consignesPlateformeAJour(apres), apres, "rejouable");
});

test("bloc du site : la demande faite depuis le logiciel ou par e-mail et le suivi Noémie ne se font jamais sur le portail", async () => {
  const { demandeHorsDuSite, operationsSurLeSite } = await import("../lib/sites-dossier");
  const logiciel = { "plateforme-almerys.canal": "Depuis mon logiciel (PEC électronique)" };
  const bloc = consigneSitesDuDossier(ACCES, { plateformes: ["Almerys"], mutuelles: [] }, logiciel);
  assert.match(bloc, /Le magasin fait la demande de prise en charge depuis son logiciel : pas sur ce site/);
  assert.match(bloc, /chez la plateforme Almerys \(facture, paiements, suivi\), elle se fait sur « Almerys »/);
  assert.doesNotMatch(bloc, /prise en charge, facture/);
  // Mutuelle réglée « Par email » : jamais « en direct par son site », la demande ne va pas sur le portail
  const email = { "plateforme-apgis.canal": "Par email" };
  const apgis = consigneSitesDuDossier(ACCES, { plateformes: [], mutuelles: ["APGIS"] }, email);
  assert.doesNotMatch(apgis, /en direct par son site/);
  assert.match(apgis, /demande de prise en charge par e-mail : pas sur ce site/);
  assert.equal(demandeHorsDuSite(email, "APGIS"), true);
  assert.deepEqual(nomsAccessibles(ACCES, { plateformes: [], mutuelles: ["APGIS", "OCIANE"] }, email), ["OCIANE"]);
  // Retours Noémie : le suivi des paiements n'est pas sur le portail
  const noemie = operationsSurLeSite({ "plateforme-almerys.suivi_paiement": "Retours Noémie dans le logiciel" }, "Almerys");
  assert.deepEqual(noemie.surLeSite, ["prise en charge", "facture"]);
  assert.match(noemie.ailleurs.join(), /retours Noémie/);
  // Tout se fait ailleurs : aucune étape « sur ce site », aucune ouverture demandée
  const rien = consigneSitesDuDossier(ACCES, { plateformes: ["Almerys"], mutuelles: [] }, { ...logiciel,
    "plateforme-almerys.reglement": "Automatiquement après télétransmission", "plateforme-almerys.suivi_paiement": "Retours Noémie dans le logiciel" });
  assert.doesNotMatch(rien, /ouvre-le toi-même|elle se fait sur/);
  // « Je ne l'utilise pas » : pas de bloc
  assert.equal(consigneSitesDuDossier(ACCES, { plateformes: ["Almerys"], mutuelles: [] }, { "plateforme-almerys.canal": "Je ne l'utilise pas" }), "");
  // Sans réponse : comme avant, tout se fait sur le site
  assert.match(consigneSitesDuDossier(ACCES, { plateformes: ["Almerys"], mutuelles: [] }), /\(prise en charge, facture, paiements, suivi\), elle se fait sur « Almerys »/);
});

test("à chaque reprise, le bloc du site du dossier est réécrit avec les noms et les accès du moment", () => {
  const s = source("lib/savoirs.ts");
  const reprise = corps(s, "export async function instructionsSitesALaReprise", "\n}\n");
  assert.match(reprise, /consignesPlateformeAJour\(instructions\)/);
  assert.match(reprise, /consigne === null \? aJour : instructionsAvecSitesDuDossier\(aJour, consigne\)/);
  // Le chemin commun des relances d'étape et des missions prévues (repriseAvecFacturationPortail) l'écrit aussi
  assert.match(corps(s, "export async function repriseAvecFacturationPortail", "\n}\n"), /await instructionsSitesALaReprise\(db, ownerId, m, instructions\)/);
  // Relancer, vérifier et reprendre, réponse dans la conversation, commentaire, document reçu
  const actions = source("app/espace/actions.ts");
  assert.match(actions, /const instructionsSites = await instructionsSitesALaReprise\(supabase, m\.owner_id as string, m, instructionsLues\)/);
  assert.match(actions, /const instructions = await instructionsSitesALaReprise\(supabase, m\.owner_id as string, m, instructionsDeReprise\(/);
  assert.match(source("app/espace/vente/conversation-actions.ts"), /await instructionsSitesALaReprise\(supabase, user\.id,/);
  assert.match(source("lib/agents/commentaire.ts"), /await instructionsSitesALaReprise\(db, ownerId,/);
  assert.match(source("lib/attente.ts"), /await instructionsSitesALaReprise\(db, d\.owner_id as string,/);
  // Demande libre (sans parcours) : les accès de sa plateforme et de sa mutuelle la rejoignent aussi à la reprise
  const sites = corps(s, "async function sitesDeLaTacheDuMoment", "\n}\n");
  assert.match(sites, /const libre = !savoirId && !!d\.tache && typeof d\.tache === "object";/);
  assert.match(sites, /if \(!savoirId\) \{[\s\S]{0,300}emporteSitesDuDossier\(\{ savoirId: null, operations: operationsDuSavoir\(\{\}\) \}\)[\s\S]{0,200}lus\.ids\.filter/);
  // Le bloc d'une mission reprise : ancien bloc remplacé, une seule fois, après la consigne de reprise
  const ancien = instructionsAvecSitesDuDossier(`${ENTETE_REPRISE} rappel\n\nExécute la tâche.`,
    consigneSitesDuDossier(ACCES, { plateformes: [], mutuelles: ["Génération"] }));
  assert.match(ancien, /aucun accès à ce nom/);
  const nouveau = instructionsAvecSitesDuDossier(ancien, consigneSitesDuDossier([...ACCES,
    { id: "gen", nom: "Génération", type: "portail_mutuelle", url: "https://pro.generation.fr/" }], { plateformes: [], mutuelles: ["Génération"] }));
  assert.doesNotMatch(nouveau, /aucun accès à ce nom/);
  assert.match(nouveau, /accès « Génération » du magasin/);
  assert.equal(nouveau.split("CONSIGNE PRIORITAIRE — site du dossier").length, 2);
  assert.ok(nouveau.startsWith(`${ENTETE_REPRISE} rappel\n\nCONSIGNE PRIORITAIRE — site du dossier`));
});

test("demande de tâche avec « Qui facture sur le portail » : le bloc du site du dossier reste (relecture du 23/12)", async () => {
  const f = corps(source("lib/tache-serveur.ts"), "export async function creerMissionTache", "\nexport async function ");
  assert.match(f, /ligneEcrite = \{ \.\.\.ligneEcrite, instructions: instructionsAvecFacturationPortail\(ligneEcrite\.instructions, regle\),/);
  assert.match(f, /donnees: donneesAvecReglePortail\(ligneEcrite\.donnees, regle\) \?\? ligneEcrite\.donnees/);
  assert.doesNotMatch(f, /instructionsAvecFacturationPortail\(ligne\.instructions/);
  // Les deux règles ensemble : le bloc du site et la consigne du portail sont tous les deux dans les instructions
  const { instructionsAvecFacturationPortail } = await import("../lib/facturation-portail");
  const site = instructionsAvecSitesDuDossier("Exécute la tâche.", consigneSitesDuDossier(ACCES, { plateformes: ["Mercer Pro Santé"], mutuelles: [] }));
  const deux = instructionsAvecFacturationPortail(site, { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé"] });
  assert.match(deux, /CONSIGNE PRIORITAIRE — site du dossier/);
  assert.match(deux, /Mercer Pro Santé/);
  assert.ok(deux.length > site.length, "la consigne du portail s'ajoute");
  assert.ok(deux.endsWith("Exécute la tâche."));
});
