/**
 * Banc du robot (phase 3) — mode SIMULÉ, GRATUIT : aucun appel à l'IA.
 *
 *   npx tsx scripts/banc/robot.ts
 *
 * 1. MESURE RÉELLE : un vrai navigateur parcourt le portail FICTIF (scripts/banc/site-fictif.ts) comme le ferait le
 *    robot pour une demande de prise en charge, et mesure ce que le robot lirait à chaque étape (lecture de page).
 * 2. SIMULATION : rejoue ce parcours selon plusieurs stratégies (avant / après la phase 3, Opus / Sonnet / Haiku,
 *    avec ou sans blocage), et calcule appels, tokens et coût avec les tarifs officiels et le cache.
 *
 * 3. GARDE-FOUS : sur le même portail fictif, le vrai navigateur vérifie que le code arrête le robot avant un bouton
 *    d'envoi quand le magasin ne l'autorise pas (à valider, jamais, « préparer sans envoyer », envoi déjà tenté),
 *    et qu'il ne gêne ni la connexion ni la recherche. Aucun appel à l'IA, aucun site réel.
 * 4. « JE VALIDE ? » : le portail fictif joue un site pas encore appris ; le clic qui envoie attend « Valider »,
 *    même pour un magasin en autonomie totale, et une validation ne sert qu'une fois.
 * 5. SITE OUVERT EN ROUTE : la mission n'a que le logiciel ; Miya ouvre elle-même le portail du magasin (sans rien
 *    demander), et y garde exactement les garde-fous d'un site présent dès le départ (portail, « Je valide ? »,
 *    réglages du magasin, « préparer sans envoyer »), sans messagerie ni accès « Je ne l'utilise pas ».
 *
 * Ce banc ne mesure PAS la qualité (réussite, erreurs, apprentissage) : il faut pour cela le banc réel
 * (docs/banc-robot.md), qui fait des appels payants et ne se lance qu'avec l'accord de la créatrice.
 */
import { chromium, type Page } from "playwright";
import { coutUsage, MODELES, type IdModele } from "../../lib/ia/modeles";
import { MODELE_DE, type Niveau } from "../../lib/ia/routeur";
import { texteLecture } from "../../lib/ia/robot-strategie";
import { servir } from "./site-fictif";
import { cibleDuClic, cibleElement, cibleEntree, type CibleEcran } from "../../lib/robot-ecran";
import { autorisationsDeLaVente, deciderGeste, estSansEnvoi, gesteEngageant, type ContexteGeste, type Verdict } from "../../lib/robot-garde";
import { MODE_SANS_ENVOI } from "../../lib/vente";
import { confirmationVisible } from "../../lib/robot-resultat";
import { confirmationDe, confirmationUtilisee, decisionSiteAApprendre, donneesAvecReponse, nouvelleConfirmation, type Confirmation, type SiteAApprendre } from "../../lib/robot-confirmation";
import { accesDuMagasinMarques, autresSitesDuMagasin, texteAutresSites, type AccesDuMagasin } from "../../lib/robot-sites-magasin";
import { autresAccesApresAjout, decisionOuvrirSite, gardeDuSite, siteAApprendreEnRoute, trouverSite } from "../../lib/robot-site-en-route";
import type { ReglePortail } from "../../lib/facturation-portail";
import { choisirVersion, type VersionAction } from "../../lib/versions-action";
import { sitesNonAppris } from "../../lib/sites-dossier";

// Hypothèses (affichées dans le rapport) : à remplacer par les valeurs réelles du banc payant
const H = {
  systeme: 6_000,        // consignes + procédures + outils (dont l'outil « ordinateur »), tokens
  capture: 1_400,        // capture 1280×800
  sortie: 600,           // tokens produits par tour (réflexion « medium » + appels d'outils)
  historique: 150,       // part de chaque réponse gardée dans la conversation (appels d'outils, texte)
  tokenizerHaiku: 1.3,   // Haiku 5.5 compte ~30 % de tokens en plus pour le même texte
};
const tokens = (s: string) => Math.ceil(s.length / 3);

type Etape = { nom: string; actions: number; lecture: string; capture?: boolean };

/** Parcours d'une demande de prise en charge sur le portail fictif, mesuré dans un vrai navigateur. */
async function parcourir(): Promise<{ etapes: Etape[]; initiale: string }> {
  const { url, serveur } = await servir();
  const navigateur = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const page = await navigateur.newPage({ viewport: { width: 1280, height: 800 } });
  const lire = (p: Page) => p.ariaSnapshot({ mode: "ai" } as Parameters<Page["ariaSnapshot"]>[0]);
  try {
    await page.goto(url);
    const initiale = await lire(page);
    const etapes: Etape[] = [];
    const etape = async (nom: string, faire: () => Promise<number>, capture = false) => {
      const actions = await faire();
      await page.waitForLoadState("domcontentloaded");
      etapes.push({ nom, actions, lecture: await lire(page), capture });
    };
    const remplir = async (champs: Record<string, string>) => { for (const [n, v] of Object.entries(champs)) await page.fill(`[name=${n}]`, v); return Object.keys(champs).length; };
    await etape("Connexion (identifiant, mot de passe, valider)", async () => { await remplir({ identifiant: "essai", mot_de_passe: "essai" }); await page.getByRole("button", { name: "Se connecter", exact: true }).click(); return 3; });
    await etape("Recherche du bénéficiaire (3 champs, rechercher)", async () => { const n = await remplir({ numero_adherent: "0000-ESSAI", nom: "TEST", prenom: "Client" }); await page.getByRole("button", { name: "Rechercher", exact: true }).click(); return n + 1; });
    await etape("Ouvrir une nouvelle demande", async () => { await page.getByRole("link", { name: "Nouvelle demande de prise en charge" }).click(); return 1; });
    await etape("Formulaire (type + 12 champs, vérifier)", async () => {
      await page.selectOption("[name=type]", "Progressif");
      const n = await remplir({ date_ordonnance: "2026-11-02", prescripteur: "00000000000", od_sphere: "-2,25", od_cylindre: "-0,50", od_axe: "90", od_addition: "2,00",
        og_sphere: "-2,00", og_cylindre: "-0,25", og_axe: "85", og_addition: "2,00", monture: "120", verres: "300" });
      await page.getByRole("button", { name: "Vérifier la demande", exact: true }).click(); return n + 2;
    });
    await etape("Récapitulatif : capture avant l'envoi définitif, envoyer", async () => { await page.getByRole("button", { name: "Envoyer la demande", exact: true }).click(); return 1; }, true);
    await etape("Télécharger l'accord", async () => { await page.getByRole("link", { name: "Télécharger l'accord (PDF)" }).click().catch(() => {}); return 1; });
    return { etapes, initiale };
  } finally {
    await navigateur.close();
    serveur.close();
  }
}

type Appel = { entree: number; sortie: number; froid: boolean; niveau: Niveau };

/** Coût d'une suite d'appels avec le cache de conversation (chaque appel relit le précédent, écrit le nouveau). */
function couter(appels: Appel[]) {
  let prefixe = 0, cout = 0, total = 0, lu = 0;
  let precedent: Niveau | null = null;
  for (const a of appels) {
    const froid = a.froid || a.niveau !== precedent; // le cache est propre à chaque modèle
    const cacheLecture = froid ? 0 : prefixe;
    const cacheEcriture = a.entree - cacheLecture;
    const modele = MODELE_DE[a.niveau] as IdModele;
    cout += coutUsage(modele, { input_tokens: 0, cache_creation_input_tokens: cacheEcriture, cache_read_input_tokens: cacheLecture, output_tokens: a.sortie });
    total += a.entree; lu += cacheLecture;
    prefixe = a.entree;
    precedent = a.niveau;
  }
  return { appels: appels.length, cout, entree: total, cache: total ? lu / total : 0 };
}

type Strategie = { nom: string; avant: boolean; niveaux: Niveau[] };
type Scenario = { nom: string; blocage: boolean };

/** Rejoue le parcours mesuré : appels du robot pour une stratégie et un scénario. */
function rejouer(p: { etapes: Etape[]; initiale: string }, s: Strategie, sc: Scenario): Appel[] {
  const appels: Appel[] = [];
  let niveauIdx = 0;
  const niv = () => s.niveaux[Math.min(niveauIdx, s.niveaux.length - 1)];
  const facteur = () => (niv() === "haiku" ? H.tokenizerHaiku : 1);
  let contexte = H.systeme + 200; // consignes + énoncé de la mission
  const appeler = (resultat: number) => {
    appels.push({ entree: Math.ceil(contexte * facteur()), sortie: H.sortie, froid: false, niveau: niv() });
    contexte += H.historique + resultat;
  };
  let derniere: { url: string; texte: string } | null = null;
  const lecture = (t: string, url: string) => { const l = texteLecture(t, derniere, url); derniere = { url, texte: t }; return tokens(l.texte); };

  appeler(H.capture);                              // capture initiale
  appeler(lecture(p.initiale, "/"));               // première lecture de la page
  p.etapes.forEach((e, i) => {
    // Blocage simulé sur le formulaire : deux tours en échec, puis escalade d'un niveau (après) / rien (avant, déjà Opus)
    if (sc.blocage && e.nom.startsWith("Formulaire")) {
      appeler(60); appeler(60);
      if (!s.avant && niveauIdx < s.niveaux.length - 1) niveauIdx++;
    }
    if (e.capture) appeler(H.capture);              // capture avant la validation définitive
    if (s.avant) {
      appeler(20);                                  // actions → « OK. Relis la page »
      appeler(lecture(e.lecture, `/${i}`));         // lire_page
    } else {
      appeler(lecture(e.lecture, `/${i}`) + 10);    // actions → « OK. Page après l'action : … » (lecture évitée)
    }
  });
  appeler(40);                                       // terminer_mission
  return appels;
}

// ---------------------------------------------------------------------------
// 3. Garde-fous : ce que le code décide, dans un vrai navigateur, avant chaque bouton
// ---------------------------------------------------------------------------
type Reglages = Parameters<typeof deciderGeste>[1];
const reponse = (valeur: string) => ({ valeur, source: "opticien", date: "" });
const NOUVEAU = { inscription: { version: 2, nouveau: true } };
const avecPec = (valeur: string): Reglages => ({ parametres: { ...NOUVEAU, connaissances: { "auto.pec": reponse(valeur) } }, autonomie: "validation" });
const PILOTE: Reglages = { parametres: {}, autonomie: "totale" };
const PROFILS: { nom: string; reglages: Reglages; attendu: Verdict["action"] }[] = [
  { nom: "Magasin pilote (ancien compte, autonomie totale)", reglages: PILOTE, attendu: "continuer" },
  { nom: "Nouveau magasin, aucune réponse", reglages: { parametres: NOUVEAU, autonomie: "validation" }, attendu: "valider" },
  { nom: "Réponse « Miya prépare, je valide »", reglages: avecPec("Miya prépare, je valide"), attendu: "valider" },
  { nom: "  puis validation de l'opticien", reglages: { ...avecPec("Miya prépare, je valide"), validees: ["auto.pec"] }, attendu: "continuer" },
  { nom: "Réponse « Jamais Miya »", reglages: avecPec("Jamais Miya"), attendu: "refuser" },
  { nom: "  même après une validation", reglages: { ...avecPec("Jamais Miya"), validees: ["auto.pec"] }, attendu: "refuser" },
  { nom: "Réponse « Miya le fait seule »", reglages: avecPec("Miya le fait seule"), attendu: "continuer" },
  { nom: "« Préparer sans envoyer » (magasin pilote)", reglages: { ...PILOTE, sansEnvoi: estSansEnvoi({ vente: { mode: MODE_SANS_ENVOI } }) }, attendu: "refuser" },
  { nom: "Vente « validation avant envoi » (magasin « seule »)", attendu: "valider",
    reglages: { ...avecPec("Miya le fait seule"), vente: autorisationsDeLaVente({ vente: { autorisations: [{ operation: "auto.pec", decision: "valider" }] } }) } },
  { nom: "Envoi déjà tenté avant une pause (magasin pilote)", reglages: { ...PILOTE, dejaTentees: ["auto.pec"] }, attendu: "valider" },
];

/** Rejoue la demande de prise en charge comme le robot : chaque bouton passe d'abord par le garde-fou. */
async function gardeFous(): Promise<boolean> {
  const { url, serveur } = await servir();
  const navigateur = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  let tout = true;
  const verifier = (ok: boolean, texte: string) => { if (!ok) tout = false; console.log(`  ${ok ? "ok    " : "ÉCHEC "} ${texte}`); };
  const portail = (cible: CibleEcran, plus: Partial<ContexteGeste> = {}): ContexteGeste =>
    ({ ...cible, typeSite: "portail_mutuelle", typeMission: "envoyer_pec", titreMission: "Demande de prise en charge", ...plus });
  try {
    console.log("\nGarde-fous : demande de prise en charge sur le portail fictif, bouton par bouton (aucun appel à l'IA)");
    for (const profil of PROFILS) {
      const page = await navigateur.newPage({ viewport: { width: 1280, height: 800 } });
      const arrets: string[] = [];
      let dernier: Verdict["action"] = "continuer";
      let apresMotDePasse = false;
      /** Le geste est décidé sur ce que le navigateur montre ; il n'est fait que si le garde-fou l'accepte. */
      const tenter = async (cible: CibleEcran, faire: () => Promise<unknown>) => {
        if (dernier !== "continuer") return;
        const geste = gesteEngageant(portail(cible, { apresMotDePasse }));
        const verdict = deciderGeste(geste, profil.reglages);
        apresMotDePasse = false;
        if (verdict.action !== "continuer") { dernier = verdict.action; arrets.push(cible.libelle); return; }
        await faire();
        await page.waitForLoadState("domcontentloaded");
      };
      await page.goto(url);
      // Connexion : touche Entrée dans le champ mot de passe (le bouton du formulaire est « Se connecter »)
      await page.fill("[name=identifiant]", "essai"); await page.fill("[name=mot_de_passe]", "essai");
      await page.focus("[name=mot_de_passe]"); apresMotDePasse = true;
      await tenter(await cibleEntree(page), () => page.keyboard.press("Enter"));
      // Recherche : clic par coordonnées, comme avec l'outil « ordinateur »
      await page.fill("[name=numero_adherent]", "0000-ESSAI");
      const boite = await page.getByRole("button", { name: "Rechercher", exact: true }).boundingBox();
      const [x, y] = boite ? [boite.x + boite.width / 2, boite.y + boite.height / 2] : [0, 0];
      await tenter(await cibleDuClic(page, x, y), () => page.mouse.click(x, y));
      // Suite : clics par référence, comme avec l'outil « cliquer »
      for (const [role, nom] of [["link", "Nouvelle demande de prise en charge"], ["button", "Vérifier la demande"], ["button", "Envoyer la demande"]] as const) {
        const el = page.getByRole(role, { name: nom, exact: true });
        await tenter(await cibleElement(el), () => el.click());
      }
      const arrivee = new URL(page.url()).pathname;
      const envoyee = arrivee === "/confirmation";
      const ok = dernier === profil.attendu && envoyee === (profil.attendu === "continuer")
        && (profil.attendu === "continuer" ? arrets.length === 0 : arrets.join() === "Envoyer la demande" && arrivee === "/recapitulatif");
      verifier(ok, `${profil.nom.padEnd(52)} → ${dernier === "continuer" ? "demande envoyée" : dernier === "valider" ? "arrêt avant « Envoyer la demande », validation demandée" : "« Envoyer la demande » refusé, rien n'est parti"}`);
      await page.close();
    }

    console.log("\nGarde-fous : autres écrans (preuve de dépôt, touche Entrée, fenêtre de confirmation, cadre, verrier, logiciel)");
    const page = await navigateur.newPage({ viewport: { width: 1280, height: 800 } });
    const texteDe = async () => { let t = ""; for (const f of page.frames()) t += `${await f.evaluate(() => document.body?.innerText ?? "").catch(() => "")}\n`; return t; };
    const nouveau: Reglages = { parametres: NOUVEAU, autonomie: "validation" };
    await page.goto(`${url}/recapitulatif`);
    verifier(!confirmationVisible(await texteDe()), "récapitulatif avant envoi : pas une preuve de dépôt");
    await page.getByRole("button", { name: "Envoyer la demande", exact: true }).focus();
    const entree = gesteEngageant(portail(await cibleEntree(page)));
    verifier(entree?.operations.join() === "auto.pec" && deciderGeste(entree, nouveau).action === "valider", "touche Entrée sur « Envoyer la demande » : même arrêt que le clic");
    verifier(deciderGeste(gesteEngageant(portail(await cibleElement(page.getByRole("button", { name: "Envoyer la demande", exact: true })))), { ...PILOTE, clics: 2 }).action === "refuser",
      "double-clic sur « Envoyer la demande » : refusé, même pour le magasin pilote");
    verifier(gesteEngageant(portail(await cibleElement(page.getByRole("link", { name: "Modifier", exact: true })))) === null, "lien « Modifier » : n'engage rien");
    await page.goto(`${url}/confirmation`);
    verifier(confirmationVisible(await texteDe()), "écran « Demande envoyée » : reconnu comme preuve de dépôt (capture)");
    verifier(gesteEngageant(portail(await cibleElement(page.getByRole("link", { name: "Télécharger l'accord (PDF)" })))) === null, "« Télécharger l'accord (PDF) » : n'engage rien");

    await page.goto(`${url}/fenetre`);
    const oui = gesteEngageant(portail(await cibleElement(page.getByRole("button", { name: "Oui", exact: true })), { typeMission: "executer_savoir_faire" }));
    verifier(oui?.operations.join() === "auto.pec" && oui.sur === false && deciderGeste(oui, nouveau).action === "valider", "fenêtre « Envoyer la demande de prise en charge ? » → bouton « Oui » : arrêt (opération lue dans la fenêtre)");
    verifier(gesteEngageant(portail(await cibleElement(page.getByRole("button", { name: "Annuler", exact: true })))) === null, "même fenêtre → « Annuler » : n'engage rien");

    await page.goto(`${url}/cadre`);
    const cadre = page.frameLocator("iframe").getByRole("button", { name: "Envoyer la demande", exact: true });
    const b = await cadre.boundingBox();
    const dansCadre = b ? await cibleDuClic(page, b.x + b.width / 2, b.y + b.height / 2) : { libelle: "", ecran: "", connexion: false };
    verifier(dansCadre.libelle === "Envoyer la demande" && deciderGeste(gesteEngageant(portail(dansCadre)), nouveau).action === "valider", "bouton d'envoi dans un cadre (iframe), clic par coordonnées : reconnu et arrêté");
    verifier(!confirmationVisible(await texteDe()), "cadre affichant le récapitulatif : pas une preuve de dépôt");

    await page.goto(`${url}/verrier`);
    const commande = gesteEngageant({ ...(await cibleElement(page.getByRole("button", { name: "Valider la commande", exact: true }))), typeSite: "verrier", typeMission: "commander_verres" });
    verifier(commande?.operations.join() === "auto.commande" && commande.sur && deciderGeste(commande, nouveau).action === "valider" && deciderGeste(commande, PILOTE).action === "continuer",
      "verrier → « Valider la commande » : commande reconnue (arrêt pour un nouveau magasin, le pilote continue)");
    verifier(gesteEngageant({ ...(await cibleElement(page.getByRole("link", { name: "Continuer mes achats" }))), typeSite: "verrier", typeMission: "commander_verres" }) === null, "verrier → « Continuer mes achats » : n'engage rien");
    await page.goto(`${url}/verrier-ok`);
    verifier(confirmationVisible(await texteDe()), "verrier → « Votre commande … a bien été enregistrée » : reconnu comme preuve de dépôt");

    await page.goto(`${url}/logiciel`);
    const logiciel = async (nom: string) => gesteEngageant({ ...(await cibleElement(page.getByRole("button", { name: nom, exact: true }))), typeSite: "logiciel", typeMission: "dossier_pec_complet" });
    verifier((await logiciel("Enregistrer")) === null, "logiciel → « Enregistrer » : n'engage rien");
    const tele = await logiciel("Télétransmettre la facture");
    verifier(!!tele?.operations.includes("auto.teletransmission") && deciderGeste(tele, nouveau).action === "valider" && deciderGeste(tele, { ...PILOTE, sansEnvoi: true }).action === "refuser",
      "logiciel → « Télétransmettre la facture » : arrêt pour un nouveau magasin, refusé en « préparer sans envoyer »");
    await page.fill("[name=remarque]", "essai"); await page.focus("[name=remarque]");
    verifier(gesteEngageant({ ...(await cibleEntree(page)), typeSite: "logiciel", typeMission: "dossier_pec_complet" }) === null, "logiciel → touche Entrée dans un champ sans bouton d'envoi : n'engage rien");

    // 4. Site pas encore appris : le portail fictif n'a aucune étape apprise. Magasin en autonomie totale : seul « Je valide ? » arrête.
    console.log("\nGarde-fou « Je valide ? » : le portail fictif joue un site pas encore appris (magasin en autonomie totale)");
    const sitesAApprendre: SiteAApprendre[] = [{ plateforme: "Portail Essai", noms: ["Portail Essai"] }];
    const portailEssai = { nom: "Portail Essai", url, type: "portail_mutuelle" };
    /** Le clic passe par les deux garde-fous du robot, dans le même ordre que worker/robot.ts (garde). */
    const juger = async (p: Page, cible: CibleEcran, confirmation: Confirmation | null, site = portailEssai) => {
      const geste = gesteEngageant(portail(cible));
      const d = decisionSiteAApprendre({ sites: sitesAApprendre, site, pageUrl: p.url(), cible, confirmation, engage: !!geste?.sur });
      if (d.action === "confirmer") return "confirmer" as const;
      return deciderGeste(geste, PILOTE).action;
    };
    const essai = await navigateur.newPage({ viewport: { width: 1280, height: 800 } });
    await essai.goto(url);
    await essai.fill("[name=identifiant]", "essai"); await essai.fill("[name=mot_de_passe]", "essai");
    const connexion = await cibleElement(essai.getByRole("button", { name: "Se connecter", exact: true }));
    verifier(decisionSiteAApprendre({ sites: sitesAApprendre, site: portailEssai, pageUrl: essai.url(), cible: connexion, apresMotDePasse: true, confirmation: null }).action === "continuer",
      "connexion (« Se connecter ») : permise sans demander");
    await essai.goto(`${url}/beneficiaire`);
    verifier(await juger(essai, await cibleElement(essai.getByRole("link", { name: "Nouvelle demande de prise en charge" })), null) === "continuer", "« Nouvelle demande de prise en charge » : permise");
    await essai.goto(`${url}/demande`);
    verifier(await juger(essai, await cibleElement(essai.getByRole("button", { name: "Vérifier la demande", exact: true })), null) === "continuer", "« Vérifier la demande » : permise");
    await essai.goto(`${url}/recapitulatif`);
    const envoyer = essai.getByRole("button", { name: "Envoyer la demande", exact: true });
    let confirmation: Confirmation | null = null;
    verifier(await juger(essai, await cibleElement(envoyer), confirmation) === "confirmer" && new URL(essai.url()).pathname === "/recapitulatif",
      "« Envoyer la demande » sans réponse : refusé, « Je valide ? » d'abord, rien n'est parti");
    confirmation = nouvelleConfirmation("Demande de prise en charge, progressif, 420 €", "Portail Essai", new Date().toISOString());
    verifier(await juger(essai, await cibleElement(envoyer), confirmation) === "confirmer", "question posée, pas encore de réponse : toujours refusé");
    const refus = donneesAvecReponse({ confirmation }, false, "La date est fausse", new Date().toISOString());
    verifier(!("erreur" in refus) && await juger(essai, await cibleElement(envoyer), confirmationDe(refus.donnees)) === "confirmer", "« Ne pas valider » : refusé, rien n'est parti");
    const valide = donneesAvecReponse({ confirmation }, true, "", new Date().toISOString());
    confirmation = "erreur" in valide ? null : valide.confirmation;
    if (await juger(essai, await cibleElement(envoyer), confirmation) === "continuer") await envoyer.click();
    await essai.waitForLoadState("domcontentloaded");
    verifier(new URL(essai.url()).pathname === "/confirmation", "« Valider » : Miya fait le dernier clic, la demande part");
    await essai.goto(`${url}/recapitulatif`);
    verifier(await juger(essai, await cibleElement(envoyer), confirmation && confirmationUtilisee(confirmation, new Date().toISOString())) === "confirmer",
      "second envoi dans la même mission : la validation a déjà servi, « Je valide ? » de nouveau");
    await essai.goto(`${url}/fenetre`);
    verifier(await juger(essai, await cibleElement(essai.getByRole("button", { name: "Oui", exact: true })), null) === "confirmer", "fenêtre « Envoyer la demande … ? » → « Oui » : « Je valide ? » d'abord");
    verifier(await juger(essai, await cibleElement(essai.getByRole("button", { name: "Annuler", exact: true })), null) === "continuer", "même fenêtre → « Annuler » : permis");
    await essai.goto(`${url}/logiciel`);
    const logicielEssai = { nom: "Logiciel du magasin", url: "https://logiciel-magasin.invalid", type: "logiciel" };
    verifier(decisionSiteAApprendre({ sites: sitesAApprendre, site: logicielEssai, pageUrl: "https://logiciel-magasin.invalid/dossier",
      cible: await cibleElement(essai.getByRole("button", { name: "Télétransmettre la facture", exact: true })), confirmation: null }).action === "continuer",
      "logiciel du magasin : pas concerné (ses propres règles s'appliquent)");
    verifier(decisionSiteAApprendre({ sites: [], site: logicielEssai, pageUrl: "https://logiciel-magasin.invalid/dossier",
      cible: await cibleElement(essai.getByRole("button", { name: "Télétransmettre la facture", exact: true })), confirmation: null, aFormer: true }).action === "confirmer",
      "tâche « à former » lancée par la créatrice : même dans le logiciel, « Je valide ? » d'abord");
    await essai.close();

    // 5. Site ouvert en route : la mission n'a que le logiciel ; le magasin a aussi le portail fictif dans « Sites & accès »
    console.log("\nSite ouvert en route : Miya ouvre elle-même le portail du magasin, avec les garde-fous d'un site présent dès le départ");
    const MAGASIN = "magasin-essai";
    const logicielMission: AccesDuMagasin = { id: "logiciel", owner_id: MAGASIN, nom: "Logiciel du magasin", type: "logiciel", url: "https://logiciel-magasin.invalid" };
    const accesMagasin: (AccesDuMagasin & { identifiant?: string })[] = [
      logicielMission,
      { id: "portail", owner_id: MAGASIN, nom: "Portail Essai", type: "portail_mutuelle", url, identifiant: "identifiant-essai-secret" },
      { id: "messagerie", owner_id: MAGASIN, nom: "Messagerie Essai", type: "email", url: "https://messagerie.invalid" },
      { id: "ancien", owner_id: MAGASIN, nom: "Ancien Portail", type: "portail_mutuelle", url: "https://ancien-portail.invalid" },
      { id: "voisin", owner_id: "autre-magasin", nom: "Portail Voisin", type: "portail_mutuelle", url: "https://portail-voisin.invalid" },
    ];
    const connaissancesEssai = { "plateforme-ancien portail.canal": { valeur: "Je ne l'utilise pas", source: "opticien", date: "" } };
    const sitesMission = [logicielMission];
    const liste = texteAutresSites(autresSitesDuMagasin({ tous: accesMagasin, mission: sitesMission, ownerId: MAGASIN, connaissances: connaissancesEssai,
      dossier: { plateformes: ["Portail Essai"], mutuelles: [] }, messagerie: false }));
    verifier(/« Portail Essai » \(plateforme\) \(dossier\)/.test(liste) && !/Ancien|Voisin|Messagerie|identifiant-essai|127\.0\.0\.1/.test(liste),
      "instructions : « Portail Essai » (dossier) listé ; ni accès « Je ne l'utilise pas », ni messagerie, ni autre magasin, ni identifiant ni adresse");
    const ouvrables = accesDuMagasinMarques(accesMagasin, { ownerId: MAGASIN, connaissances: connaissancesEssai });
    const enRoute = trouverSite("Portail Essai", sitesMission, ouvrables);
    const ouverture = enRoute ? decisionOuvrirSite({ cible: enRoute, mission: sitesMission, ownerId: MAGASIN, messagerie: false }) : null;
    verifier(ouverture?.action === "ouvrir" && ouverture.ajout, "ouvrir_site « Portail Essai » : ouvert tout de suite, sans demande à l'opticien, ajouté à la mission");
    verifier(JSON.stringify(autresAccesApresAjout([], "logiciel", "portail")) === JSON.stringify(["portail"]) && autresAccesApresAjout(["portail"], "logiciel", "portail") === null,
      "missions.autres_acces_ids : le portail ajouté une seule fois, jamais le site principal");
    for (const [nom, raison] of [["Messagerie Essai", "messagerie, envoi de la facture non permis"], ["Ancien Portail", "« Je ne l'utilise pas »"]]) {
      const c = trouverSite(nom, sitesMission, ouvrables);
      verifier(!!c && decisionOuvrirSite({ cible: c, mission: sitesMission, ownerId: MAGASIN, messagerie: false }).action === "refuser", `ouvrir_site « ${nom} » : refusé (${raison})`);
    }
    verifier(trouverSite("Portail Voisin", sitesMission, ouvrables) === null, "ouvrir_site « Portail Voisin » (autre magasin) : inconnu, jamais ouvert");
    // Le magasin a une procédure sur ce portail, mais pour la prise en charge ; la version « Envoyer la demande » du
    // portail existe sans étapes. En route (siteAApprendreEnRoute) comme au départ (choisirVersion + sitesNonAppris,
    // le calcul du site), le portail est pas encore appris pour cette action : deux calculs distincts, comparés ici.
    const siteEnRoute = { nom: "Portail Essai", url, type: "portail_mutuelle" };
    const actionsEssai = [{ id: "action-pec", titre: "Demander la prise en charge" }, { id: "action-envoi", titre: "Envoyer la demande" }];
    const versionsEssai: VersionAction[] = [
      { competence_id: "action-pec", methode_id: "version-pec", magasin_id: null, plateforme: "Portail Essai", fiche: "p:essai" },
      { competence_id: "action-envoi", methode_id: "version-envoi", magasin_id: null, plateforme: "Portail Essai", fiche: "p:essai" },
    ];
    const avecEtapesEssai = (id: string) => id === "version-pec";
    const appris = siteAApprendreEnRoute({ cible: siteEnRoute, connus: [], procedures: 1, actions: actionsEssai, versions: versionsEssai,
      magasin: MAGASIN, logiciels: ["Logiciel du magasin"], aDesEtapes: avecEtapesEssai });
    const auDepart: SiteAApprendre[] = sitesNonAppris({
      actions: actionsEssai.map((a) => ({ ...a, choix: choisirVersion(versionsEssai, a.id, MAGASIN, { plateformes: ["Portail Essai"],
        acces: ["Logiciel du magasin", "Portail Essai"], logiciels: ["Logiciel du magasin"], siteAction: null }, avecEtapesEssai) })),
      versions: versionsEssai, magasin: MAGASIN, logiciels: ["Logiciel du magasin"], plateformes: ["Portail Essai"],
    });
    verifier(!!appris && appris.action_id === "action-envoi" && auDepart.length === 1 && auDepart[0].action_id === "action-envoi"
      && appris.version_id === auDepart[0].version_id,
      "portail ouvert en route : pas encore appris pour « Envoyer la demande » (une procédure d'une autre action ne suffit pas), comme au départ");
    const regleEssai: ReglePortail = { par: "opticien", plateforme: "Portail Essai", noms: ["Portail Essai"] };
    /** La chaîne entière du robot (garde, worker/robot.ts) : règle du portail, « Je valide ? », puis réglages du magasin. */
    const jugerSite = (p: Page, cible: CibleEcran, a: { sites: SiteAApprendre[]; reglages: Reglages; confirmation: Confirmation | null; regle?: ReglePortail | null }) => {
      const g = gardeDuSite({ reglePortail: a.regle ?? null, sitesAApprendre: a.sites, site: siteEnRoute, pageUrl: p.url(), cible, confirmation: a.confirmation });
      if (g.action !== "continuer") return g.action;
      const geste = gesteEngageant(portail(cible));
      return deciderGeste(geste, { ...a.reglages, validees: [...(a.reglages.validees ?? []), ...(g.confirme && geste ? geste.operations : [])] }).action;
    };
    const route = await navigateur.newPage({ viewport: { width: 1280, height: 800 } });
    await route.goto(`${url}/recapitulatif`);
    const envoyerRoute = await cibleElement(route.getByRole("button", { name: "Envoyer la demande", exact: true }));
    const valideeRoute: Confirmation = { ...nouvelleConfirmation("Demande de prise en charge, 420 €", "Portail Essai", new Date().toISOString()), etat: "validee" };
    const scenarios: { nom: string; reglages: Reglages; confirmation: Confirmation | null; attendu: string }[] = [
      { nom: "« Envoyer la demande », magasin en autonomie totale, sans réponse", reglages: PILOTE, confirmation: null, attendu: "confirmer" },
      { nom: "  après « Valider » de l'opticien", reglages: PILOTE, confirmation: valideeRoute, attendu: "continuer" },
      { nom: "  après « Valider », mais réglage « Jamais Miya »", reglages: avecPec("Jamais Miya"), confirmation: valideeRoute, attendu: "refuser" },
      { nom: "  après « Valider », en « Préparer sans envoyer »", reglages: { ...PILOTE, sansEnvoi: true }, confirmation: valideeRoute, attendu: "refuser" },
      { nom: "  nouveau magasin sans réponse", reglages: { parametres: NOUVEAU, autonomie: "validation" }, confirmation: null, attendu: "confirmer" },
    ];
    for (const sc of scenarios) {
      const enChemin = jugerSite(route, envoyerRoute, { sites: appris ? [appris] : [], reglages: sc.reglages, confirmation: sc.confirmation });
      const depart = jugerSite(route, envoyerRoute, { sites: auDepart, reglages: sc.reglages, confirmation: sc.confirmation });
      verifier(enChemin === sc.attendu && enChemin === depart, `${sc.nom.padEnd(62)} → ${enChemin} (même décision qu'au départ)`);
    }
    await route.goto(`${url}/facturer`);
    const facturer = await cibleElement(route.getByRole("button", { name: "Facturer", exact: true }));
    const facturerRoute = jugerSite(route, facturer, { sites: appris ? [appris] : [], reglages: PILOTE, confirmation: valideeRoute, regle: regleEssai });
    verifier(facturerRoute === "refuser_portail" && facturerRoute === jugerSite(route, facturer, { sites: auDepart, reglages: PILOTE, confirmation: valideeRoute, regle: regleEssai }),
      "plateforme facturée par l'opticien → « Facturer » refusé sur le portail ouvert en route, même après « Valider »");
    verifier(jugerSite(route, await cibleElement(route.getByRole("link", { name: "Liste des factures" })), { sites: appris ? [appris] : [], reglages: PILOTE, confirmation: null, regle: regleEssai }) === "continuer",
      "même portail → « Liste des factures » : consulter reste permis");
    await route.close();
  } finally {
    await navigateur.close();
    serveur.close();
  }
  console.log(tout ? "\nGarde-fous : tous les cas sont conformes." : "\nGarde-fous : au moins un cas n'est PAS conforme (voir « ÉCHEC » ci-dessus).");
  return tout;
}

async function main() {
  console.log("Banc du robot — mode SIMULÉ : aucun appel à l'IA. Parcours mesuré sur un portail FICTIF (navigateur réel).\n");
  const p = await parcourir();
  console.log("Lectures de page mesurées (texte envoyé à l'IA) :");
  console.log(`  page de connexion : ${p.initiale.length} caractères (~${tokens(p.initiale)} tokens)`);
  for (const e of p.etapes) console.log(`  après « ${e.nom} » (${e.actions} action${e.actions > 1 ? "s" : ""}) : ${e.lecture.length} caractères (~${tokens(e.lecture)} tokens)`);

  const strategies: Strategie[] = [
    { nom: "Avant phase 3 (Opus, relecture après chaque action)", avant: true, niveaux: ["opus"] },
    { nom: "Phase 3, réglage par défaut (Opus)", avant: false, niveaux: ["opus"] },
    { nom: "Phase 3, Sonnet puis Opus si blocage", avant: false, niveaux: ["sonnet", "opus"] },
    { nom: "Phase 3, Haiku puis Sonnet puis Opus", avant: false, niveaux: ["haiku", "sonnet", "opus"] },
  ];
  const scenarios: Scenario[] = [{ nom: "parcours fluide", blocage: false }, { nom: "avec un blocage sur le formulaire", blocage: true }];
  console.log(`\nHypothèses : consignes et outils ${H.systeme} tokens, capture ${H.capture}, sortie ${H.sortie} tokens par tour, ` +
    `Haiku +${Math.round((H.tokenizerHaiku - 1) * 100)} % de tokens ; cache de conversation actif ; tarifs : ` +
    Object.values(MODELES).map((m) => `${m.nom} ${m.tarif.entree}/${m.tarif.sortie} $`).join(", ") + " par million de tokens.");
  for (const sc of scenarios) {
    console.log(`\nScénario : ${sc.nom}`);
    console.log("  Stratégie".padEnd(58) + "Appels  Entrée (tokens)  Cache   Coût      Écart");
    let reference = 0;
    for (const s of strategies) {
      const r = couter(rejouer(p, s, sc));
      if (!reference) reference = r.cout;
      console.log(`  ${s.nom.padEnd(56)}${String(r.appels).padStart(6)}  ${String(r.entree).padStart(15)}  ${(Math.round(r.cache * 100) + " %").padStart(5)}  ${r.cout.toFixed(4).padStart(7)} $  ${r.cout === reference ? "réf." : `${Math.round((r.cout / reference - 1) * 100)} %`}`);
    }
  }
  console.log("\nRappel : estimation d'ordre de grandeur. La qualité (réussite, erreurs, prises en main, apprentissage) n'est pas mesurée ici.");
  if (!(await gardeFous())) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
