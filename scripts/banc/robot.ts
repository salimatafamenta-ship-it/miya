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
 * Ce banc ne mesure PAS la qualité (réussite, erreurs, apprentissage) : il faut pour cela le banc réel
 * (docs/banc-robot.md), qui fait des appels payants et ne se lance qu'avec l'accord de la créatrice.
 */
import { chromium, type Page } from "playwright";
import { coutUsage, MODELES, type IdModele } from "../../lib/ia/modeles";
import { MODELE_DE, type Niveau } from "../../lib/ia/routeur";
import { texteLecture } from "../../lib/ia/robot-strategie";
import { servir } from "./site-fictif";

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
}

main().catch((e) => { console.error(e); process.exit(1); });
