/**
 * Banc du robot, cas 6 — CHEMIN DE CONNEXION « Passer par une recherche Google » (La norme, 23/12). Aucun appel à l'IA,
 * aucun site réel : la recherche Google et l'annonce sont des pages fictives servies par le navigateur lui-même
 * (toute autre adresse extérieure est bloquée), le site officiel est le portail fictif (scripts/banc/site-fictif.ts).
 *
 * Vérifie, dans un vrai navigateur, ce que décident les fonctions que le robot appelle (lib/robot-chemin-connexion.ts,
 * lib/robot-onglets.ts ; worker/robot.ts les appelle avec ses comptes, ses sites et ses onglets, ce que vérifient les
 * tests de tests/robot-chemin-connexion.test.ts) : l'onglet s'ouvre sur la recherche, jamais sur l'adresse enregistrée
 * (ni dans l'onglet déjà ouvert sur le site) ; sur l'annonce (autre domaine), la saisie du compte est refusée ; sur le
 * résultat officiel et sur sa page de connexion unique (domaine du catalogue), elle passe ; jamais chez un autre client
 * du même hébergeur (ces deux-là sont jugés sur leur adresse, sans y naviguer). L'identifiant du site réglé tapé dans le logiciel du magasin n'est jamais refusé. Un ancien onglet
 * du chemin (mission précédente) n'est pas repris et se referme. Réglage vide : comme avant.
 *
 * Ce banc n'exécute pas worker/robot.ts lui-même (il lui faudrait l'IA et la base).
 */
import { chromium, type Page } from "playwright";
import { servir } from "./site-fictif";
import { ouvertureDuSite } from "../../lib/robot-onglets";
import {
  CHOIX_CHEMIN_CONNEXION, fichesAvecChemin, ongletPermis, ongletsDeCheminAFermer, planOuverture, REFUS_SAISIE_HORS_SITE, refusEnregistrerAdresse,
  refusOnglet, refusSaisie, refusSaisieDuCompte, type CompteSaisie, type PlanChemin,
} from "../../lib/robot-chemin-connexion";

const ANNONCE = "https://annonce-portail.example";
// Connexion unique du portail fictif chez un hébergeur partagé réel, et une page d'un autre client du même hébergeur :
// jugées sur leur adresse seule, sans y naviguer (Chrome ouvrirait une connexion vers l'hébergeur avant même que la page
// fictive ne soit servie)
const CONNEXION_UNIQUE = "https://portailessai.b2clogin.com";
const AUTRE_CLIENT = "https://piege.b2clogin.com";
// Logiciel du magasin fictif
const LOGICIEL = "https://app.logiciel-essai.example";

/** Page de résultats fictive : une annonce d'abord (autre domaine), puis le résultat officiel. */
const resultats = (officiel: string) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Portail Essai - Recherche</title></head>
<body><main><p>Annonce</p><a id="annonce" href="${ANNONCE}/connexion">Portail Essai — Connexion rapide</a>
<h3><a id="officiel" href="${officiel}">Portail Essai — Connexion professionnelle (site officiel)</a></h3></main></body></html>`;
const PAGE_ANNONCE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Connexion</title></head>
<body><form><label>Identifiant <input name="identifiant"></label><label>Mot de passe <input name="mot_de_passe" type="password"></label></form></body></html>`;
const PAGE_LOGICIEL = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Fiche client — Logiciel Essai</title></head>
<body><form><label>N° FINESS du magasin <input name="finess"></label></form></body></html>`;

export async function cheminDeConnexion(): Promise<boolean> {
  const { url, serveur } = await servir();
  const navigateur = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  let tout = true;
  const verifier = (ok: boolean, texte: string) => { if (!ok) tout = false; console.log(`  ${ok ? "ok    " : "ÉCHEC "} ${texte}`); };
  const adresseEnregistree = `${url}/`;
  const site = { id: "acces-portail", nom: "PORTAIL ESSAI", type: "portail_mutuelle", url: adresseEnregistree };
  // Fiche du catalogue commun : son adresse et sa page de connexion unique (colonne domaines)
  const fiche = (reponse: string) => fichesAvecChemin({
    cartes: [{ plateforme_id: "p-essai", reponses: { canal: "Sur son site (portail)", chemin_connexion: reponse } }],
    plateformes: [{ id: "p-essai", nom: "Portail Essai", url: adresseEnregistree, domaines: [new URL(CONNEXION_UNIQUE).hostname] }], mutuelles: [], fiches: [],
  });
  // Les comptes du magasin, comme le robot les passe au contrôle de saisie (l'identifiant du portail = le FINESS du magasin)
  type Compte = CompteSaisie & { id: string };
  const logiciel: Compte = { id: "acces-logiciel", nom: "Logiciel Essai", type: "logiciel", url: `${LOGICIEL}/`, identifiant: "MAGASIN-ESSAI" };
  const portail: Compte = { ...site, identifiant: "000000001" };
  const comptes = [logiciel, portail];
  try {
    console.log("\nChemin de connexion : site réglé « Passer par une recherche Google » (aucun appel à l'IA, aucun site réel)");
    const contexte = await navigateur.newContext({ viewport: { width: 1280, height: 800 } });
    // Aucune adresse extérieure réelle : Google et l'annonce sont fictifs, tout le reste est bloqué
    const exterieures: string[] = [];
    await contexte.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.hostname === "127.0.0.1") return route.continue();
      if (u.hostname === "www.google.fr" && u.pathname === "/search") return route.fulfill({ contentType: "text/html; charset=utf-8", body: resultats(adresseEnregistree) });
      if (u.origin === ANNONCE) return route.fulfill({ contentType: "text/html; charset=utf-8", body: PAGE_ANNONCE });
      if (u.origin === LOGICIEL) return route.fulfill({ contentType: "text/html; charset=utf-8", body: PAGE_LOGICIEL });
      exterieures.push(u.origin);
      return route.abort();
    });
    const plan = planOuverture(site, fiche(CHOIX_CHEMIN_CONNEXION.google)) as PlanChemin | null;
    verifier(!!plan && plan.adresse === "https://www.google.fr/search?q=Portail%20Essai", `plan : recherche Google du nom de la fiche (${plan?.adresse ?? "aucun"})`);
    verifier(plan?.journal === "🔎 Portail Essai : passage par une recherche Google", `journal : « ${plan?.journal ?? ""} »`);
    if (!plan) return false;
    // Le contrôle de saisie, avec les mêmes entrées que dans le robot (worker/robot.ts, refusSaisieHorsSite)
    const controle = (outil: string, input: Record<string, unknown>, p: Page | string, compteVise: Compte | null = portail) => refusSaisieDuCompte<Compte>({
      outil, input, pageUrl: typeof p === "string" ? p : p.url(), compteVise: () => compteVise, comptes, sitesConnus: comptes,
      planDe: (c) => (c ? planOuverture(c, fiche(CHOIX_CHEMIN_CONNEXION.google)) : null),
    });

    // Un onglet est déjà ouvert sur le site (laissé par une autre mission) ; la mission est sur un autre onglet
    const ancien = await contexte.newPage();
    await ancien.goto(adresseEnregistree);
    const actuel = await contexte.newPage();
    await actuel.goto(`${url}/recherche`);
    const surLeSite: string[] = [];
    contexte.on("request", (r) => { if (r.url().startsWith(url)) surLeSite.push(r.url()); });
    const ouverts = () => contexte.pages().filter((p) => !p.isClosed());
    const ouvertsParLeChemin = new Set<Page>();
    // Le choix d'onglet de ouvrir_site, avec les onglets permis par le chemin (worker/robot.ts, ouvrirSite)
    const libres = (p: Page) => ongletPermis({ adresse: p.url(), plans: [plan], gardeParCetteMission: false, ouvertParLeChemin: ouvertsParLeChemin.has(p) });
    const choix = ouvertureDuSite({ adresseSite: site.url, actuel, ouverts: ouverts().filter(libres), adresseDe: (p) => p.url() });
    verifier(choix.action === "nouvel_onglet", `onglet déjà ouvert sur le site jamais repris : ${choix.action}`);
    const page = await contexte.newPage();
    ouvertsParLeChemin.add(page);
    await page.goto(plan.adresse, { waitUntil: "domcontentloaded" });
    verifier(page.url().startsWith("https://www.google.fr/search?q="), `nouvel onglet sur la recherche : ${page.url()}`);
    verifier(surLeSite.length === 0, `adresse enregistrée jamais ouverte par le robot (${surLeSite.length} requête sur le site avant le clic)`);
    verifier(ancien.url() === adresseEnregistree && actuel.url() === `${url}/recherche`, "les autres onglets restent tels quels");

    // L'IA clique d'abord sur l'annonce : autre domaine, la saisie du compte est refusée (rien n'est tapé)
    await page.click("#annonce");
    await page.waitForLoadState("domcontentloaded");
    const refusAnnonce = controle("saisir_identifiant", {}, page);
    verifier(!!refusAnnonce?.startsWith(REFUS_SAISIE_HORS_SITE), `annonce (${new URL(page.url()).hostname}) : « ${refusAnnonce?.slice(0, 60) ?? "aucun refus"}… »`);
    const tapeAnnonce = controle("type", { text: portail.identifiant }, page);
    verifier(!!tapeAnnonce?.startsWith(REFUS_SAISIE_HORS_SITE), "annonce : l'identifiant du portail tapé à la main est refusé aussi");
    verifier((await page.inputValue("[name=identifiant]")) === "", "rien n'est saisi sur l'annonce");
    // Retour à la recherche, résultat officiel : la saisie passe
    await page.goBack({ waitUntil: "domcontentloaded" });
    await page.click("#officiel");
    await page.waitForLoadState("domcontentloaded");
    const refusOfficiel = controle("saisir_identifiant", {}, page);
    verifier(refusOfficiel === null && page.url().startsWith(url), `résultat officiel (${new URL(page.url()).host}) : saisie permise`);
    if (refusOfficiel === null) {
      await page.focus("[name=identifiant]");
      await page.keyboard.type("essai");
      verifier((await page.inputValue("[name=identifiant]")) === "essai", "identifiant saisi sur le site officiel");
    }
    verifier(!!refusEnregistrerAdresse(plan), "enregistrer_adresse_site : l'adresse du site n'est pas remplacée");
    // Le site renvoie vers sa connexion unique (domaine du catalogue) : saisie permise ; chez un autre client du même
    // hébergeur : refusée (adresses seules, sans navigation)
    const sso = `${CONNEXION_UNIQUE}/portailessai.onmicrosoft.com/oauth2/v2.0/authorize`;
    verifier(controle("saisir_mot_de_passe", {}, sso) === null, `connexion unique du catalogue (${new URL(sso).hostname}, adresse seule) : saisie permise`);
    const piege = `${AUTRE_CLIENT}/x/oauth2/v2.0/authorize`;
    const refusPiege = controle("saisir_mot_de_passe", {}, piege);
    verifier(!!refusPiege?.startsWith(REFUS_SAISIE_HORS_SITE), `autre client du même hébergeur (${new URL(piege).hostname}, adresse seule) : saisie refusée`);
    // Le logiciel du magasin : le FINESS (identifiant du portail réglé) tapé dans la fiche client passe, comme avant
    const ficheClient = await contexte.newPage();
    await ficheClient.goto(`${LOGICIEL}/client/12`, { waitUntil: "domcontentloaded" });
    const refusLogiciel = controle("type", { text: portail.identifiant }, ficheClient, logiciel);
    verifier(refusLogiciel === null, `logiciel du magasin : l'identifiant du portail tapé n'est jamais refusé (${refusLogiciel ? "refusé" : "permis"})`);
    if (refusLogiciel === null) {
      await ficheClient.focus("[name=finess]");
      await ficheClient.keyboard.type(String(portail.identifiant));
      verifier((await ficheClient.inputValue("[name=finess]")) === portail.identifiant, "saisi dans le logiciel");
    }
    verifier(controle("saisir_identifiant", {}, ficheClient, logiciel) === null, "logiciel : saisie de son propre compte inchangée");
    await ficheClient.close();
    // Une fois sur le site par le chemin, cet onglet est repris par ouvrir_site (pas de 2e recherche)
    const encore = ouvertureDuSite({ adresseSite: site.url, actuel: page, ouverts: ouverts().filter(libres), adresseDe: (p) => p.url() });
    verifier(encore.action === "garder", `onglet arrivé par le chemin repris tel quel : ${encore.action}`);
    verifier(exterieures.length === 0, `aucune autre adresse extérieure demandée${exterieures.length ? ` (${[...new Set(exterieures)].join(", ")})` : ""}`);

    // Mission suivante (Chrome gardé ouvert) : l'onglet arrivé par le chemin est un ancien onglet. Il n'est pas repris
    // (ni par ouvrir_site, ni par l'outil onglets), et il se referme quand le chemin ouvre le nouvel onglet
    const parUnChemin = new Set<Page>([page]);
    const ancienRefus = refusOnglet({ adresse: page.url(), plans: [plan], gardeParCetteMission: false, ouvertParLeChemin: false });
    verifier(!!ancienRefus?.startsWith("Refusé : cet onglet"), `outil onglets « aller » sur l'ancien onglet du site : refusé`);
    const suivante = await contexte.newPage();
    const ouvertsSuivante = new Set<Page>([suivante]);
    await suivante.goto(plan.adresse, { waitUntil: "domcontentloaded" });
    parUnChemin.add(suivante);
    const aFermer = ongletsDeCheminAFermer({
      ouverts: ouverts(), actuel: suivante, parUnChemin: (p) => parUnChemin.has(p), deCetteExecution: (p) => ouvertsSuivante.has(p),
      garde: () => false, logiciel: () => false,
    });
    verifier(aFermer.length === 1 && aFermer[0] === page, `ancien onglet du chemin refermé, rien d'autre (${aFermer.length} onglet)`);
    for (const p of aFermer) await p.close();
    verifier(!ancien.isClosed() && !actuel.isClosed() && !suivante.isClosed(), "les onglets ouverts par l'opticien et le nouvel onglet restent ouverts");

    // Réglage vide : exactement comme avant (l'onglet déjà ouvert sur le site est repris)
    const vide = planOuverture(site, fiche(""));
    const avant = ouvertureDuSite({ adresseSite: site.url, actuel, ouverts: ouverts(), adresseDe: (p) => p.url() });
    verifier(vide === null && avant.action === "garder", `réglage vide : aucun chemin, choix d'onglet d'avant (${avant.action})`);
    verifier(refusSaisie({ pageUrl: `${ANNONCE}/connexion`, plan: vide }) === null, "réglage vide : aucune vérification ajoutée à la saisie");
    const sansReglage = refusSaisieDuCompte<Compte>({ outil: "saisir_mot_de_passe", input: {}, pageUrl: `${ANNONCE}/connexion`, compteVise: () => portail, comptes,
      sitesConnus: comptes, planDe: (c) => (c ? planOuverture(c, fiche("")) : null) });
    verifier(sansReglage === null, "réglage vide : contrôle de saisie du robot sans effet");
    await contexte.close();
  } catch (e) {
    verifier(false, `erreur : ${e instanceof Error ? e.message : e}`);
  } finally {
    await navigateur.close();
    serveur.close();
  }
  console.log(tout ? "\nChemin de connexion : tous les cas sont conformes." : "\nChemin de connexion : au moins un cas n'est PAS conforme (voir « ÉCHEC » ci-dessus).");
  return tout;
}
