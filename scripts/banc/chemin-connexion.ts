/**
 * Banc du robot, cas 6 — CHEMIN DE CONNEXION « Passer par une recherche Google » (La norme, 23/12). Aucun appel à l'IA,
 * aucun site réel : la recherche Google et l'annonce sont des pages fictives servies par le navigateur lui-même
 * (toute autre adresse extérieure est bloquée), le site officiel est le portail fictif (scripts/banc/site-fictif.ts).
 *
 * Vérifie, dans un vrai navigateur, ce que le code du robot décide (lib/robot-chemin-connexion.ts, lib/robot-onglets.ts) :
 * l'onglet s'ouvre sur la recherche, jamais sur l'adresse enregistrée (ni dans l'onglet déjà ouvert sur le site) ; sur
 * l'annonce (autre domaine), la saisie du compte est refusée ; sur le résultat officiel, elle passe. Réglage vide : comme avant.
 */
import { chromium, type Page } from "playwright";
import { servir } from "./site-fictif";
import { ouvertureDuSite } from "../../lib/robot-onglets";
import {
  CHOIX_CHEMIN_CONNEXION, fichesAvecChemin, ongletPermis, planOuverture, REFUS_SAISIE_HORS_SITE, refusEnregistrerAdresse, refusSaisie,
  type PlanChemin,
} from "../../lib/robot-chemin-connexion";

const ANNONCE = "https://annonce-portail.example";

/** Page de résultats fictive : une annonce d'abord (autre domaine), puis le résultat officiel. */
const resultats = (officiel: string) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Portail Essai - Recherche</title></head>
<body><main><p>Annonce</p><a id="annonce" href="${ANNONCE}/connexion">Portail Essai — Connexion rapide</a>
<h3><a id="officiel" href="${officiel}">Portail Essai — Connexion professionnelle (site officiel)</a></h3></main></body></html>`;
const PAGE_ANNONCE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Connexion</title></head>
<body><form><label>Identifiant <input name="identifiant"></label><label>Mot de passe <input name="mot_de_passe" type="password"></label></form></body></html>`;

export async function cheminDeConnexion(): Promise<boolean> {
  const { url, serveur } = await servir();
  const navigateur = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  let tout = true;
  const verifier = (ok: boolean, texte: string) => { if (!ok) tout = false; console.log(`  ${ok ? "ok    " : "ÉCHEC "} ${texte}`); };
  const adresseEnregistree = `${url}/`;
  const site = { id: "acces-portail", nom: "PORTAIL ESSAI", type: "portail_mutuelle", url: adresseEnregistree };
  const fiche = (reponse: string) => fichesAvecChemin({
    cartes: [{ plateforme_id: "p-essai", reponses: { canal: "Sur son site (portail)", chemin_connexion: reponse } }],
    plateformes: [{ id: "p-essai", nom: "Portail Essai" }], mutuelles: [], fiches: [],
  });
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
      exterieures.push(u.origin);
      return route.abort();
    });
    const plan = planOuverture(site, fiche(CHOIX_CHEMIN_CONNEXION.google)) as PlanChemin | null;
    verifier(!!plan && plan.adresse === "https://www.google.fr/search?q=Portail%20Essai", `plan : recherche Google du nom de la fiche (${plan?.adresse ?? "aucun"})`);
    verifier(plan?.journal === "🔎 Portail Essai : passage par une recherche Google", `journal : « ${plan?.journal ?? ""} »`);
    if (!plan) return false;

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
    const refusAnnonce = refusSaisie({ pageUrl: page.url(), plan });
    verifier(!!refusAnnonce?.startsWith(REFUS_SAISIE_HORS_SITE), `annonce (${new URL(page.url()).hostname}) : « ${refusAnnonce?.slice(0, 60) ?? "aucun refus"}… »`);
    verifier((await page.inputValue("[name=identifiant]")) === "", "rien n'est saisi sur l'annonce");
    // Retour à la recherche, résultat officiel : la saisie passe
    await page.goBack({ waitUntil: "domcontentloaded" });
    await page.click("#officiel");
    await page.waitForLoadState("domcontentloaded");
    const refusOfficiel = refusSaisie({ pageUrl: page.url(), plan });
    verifier(refusOfficiel === null && page.url().startsWith(url), `résultat officiel (${new URL(page.url()).host}) : saisie permise`);
    if (refusOfficiel === null) {
      await page.focus("[name=identifiant]");
      await page.keyboard.type("essai");
      verifier((await page.inputValue("[name=identifiant]")) === "essai", "identifiant saisi sur le site officiel");
    }
    verifier(!!refusEnregistrerAdresse(plan), "enregistrer_adresse_site : l'adresse du site n'est pas remplacée");
    // Une fois sur le site par le chemin, cet onglet est repris par ouvrir_site (pas de 2e recherche)
    const encore = ouvertureDuSite({ adresseSite: site.url, actuel: page, ouverts: ouverts().filter(libres), adresseDe: (p) => p.url() });
    verifier(encore.action === "garder", `onglet arrivé par le chemin repris tel quel : ${encore.action}`);
    verifier(exterieures.length === 0, `aucune autre adresse extérieure demandée${exterieures.length ? ` (${[...new Set(exterieures)].join(", ")})` : ""}`);

    // Réglage vide : exactement comme avant (l'onglet déjà ouvert sur le site est repris)
    const vide = planOuverture(site, fiche(""));
    const avant = ouvertureDuSite({ adresseSite: site.url, actuel, ouverts: ouverts(), adresseDe: (p) => p.url() });
    verifier(vide === null && avant.action === "garder", `réglage vide : aucun chemin, choix d'onglet d'avant (${avant.action})`);
    verifier(refusSaisie({ pageUrl: `${ANNONCE}/connexion`, plan: vide }) === null, "réglage vide : aucune vérification ajoutée à la saisie");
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
