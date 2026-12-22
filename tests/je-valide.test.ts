import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  confirmationAuDemarrage, confirmationDe, confirmationEnFin, confirmationUtilisee, decisionSiteAApprendre, donneesAvecReponse, estClicDEnvoi, instructionsAvecSitesAApprendre,
  lignesDeLaFiche, methodesSansSitesAApprendre, nouvelleConfirmation, reponsePossible, sitesAApprendreDe, type SiteAApprendre,
} from "../lib/robot-confirmation";
import { sitesNonAppris } from "../lib/sites-dossier";
import { BLOC_REPRISE, ENTETE_REPRISE } from "../lib/reprise-mission";
import type { ChoixDeVersion, VersionAction } from "../lib/versions-action";

// Le dossier du 22/12 : accord SP Santé (plateforme) / Sogarep (assureur), la version SP Santé de « Envoyer la facture
// à la mutuelle » existe mais n'a pas d'étapes.
const SP: SiteAApprendre = { plateforme: "SP Santé", noms: ["SP Santé"], action_id: "a28", action: "Envoyer la facture à la mutuelle", version_id: "v-sp", fiche: "p:7" };
const VERSIONS: VersionAction[] = [
  { competence_id: "a28", methode_id: "v-sp", magasin_id: null, plateforme: "SP Santé", fiche: "p:7" },
  { competence_id: "a28", methode_id: "v-alm", magasin_id: null, plateforme: "Almerys", fiche: "p:8" },
];
const ECARTEE_SP: ChoixDeVersion = { version: null, raison: null, ecartees: [{ plateforme: "SP Santé", motif: "cette version n'a pas encore d'étapes (à montrer dans le portail créateur)" }] };

test("sites pas encore appris : la version SP Santé vide, ou absente, met SP Santé à apprendre", () => {
  const actions = [{ id: "a28", titre: "Envoyer la facture à la mutuelle", choix: ECARTEE_SP }];
  assert.deepEqual(sitesNonAppris({ actions, versions: VERSIONS, magasin: "m1", logiciels: ["MyEasy"], plateformes: ["SP Santé"], mutuelles: ["Sogarep"] }), [SP]);
  // Aucune version pour cette plateforme : à apprendre aussi, sans version
  const autre = sitesNonAppris({ actions: [{ id: "a28", titre: "Envoyer la facture à la mutuelle", choix: { version: null, raison: null, ecartees: [] } }],
    versions: VERSIONS, magasin: "m1", logiciels: ["MyEasy"], plateformes: ["Tiers Plus"] });
  assert.deepEqual(autre.map((s) => [s.plateforme, s.version_id]), [["Tiers Plus", null]]);
  // Une version suivie (nommée) : rien à apprendre
  assert.deepEqual(sitesNonAppris({ actions: [{ id: "a28", titre: "x", choix: { version: VERSIONS[0], raison: "nommee", ecartees: [] } }],
    versions: VERSIONS, magasin: "m1", plateformes: ["SP Santé"] }), []);
  // Écartée parce que le magasin le fait depuis son logiciel : la mission ne va pas sur ce site
  assert.deepEqual(sitesNonAppris({ actions: [{ id: "a28", titre: "x", choix: { version: null, raison: null, ecartees: [{ plateforme: "Almerys", motif: "le magasin fait cette demande depuis son logiciel, pas sur le site" }] } }],
    versions: VERSIONS, magasin: "m1", plateformes: ["Almerys"] }), []);
  // Pas de version du tout, mais réponse « depuis mon logiciel » : rien non plus
  assert.deepEqual(sitesNonAppris({ actions: [{ id: "a28", titre: "x", choix: { version: null, raison: null, ecartees: [] } }],
    versions: VERSIONS, magasin: "m1", plateformes: ["Tiers Plus"], reponses: { "plateforme-tiers-plus.canal": "Depuis mon logiciel" } }), []);
  // Une action sans versions par site : rien
  assert.deepEqual(sitesNonAppris({ actions: [{ id: "autre", titre: "x", choix: undefined }], versions: VERSIONS, magasin: "m1", plateformes: ["SP Santé"] }), []);
  // Mutuelle sans plateforme : seulement si elle passe « Par son site, en direct »
  const mutuelle = { actions: [{ id: "a28", titre: "x", choix: { version: null, raison: null, ecartees: [] } }], versions: VERSIONS, magasin: "m1", plateformes: [], mutuelles: ["Sogarep"] };
  assert.deepEqual(sitesNonAppris(mutuelle), []);
  assert.deepEqual(sitesNonAppris({ ...mutuelle, reponses: { "plateforme-sogarep.passage": "Par son site, en direct" } }).map((s) => s.plateforme), ["Sogarep"]);
});

// lib/savoirs.ts commence par « server-only » : remplacé ici par son module vide, comme dans tests/sites-dossier.test.ts
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  return resoudre.call(this, demande === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : demande, ...reste);
};
function base(tables: Record<string, Record<string, unknown>[]>) {
  return {
    from(table: string) {
      let lignes = tables[table] ?? [];
      const q = {
        select: () => q,
        eq: (col: string, val: unknown) => { lignes = lignes.filter((l) => l[col] === val); return q; },
        in: () => q,
        maybeSingle: async () => ({ data: lignes[0] ?? null, error: null }),
        then: (ok: (r: { data: unknown[]; error: null }) => unknown) => Promise.resolve({ data: lignes, error: null }).then(ok),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}
const parcours = (etapesSp: unknown[]) => base({
  savoir_faire: [
    { id: "parcours", declencheur: "facturer", etapes: [{ texte: "", brique: "a28" }], procedure: "", regles: null, commun_valide_le: null },
    { id: "a28", titre: "Envoyer la facture à la mutuelle", declencheur: "etape", etapes: [{ texte: "Envoyer la facture" }], procedure: "", site: null, regles: null, commun_valide_le: null },
    { id: "v-sp", titre: "Envoyer la facture · SP Santé", declencheur: "etape", etapes: etapesSp, procedure: "", site: "SP Santé", regles: null, commun_valide_le: null },
  ],
  methodes_competences: [{ competence_id: "a28", methode_id: "v-sp", magasin_id: null, plateforme: "SP Santé", fiche: "p:7" }],
  champs_norme: [{ cle: "pieces", nom: "Pièces à joindre", genre: "plateforme" }, { cle: "chemin", nom: "Où facturer", genre: "plateforme" }],
});
const CHOIX = { magasin: "m1", plateformes: ["SP Santé"], mutuelles: ["Sogarep"], acces: ["MyEasy", "SP Santé"], logiciels: ["MyEasy"] };

test("procedureComplete : la version SP Santé vide donne SP Santé à apprendre ; une fois apprise, plus rien", async () => {
  const { procedureComplete } = await import("../lib/savoirs");
  const vide = await procedureComplete(parcours([]), "parcours", CHOIX);
  assert.deepEqual(vide?.nonAppris, [SP]);
  const apprise = await procedureComplete(parcours([{ texte: "Ouvrir « Facturation »" }]), "parcours", CHOIX);
  assert.deepEqual(apprise?.nonAppris, []);
  assert.deepEqual(apprise?.versions, ["Envoyer la facture à la mutuelle → SP Santé"]);
  // Sans dossier : rien
  assert.deepEqual((await procedureComplete(parcours([]), "parcours"))?.nonAppris, []);
});

test("relecture : action lancée seule (« Autres tâches ») : suivie dans la version apprise du dossier, sinon à apprendre", async () => {
  const { procedureComplete } = await import("../lib/savoirs");
  const apprise = await procedureComplete(parcours([{ texte: "ETAPE APPRISE SP" }]), "a28", CHOIX);
  assert.match(apprise?.procedure ?? "", /ETAPE APPRISE SP/);
  assert.doesNotMatch(apprise?.procedure ?? "", /Envoyer la facture/);
  assert.deepEqual(apprise?.versions, ["Envoyer la facture à la mutuelle → SP Santé"]);
  assert.deepEqual(apprise?.nonAppris, []);
  assert.ok(apprise?.sites.includes("SP Santé"));
  // Version vide : les étapes de l'action, et SP Santé à apprendre (« Je valide ? »)
  const vide = await procedureComplete(parcours([]), "a28", CHOIX);
  assert.match(vide?.procedure ?? "", /Envoyer la facture/);
  assert.deepEqual(vide?.nonAppris.map((x) => x.plateforme), ["SP Santé"]);
  // Sans dossier : l'action telle qu'elle est
  assert.match((await procedureComplete(parcours([{ texte: "ETAPE APPRISE SP" }]), "a28"))?.procedure ?? "", /Envoyer la facture/);
});

test("sitesAApprendrePourMission : seulement les sites dont le magasin a l'accès, avec les réponses utiles de leur fiche", async () => {
  const { sitesAApprendrePourMission } = await import("../lib/savoirs");
  const reponses = { "plateforme-sp-sante.pieces": "Facture, accord", "plateforme-sp-sante.chemin": "Menu Facturation, puis Saisie",
    "plateforme-sp-sante.identifiant": "OPT123", "plateforme-almerys.pieces": "Ordonnance" };
  const r = await sitesAApprendrePourMission(parcours([]), [SP], ["SP Santé"], reponses);
  assert.deepEqual(r.sites.map((s) => s.plateforme), ["SP Santé"]);
  assert.deepEqual(r.fiches["SP Santé"], ["- Pièces à joindre : Facture, accord", "- Où facturer : Menu Facturation, puis Saisie"]);
  // Sans accès au magasin : rien (le message « Ajoutez l'accès … » est déjà donné ailleurs)
  assert.deepEqual((await sitesAApprendrePourMission(parcours([]), [SP], [], reponses)).sites, []);
});

test("fiche du site : jamais un identifiant, un mot de passe, un code, ni la règle de facturation sur le portail", () => {
  const lignes = lignesDeLaFiche("SP Santé", {
    "plateforme-sp-sante.signature": "Signature électronique de l'opticien", "plateforme-sp-sante.mot_de_passe": "x",
    "plateforme-sp-sante.code_acces": "1234", "plateforme-sp-sante.facturation_portail": "L'opticien facture lui-même sur le portail",
    "plateforme-sp-sante.vide": "  ", "plateforme-autre.pieces": "Rien",
  });
  assert.deepEqual(lignes, ["- Signature : Signature électronique de l'opticien"]);
});

test("instructions : « Sur SP Santé, aucune étape apprise : suivez sa fiche » en tête, une seule fois, et après le bloc de reprise", () => {
  const fiches = { "SP Santé": ["- Pièces à joindre : Facture, accord"] };
  const t = instructionsAvecSitesAApprendre("Procédure : envoyer la facture.", [SP], fiches);
  assert.match(t.split("\n")[0], /^CONSIGNE PRIORITAIRE — site pas encore appris « SP Santé »/);
  assert.match(t, /Sur SP Santé, aucune étape apprise : suivez sa fiche \(pour « Envoyer la facture à la mutuelle »\)\./);
  assert.match(t, /Ce que dit la fiche de SP Santé :\n- Pièces à joindre : Facture, accord/);
  assert.match(t, /ne t'arrête pas parce qu'aucune étape n'est écrite/);
  assert.match(t, /demander_confirmation/);
  assert.match(t, /Si l'outil demander_confirmation n'existe pas, appelle demander_prise_en_main/);
  assert.ok(t.endsWith("Procédure : envoyer la facture."));
  // Rejouable : le bloc n'est jamais en double ; liste vide = bloc retiré
  assert.equal(instructionsAvecSitesAApprendre(t, [SP], fiches), t);
  assert.equal(instructionsAvecSitesAApprendre(t, []), "Procédure : envoyer la facture.");
  const reprise = instructionsAvecSitesAApprendre(`${BLOC_REPRISE}\n\nProcédure.`, [SP]);
  assert.ok(reprise.startsWith(ENTETE_REPRISE));
  assert.match(reprise, /\n\nCONSIGNE PRIORITAIRE — site pas encore appris/);
  // Relu par le robot depuis les instructions si donnees n'a pas la règle
  assert.deepEqual(sitesAApprendreDe({}, t).map((s) => s.plateforme), ["SP Santé"]);
  assert.deepEqual(sitesAApprendreDe({ sites_a_apprendre: [SP] }, ""), [SP]);
  assert.deepEqual(sitesAApprendreDe({}, "Procédure."), []);
});

test("méthodes : la phrase « pas encore d'étapes » d'un site suivi par sa fiche est retirée, les autres restent", () => {
  const methodes = [
    "« Envoyer la facture à la mutuelle » : la version SP Santé n'est pas suivie, car cette version n'a pas encore d'étapes (à montrer dans le portail créateur).",
    "« Envoyer la facture à la mutuelle » : la version Almerys n'est pas suivie, car le magasin a répondu qu'il ne l'utilise pas.",
  ];
  assert.deepEqual(methodesSansSitesAApprendre(methodes, [SP]), [methodes[1]]);
  assert.deepEqual(methodesSansSitesAApprendre(methodes, []), methodes);
  assert.equal(methodesSansSitesAApprendre(undefined, [SP]), undefined);
});

test("clic qui envoie, valide, signe ou facture : reconnu ; chercher, consulter, ouvrir un menu ou se connecter : permis", () => {
  for (const l of ["Envoyer la demande", "Valider", "Facturer PEC", "Signer", "Transmettre la facture", "Télétransmettre la facture",
    "Enregistrer la facture", "Soumettre", "Déposer la demande", "Confirmer"]) assert.equal(estClicDEnvoi(l), true, l);
  for (const l of ["Factures", "Rechercher", "Se connecter", "Valider la recherche", "Nouvelle demande de prise en charge", "Vérifier la demande",
    "Télécharger l'accord (PDF)", "Modifier", "Annuler", "Enregistrer", ""]) assert.equal(estClicDEnvoi(l), false, l);
  assert.equal(estClicDEnvoi("Oui", "Envoyer la demande de prise en charge ? Cette action est définitive."), true);
  assert.equal(estClicDEnvoi("Oui", "Voulez-vous quitter la page ?"), false);
});

test("relecture : « Finaliser la facture », « Demander la prise en charge », « Oui » sous « Voulez-vous transmettre… » sont des envois", () => {
  for (const l of ["Finaliser la facture", "Finaliser", "Générer la facture", "Adresser la facture", "Demander la prise en charge",
    "Faire la demande", "Lancer la facturation", "Transmission", "Valider et envoyer la facture"]) assert.equal(estClicDEnvoi(l), true, l);
  assert.equal(estClicDEnvoi("Oui", "Voulez-vous transmettre la demande ?"), true);
  assert.equal(estClicDEnvoi("Oui", "Voulez-vous soumettre ce dossier ?"), true);
  assert.equal(estClicDEnvoi("Terminer", "Transmettre la facture à l'organisme"), true);
  assert.equal(estClicDEnvoi("Accepter et poursuivre", "Envoi de la demande"), true);
  assert.equal(estClicDEnvoi("Terminer", "Votre visite guidée"), false);
  assert.equal(estClicDEnvoi("Accepter", "Ce site utilise des témoins"), false);
  for (const l of ["Nouvelle demande", "Demandes en cours", "Suivi des demandes"]) assert.equal(estClicDEnvoi(l), false, l);
});

test("relecture : un champ mot de passe ne suffit pas à rendre un clic « de connexion »", () => {
  const portail = { nom: "SP Santé", url: "https://www.spsante.fr/opticiens", type: "portail_mutuelle" };
  const base = { sites: [SP], site: portail, pageUrl: "https://www.spsante.fr/facturation", confirmation: null };
  // Page de facturation avec « Mot de passe de signature » : l'envoi attend « Valider »
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "Valider et envoyer la facture", ecran: "Facturation — Mot de passe de signature", connexion: true } }).action, "confirmer");
  assert.equal(decisionSiteAApprendre({ ...base, apresMotDePasse: true, cible: { libelle: "Valider", ecran: "Signature de la facture" } }).action, "confirmer");
  // Même sous un écran qui parle de connexion, un bouton qui nomme l'envoi n'est pas une connexion
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "Envoyer la facture", ecran: "Dernière connexion le 21/12", connexion: true } }).action, "confirmer");
  // « Déconnexion » en haut de page ne fait pas une page de connexion
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "Valider", ecran: "Déconnexion Facturation", connexion: true } }).action, "confirmer");
  // Vraie connexion : le bouton ou l'écran le dit
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "Valider", ecran: "Connexion à votre espace", connexion: true } }).action, "continuer");
  assert.equal(decisionSiteAApprendre({ ...base, apresMotDePasse: true, cible: { libelle: "Se connecter", ecran: "" } }).action, "continuer");
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "Valider", ecran: "Identifiant Mot de passe oublié ?", connexion: true } }).action, "continuer");
});

test("second contrôle : une fenêtre d'identification pour signer ou envoyer n'est pas une connexion", () => {
  const portail = { nom: "SP Santé", url: "https://www.spsante.fr/opticiens", type: "portail_mutuelle" };
  const base = { sites: [SP], site: portail, pageUrl: "https://www.spsante.fr/facturation", confirmation: null };
  // « Valider » sous « Veuillez vous identifier pour signer la facture », champ « Mot de passe de signature » visible
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "Valider", ecran: "Veuillez vous identifier pour signer la facture Mot de passe de signature", connexion: true } }).action, "confirmer");
  assert.equal(decisionSiteAApprendre({ ...base, apresMotDePasse: true, cible: { libelle: "Valider", ecran: "Veuillez vous identifier pour signer la facture" } }).action, "confirmer");
  for (const [libelle, ecran] of [["Valider", "Authentification forte requise pour signer"], ["OK", "Identification : confirmez la transmission"], ["Confirmer", "Authentification avant envoi de la demande"], ["Valider", "Identifiez-vous pour valider le paiement"]]) {
    assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle, ecran, connexion: true } }).action, "confirmer", `${libelle} / ${ecran}`);
  }
  // Le bouton lui-même nomme la connexion ET l'envoi
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "S'identifier et signer", ecran: "", connexion: true } }).action, "confirmer");
  // Une vraie connexion reste permise
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "Valider", ecran: "Authentification Espace opticien", connexion: true } }).action, "continuer");
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "Se connecter", ecran: "Portail de facturation", connexion: true } }).action, "continuer");
});

test("relecture : « engage » (garde-fou du magasin sûr d'un envoi) et tâche « à former » (tous les sites)", () => {
  const portail = { nom: "SP Santé", url: "https://www.spsante.fr/opticiens", type: "portail_mutuelle" };
  const logiciel = { nom: "MyEasy", url: "https://login.myeasyoptic.com", type: "logiciel" };
  // Un libellé que estClicDEnvoi ne connaît pas, mais que le garde-fou du magasin reconnaît sûrement comme un envoi
  assert.equal(decisionSiteAApprendre({ sites: [SP], site: portail, pageUrl: "https://www.spsante.fr/x", cible: { libelle: "Émettre le bordereau" }, confirmation: null, engage: true }).action, "confirmer");
  assert.equal(decisionSiteAApprendre({ sites: [SP], site: portail, pageUrl: "https://www.spsante.fr/x", cible: { libelle: "Émettre le bordereau" }, confirmation: null }).action, "continuer");
  // Tâche à former : même dans le logiciel du magasin, et sans site à apprendre
  const envoi = { libelle: "Envoyer la facture", ecran: "" };
  const r = decisionSiteAApprendre({ sites: [], site: logiciel, pageUrl: "https://login.myeasyoptic.com/f", cible: envoi, confirmation: null, aFormer: true });
  assert.deepEqual(r, { action: "confirmer", site: { plateforme: "MyEasy", noms: ["MyEasy"] } });
  assert.equal(decisionSiteAApprendre({ sites: [], site: logiciel, pageUrl: "https://login.myeasyoptic.com/f", cible: envoi, confirmation: null }).action, "continuer");
  assert.equal(decisionSiteAApprendre({ sites: [], site: logiciel, pageUrl: "https://login.myeasyoptic.com/f", cible: { libelle: "Rechercher" }, confirmation: null, aFormer: true }).action, "continuer");
  const validee = { ...nouvelleConfirmation("Facture 180 €", "MyEasy", "2026-12-22T10:00:00.000Z"), etat: "validee" as const };
  assert.deepEqual(decisionSiteAApprendre({ sites: [], site: logiciel, pageUrl: "https://login.myeasyoptic.com/f", cible: envoi, confirmation: validee, aFormer: true }), { action: "continuer", confirme: true });
});

test("relecture : une mission arrêtée, finie ou en échec ne demande plus « Je valide ? »", () => {
  for (const st of ["en_attente", "en_cours", "prise_en_main", "besoin_humain"]) assert.equal(reponsePossible(st), true, st);
  for (const st of ["annulee", "terminee", "echec", "a_valider", "pause_budget", null]) assert.equal(reponsePossible(st), false, String(st));
});

test("relecture : un « Valider » ne vaut que pour une exécution du robot", () => {
  const validee = { ...nouvelleConfirmation("Facture 180 €", "SP Santé", "2026-12-22T10:00:00.000Z"), etat: "validee" as const };
  // Première exécution après la réponse : prise par elle
  const prise = confirmationAuDemarrage(validee, "2026-12-22T10:05:00.000Z");
  assert.equal(prise.change, true);
  assert.equal(prise.confirmation?.etat, "validee");
  assert.equal(prise.confirmation?.prise_le, "2026-12-22T10:05:00.000Z");
  // Elle a planté sans faire le clic : à la suivante, la validation ne vaut plus
  const perimee = confirmationAuDemarrage(confirmationDe({ confirmation: prise.confirmation }), "2026-12-24T09:00:00.000Z");
  assert.equal(perimee.confirmation?.etat, "utilisee");
  // Fin d'une exécution sans le clic (échec, arrêt) : utilisée elle aussi
  assert.equal(confirmationEnFin(validee, "2026-12-22T10:06:00.000Z")?.etat, "utilisee");
  // Rien à faire pour une demande en attente ou déjà utilisée
  const attente = nouvelleConfirmation("Facture", "SP Santé", "2026-12-22T10:00:00.000Z");
  assert.deepEqual(confirmationAuDemarrage(attente, "x"), { confirmation: attente, change: false });
  assert.equal(confirmationEnFin(attente, "x"), attente);
  assert.deepEqual(confirmationAuDemarrage(null, "x"), { confirmation: null, change: false });
});

test("garde-fou « Je valide ? » : sur SP Santé, l'envoi attend « Valider » ; le logiciel et la connexion ne sont pas concernés", () => {
  const portail = { nom: "SP Santé", url: "https://www.spsante.fr/opticiens", type: "portail_mutuelle" };
  const envoi = { libelle: "Valider la facture", ecran: "", connexion: false };
  const base = { sites: [SP], site: portail, pageUrl: "https://www.spsante.fr/facturation", cible: envoi };
  assert.deepEqual(decisionSiteAApprendre({ ...base, confirmation: null }), { action: "confirmer", site: SP });
  const attente = nouvelleConfirmation("Facture n° 5438, 180 €", "SP Santé", "2026-12-22T10:00:00.000Z");
  assert.equal(decisionSiteAApprendre({ ...base, confirmation: attente }).action, "confirmer");
  const r = donneesAvecReponse({ confirmation: attente }, true, "", "2026-12-22T10:01:00.000Z");
  assert.ok(!("erreur" in r));
  const validee = confirmationDe((r as { donnees: unknown }).donnees)!;
  assert.deepEqual(decisionSiteAApprendre({ ...base, confirmation: validee }), { action: "continuer", confirme: true });
  // Une fois utilisée, la validation ne vaut plus pour un second envoi
  assert.equal(decisionSiteAApprendre({ ...base, confirmation: confirmationUtilisee(validee, "2026-12-22T10:02:00.000Z") }).action, "confirmer");
  // Logiciel du magasin, connexion, consultation, mission sans site à apprendre : rien ne change
  assert.equal(decisionSiteAApprendre({ ...base, site: { nom: "MyEasy", url: "https://login.myeasyoptic.com", type: "logiciel" }, pageUrl: "https://login.myeasyoptic.com/facture", confirmation: null }).action, "continuer");
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "Valider", ecran: "Connexion", connexion: true }, confirmation: null }).action, "continuer");
  assert.equal(decisionSiteAApprendre({ ...base, apresMotDePasse: true, cible: { libelle: "Valider", ecran: "Se connecter à votre espace" }, confirmation: null }).action, "continuer");
  assert.equal(decisionSiteAApprendre({ ...base, cible: { libelle: "Rechercher" }, confirmation: null }).action, "continuer");
  assert.equal(decisionSiteAApprendre({ ...base, sites: [], confirmation: null }).action, "continuer");
});

test("« Valider » / « Ne pas valider » : seule une demande en attente reçoit une réponse, le reste des données est gardé", () => {
  const attente = nouvelleConfirmation("  Facture n° 5438\n180 €  ", "SP Santé", "2026-12-22T10:00:00.000Z");
  // Un point final : « … 180 €. Rien n'est parti. » (pas de phrases collées)
  assert.equal(attente.envoi, "Facture n° 5438 180 €.");
  assert.equal(nouvelleConfirmation("Facture envoyée ?", "SP Santé", "x").envoi, "Facture envoyée ?");
  const donnees = { savoir_faire_id: "parcours", confirmation: attente };
  const non = donneesAvecReponse(donnees, false, "  La date est fausse ", "2026-12-22T10:01:00.000Z");
  assert.ok(!("erreur" in non));
  if ("erreur" in non) return;
  assert.equal(non.donnees.savoir_faire_id, "parcours");
  assert.equal(non.confirmation.etat, "refusee");
  assert.equal(non.confirmation.commentaire, "La date est fausse");
  assert.deepEqual(donneesAvecReponse(non.donnees, true, "", "2026-12-22T10:02:00.000Z"), { erreur: "Vous avez déjà répondu à cette demande." });
  assert.deepEqual(donneesAvecReponse({}, true, "", "2026-12-22T10:02:00.000Z"), { erreur: "Miya ne vous demande rien à valider sur cette mission." });
  assert.equal(confirmationDe({ confirmation: { etat: "inconnu", demandee_le: "x" } }), null);
});
