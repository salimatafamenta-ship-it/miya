import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  adresseAccueil, adresseRechercheGoogle, chargerCheminsConnexion, CHOIX_CHEMIN_CONNEXION, cheminDeLaReponse, contientIdentifiant, domaineEnregistrable,
  estAdresseGoogle, ficheDuSite, fichesAvecChemin, ongletPermis, ORIGINES_GOOGLE, planOuverture, priseEnMainParLeChemin, REFUS_SAISIE_HORS_SITE,
  refusEnregistrerAdresse, refusOuvrirUrl, refusSaisie, texteCheminsConnexion, type FicheChemin, type PlanChemin,
} from "../lib/robot-chemin-connexion";
import { requeteDemonstrationAutorisee } from "../lib/procedures/playwright";
import type { ReglePortail } from "../lib/facturation-portail";

// La fiche de la plateforme (catalogue commun) et les deux accès d'un magasin qui y mènent (importés tels quels)
const PLATEFORME = "8f039bd8-4860-4887-8a08-fde4604f47d3";
const GOOGLE = CHOIX_CHEMIN_CONNEXION.google;
const ACCUEIL = CHOIX_CHEMIN_CONNEXION.accueil;
const korelio: FicheChemin = { cle: `p:${PLATEFORME}`, nom: "Korelio", chemin: "google" };
const accesSite = { id: "a1", nom: "www.korelio.com", type: "portail_mutuelle", url: "https://www.korelio.com/koreliopri/tieAccueil.do" };
const accesNomme = { id: "a2", nom: "KORELIO", type: "portail_mutuelle", url: "https://www.korelio.com/mot-de-passe-perdu.html" };
const logiciel = { id: "l", nom: "Logiciel Exemple", type: "logiciel", url: "https://login.logiciel-exemple.com/" };
const messagerie = { id: "g", nom: "Gmail", type: "email", url: "https://mail.google.com" };
const autrePlateforme = { id: "p2", nom: "Plateforme Exemple", type: "portail_mutuelle", url: "https://pro.plateforme-exemple.fr/connexion" };
const verrier = { id: "v", nom: "Verrier Exemple", type: "verrier", url: "https://commande.verrier-exemple.com/login" };

test("chemin d'une réponse : libellés exacts, réponse vide = l'adresse enregistrée (comme avant)", () => {
  assert.equal(cheminDeLaReponse(CHOIX_CHEMIN_CONNEXION.adresse), "adresse");
  assert.equal(cheminDeLaReponse(GOOGLE), "google");
  assert.equal(cheminDeLaReponse(ACCUEIL), "accueil");
  assert.equal(cheminDeLaReponse("Passer par la page d’accueil du site"), "accueil");
  assert.equal(cheminDeLaReponse([GOOGLE]), "google");
  for (const vide of [undefined, null, "", "  ", [], 3, {}]) assert.equal(cheminDeLaReponse(vide), "adresse", String(vide));
  // Réponse écrite à la main
  assert.equal(cheminDeLaReponse("par google"), "google");
  assert.equal(cheminDeLaReponse("Jamais par Google"), "adresse");
  assert.equal(cheminDeLaReponse("Autre chose"), "adresse");
});

test("domaine enregistrable, recherche Google et page d'accueil", () => {
  assert.equal(domaineEnregistrable("https://www.korelio.com/koreliopri/tieAccueil.do"), "korelio.com");
  assert.equal(domaineEnregistrable("https://korelio.com"), "korelio.com");
  assert.equal(domaineEnregistrable("https://espace.pro.exemple.co.uk/x"), "exemple.co.uk");
  assert.equal(domaineEnregistrable("https://portail.service.gouv.fr/"), "service.gouv.fr");
  assert.equal(domaineEnregistrable("http://127.0.0.1:4321/"), "127.0.0.1");
  assert.equal(domaineEnregistrable("http://localhost:3000/"), "localhost");
  for (const x of ["", "about:blank", "pas une adresse", "chrome://downloads/", "data:text/html,x", null, undefined]) assert.equal(domaineEnregistrable(x), "", String(x));
  assert.equal(estAdresseGoogle("https://www.google.fr/search?q=x"), true);
  assert.equal(estAdresseGoogle("https://mail.google.com/mail/u/0/"), true);
  assert.equal(estAdresseGoogle("https://www.google.co.uk/"), true);
  assert.equal(estAdresseGoogle("https://www.korelio.com/"), false);
  assert.equal(adresseRechercheGoogle("Korelio"), "https://www.google.fr/search?q=Korelio");
  assert.equal(adresseRechercheGoogle(" Mutuelle Santé & Co "), "https://www.google.fr/search?q=Mutuelle%20Sant%C3%A9%20%26%20Co");
  assert.equal(adresseAccueil("https://www.korelio.com/koreliopri/tieAccueil.do?x=1#y"), "https://www.korelio.com/");
  assert.equal(adresseAccueil("pas une adresse"), "");
});

test("fiche d'un accès : reliée par son identifiant, sinon par son nom ou son adresse ; jamais le logiciel ni la messagerie", () => {
  const fiches: FicheChemin[] = [korelio, { cle: "p:autre", nom: "Plateforme Exemple", chemin: "adresse" }, { cle: "f:v", nom: "Verrier Exemple", chemin: "accueil" }];
  // Les deux accès importés d'un magasin (nom = adresse, nom en majuscules) : la fiche Korelio
  assert.equal(ficheDuSite(accesSite, fiches), korelio);
  assert.equal(ficheDuSite(accesNomme, fiches), korelio);
  // Accès relié à sa fiche (robot du cloud) : cette fiche seule, même si son nom en évoque une autre
  assert.equal(ficheDuSite({ ...autrePlateforme, nom: "Korelio (ancien)", plateforme_id: "autre" }, fiches)?.cle, "p:autre");
  assert.equal(ficheDuSite({ nom: "Accès sans nom connu", url: "https://inconnu.example/", plateforme_id: PLATEFORME }, fiches), korelio);
  // Par l'adresse seule
  assert.equal(ficheDuSite({ nom: "Portail du tiers payant", url: "https://www.korelio.com/", type: "portail_mutuelle" }, fiches), korelio);
  assert.equal(ficheDuSite(verrier, fiches)?.cle, "f:v");
  assert.equal(ficheDuSite(logiciel, [{ cle: "f:l", nom: "Logiciel Exemple", chemin: "google" }]), null);
  assert.equal(ficheDuSite(messagerie, [{ cle: "f:g", nom: "Gmail", chemin: "google" }]), null);
  assert.equal(ficheDuSite({ nom: "Autre site", url: "https://autre.example/" }, fiches), null);
  // Plusieurs fiches portent le nom : le nom identique d'abord
  const deux: FicheChemin[] = [{ cle: "f:1", nom: "Exemple", chemin: "adresse" }, { cle: "f:2", nom: "Verrier Exemple", chemin: "accueil" }];
  assert.equal(ficheDuSite(verrier, deux)?.cle, "f:2");
});

test("plan d'ouverture : recherche Google du nom de la fiche, consigne à l'IA, journal ; page d'accueil ; sinon rien ne change", () => {
  const plan = planOuverture(accesSite, [korelio]);
  assert.ok(plan);
  assert.equal(plan.chemin, "google");
  assert.equal(plan.adresse, "https://www.google.fr/search?q=Korelio");
  assert.equal(plan.domaine, "korelio.com");
  assert.equal(plan.journal, "🔎 Korelio : passage par une recherche Google");
  assert.ok(plan.consigne.includes("Clique sur le résultat officiel korelio.com (jamais une annonce, jamais un autre domaine), puis suis les consignes du site (Où cliquer) jusqu'à la connexion."));
  assert.match(plan.consigne, /CAPTCHA[\s\S]*ne le résous jamais toi-même, demander_prise_en_main/);
  // Jamais l'adresse enregistrée
  assert.ok(!plan.adresse.includes("korelio.com"));
  // Page d'accueil : l'origine de l'adresse enregistrée
  const accueil = planOuverture(accesNomme, [{ ...korelio, chemin: "accueil" }]);
  assert.equal(accueil?.adresse, "https://www.korelio.com/");
  assert.equal(accueil?.journal, "🏠 Korelio : passage par la page d'accueil du site");
  assert.match(accueil?.consigne ?? "", /suis les consignes du site \(Où cliquer\) jusqu'à la connexion/i);
  // Rien ne change : « Ouvrir l'adresse enregistrée », aucune fiche, logiciel, messagerie, site « à trouver »
  assert.equal(planOuverture(accesSite, [{ ...korelio, chemin: "adresse" }]), null);
  assert.equal(planOuverture(accesSite, []), null);
  assert.equal(planOuverture(logiciel, [{ cle: "f:l", nom: "Logiciel Exemple", chemin: "google" }]), null);
  assert.equal(planOuverture(messagerie, [{ cle: "f:g", nom: "Gmail", chemin: "google" }]), null);
  assert.equal(planOuverture({ nom: "Korelio", url: "https://www.google.com/search?q=korelio+connexion", type: "portail_mutuelle" }, [korelio]), null);
  assert.equal(planOuverture({ nom: "Korelio", url: "", type: "portail_mutuelle" }, [korelio]), null);
});

test("portail qui n'accepte pas les robots : reste refusé quel que soit le chemin (aucun plan d'ouverture)", () => {
  const regle: ReglePortail = { par: "opticien", plateforme: "Korelio", noms: ["Korelio"], sans_portail: true } as ReglePortail;
  assert.equal(planOuverture(accesSite, [korelio], regle), null);
  // Règle d'un autre portail : le chemin s'applique
  assert.ok(planOuverture(accesSite, [korelio], { ...regle, plateforme: "Autre Portail", noms: ["Autre Portail"] } as ReglePortail));
});

test("avant toute saisie du compte : la page doit être sur le site officiel, sinon refus clair à l'IA", () => {
  const plan = planOuverture(accesSite, [korelio]) as PlanChemin;
  assert.equal(refusSaisie({ pageUrl: "https://www.korelio.com/koreliopri/tieAccueil.do", plan }), null);
  assert.equal(refusSaisie({ pageUrl: "https://connexion.korelio.com/login", plan }), null);
  for (const ailleurs of ["https://www.google.fr/search?q=Korelio", "https://www.korelio-connexion.example/login", "https://korelio.com.annonce.example/", "about:blank", ""]) {
    const refus = refusSaisie({ pageUrl: ailleurs, plan });
    assert.ok(refus?.startsWith(REFUS_SAISIE_HORS_SITE), ailleurs);
    assert.ok(refus?.includes("korelio.com"), ailleurs);
  }
  assert.equal(REFUS_SAISIE_HORS_SITE, "Ce n'est pas le site officiel : reviens à la recherche");
  // Site sans chemin réglé : rien ne change (aucune vérification ajoutée)
  assert.equal(refusSaisie({ pageUrl: "https://sso.autre-domaine.example/", plan: null }), null);
  // Identifiant tapé à la main
  assert.equal(contientIdentifiant("magasin-123", "MAGASIN-123"), true);
  assert.equal(contientIdentifiant(" x magasin-123 ", "magasin-123"), true);
  assert.equal(contientIdentifiant("Korelio", "magasin-123"), false);
  assert.equal(contientIdentifiant("ab", "ab"), false);
  assert.equal(contientIdentifiant("texte", ""), false);
});

test("enregistrer_adresse_site : jamais pour un site réglé par la recherche Google ; ouvrir_url : on y arrive par le chemin", () => {
  const plan = planOuverture(accesSite, [korelio]) as PlanChemin;
  assert.match(refusEnregistrerAdresse(plan) ?? "", /^Adresse non enregistrée : pour Korelio, Miya passe toujours par une recherche Google/);
  assert.equal(refusEnregistrerAdresse(planOuverture(accesSite, [{ ...korelio, chemin: "accueil" }])), null);
  assert.equal(refusEnregistrerAdresse(null), null);
  // ouvrir_url vers le site depuis la recherche : refusé ; une fois sur le site, ses pages s'ouvrent ; autre site : libre
  assert.match(refusOuvrirUrl({ url: "https://www.korelio.com/koreliopri/tieAccueil.do", pageUrl: "https://www.google.fr/search?q=Korelio", plans: [plan] }) ?? "",
    /^Refusé : pour Korelio, Miya passe par la recherche Google/);
  assert.equal(refusOuvrirUrl({ url: "https://www.korelio.com/demandes", pageUrl: "https://www.korelio.com/accueil", plans: [plan] }), null);
  assert.equal(refusOuvrirUrl({ url: "https://pro.plateforme-exemple.fr/x", pageUrl: "about:blank", plans: [plan] }), null);
  assert.equal(refusOuvrirUrl({ url: "https://www.korelio.com/", pageUrl: "about:blank", plans: [] }), null);
});

test("onglets : sur un site réglé, seul l'onglet gardé pour la reprise de cette mission ou ouvert par le chemin est repris", () => {
  const plan = planOuverture(accesSite, [korelio]) as PlanChemin;
  const surLeSite = "https://www.korelio.com/koreliopri/demande/42";
  assert.equal(ongletPermis({ adresse: surLeSite, plans: [plan], gardeParCetteMission: false, ouvertParLeChemin: false }), false);
  assert.equal(ongletPermis({ adresse: surLeSite, plans: [plan], gardeParCetteMission: true, ouvertParLeChemin: false }), true);
  assert.equal(ongletPermis({ adresse: surLeSite, plans: [plan], gardeParCetteMission: false, ouvertParLeChemin: true }), true);
  // Autres sites (MyEasy, messagerie, autre plateforme) : libres comme avant ; aucun réglage : tous libres
  for (const autre of ["https://app.logiciel-exemple.com/ventes/1", "https://mail.google.com/mail/u/0/", "about:blank"]) {
    assert.equal(ongletPermis({ adresse: autre, plans: [plan], gardeParCetteMission: false, ouvertParLeChemin: false }), true, autre);
  }
  assert.equal(ongletPermis({ adresse: surLeSite, plans: [], gardeParCetteMission: false, ouvertParLeChemin: false }), true);
});

test("parcours d'entraînement : la recherche Google est permise, l'opticien clique sur le résultat officiel et se connecte", () => {
  const plan = planOuverture(accesSite, [korelio]) as PlanChemin;
  const origine = "https://www.korelio.com";
  const nav = (url: string) => ({ url, methode: "GET", type: "document", documentPrincipal: true });
  assert.equal(requeteDemonstrationAutorisee(origine, nav(plan.adresse)), false);
  assert.equal(requeteDemonstrationAutorisee(origine, nav(plan.adresse), ORIGINES_GOOGLE), true);
  assert.equal(requeteDemonstrationAutorisee(origine, nav("https://consent.google.com/m?continue=x"), ORIGINES_GOOGLE), true);
  assert.equal(requeteDemonstrationAutorisee(origine, nav("https://www.korelio.com/koreliopri/tieAccueil.do"), ORIGINES_GOOGLE), true);
  assert.equal(requeteDemonstrationAutorisee(origine, nav("https://annonce.example/"), ORIGINES_GOOGLE), false);
  assert.match(priseEnMainParLeChemin(plan, "puis cliquez sur « Rendre la main »."), /^Korelio : Miya passe par une recherche Google\. Cliquez sur le résultat officiel korelio\.com \(pas une annonce\), connectez-vous, puis/);
});

test("consignes de l'IA : les sites réglés sont dits une fois ; aucun réglage, aucun texte", () => {
  const plan = planOuverture(accesSite, [korelio]) as PlanChemin;
  const texte = texteCheminsConnexion([plan]);
  assert.match(texte, /^Chemin de connexion \(réglage de l'équipe Miya\)/);
  assert.match(texte, /- Korelio : toujours par une recherche Google, puis le résultat officiel korelio\.com/);
  assert.equal(texteCheminsConnexion([]), "");
});

test("lecture des fiches : cartes des plateformes et mutuelles, fiches des verriers et autres sites ; échec = comme avant", async () => {
  const lignes = {
    cartes_catalogue: [
      { plateforme_id: PLATEFORME, mutuelle_id: null, reponses: { canal: "Sur son site (portail)", chemin_connexion: GOOGLE } },
      { plateforme_id: "p-sans", mutuelle_id: null, reponses: { canal: "x" } },
      { plateforme_id: null, mutuelle_id: "m1", reponses: { chemin_connexion: ACCUEIL } },
      { plateforme_id: "p-inconnue", mutuelle_id: null, reponses: { chemin_connexion: GOOGLE } },
    ],
    plateformes_tp: [{ id: PLATEFORME, nom: "Korelio" }, { id: "p-sans", nom: "Plateforme Exemple" }],
    mutuelles: [{ id: "m1", nom: "Mutuelle Exemple" }],
    fiches_norme: [{ id: "v1", genre: "verrier", nom: "Verrier Exemple", reponses: { chemin_connexion: ACCUEIL } }, { id: "s1", genre: "autre", nom: "Autre site", reponses: {} }],
  } as Record<string, unknown[]>;
  const lues: string[] = [];
  const db = (echec: Set<string> = new Set()) => ({
    from: (table: string) => {
      const r = echec.has(table) ? { data: null, error: { message: "absente" } } : { data: lignes[table] ?? [], error: null };
      const q = { select: (c: string) => { lues.push(`${table}:${c}`); return q; }, is: () => q, in: () => q, eq: () => q, then: (ok: (x: unknown) => unknown) => Promise.resolve(r).then(ok) };
      return q;
    },
  });
  const fiches = await chargerCheminsConnexion(db());
  assert.deepEqual(fiches, [
    { cle: `p:${PLATEFORME}`, nom: "Korelio", chemin: "google" },
    { cle: "p:p-sans", nom: "Plateforme Exemple", chemin: "adresse" },
    { cle: "m:m1", nom: "Mutuelle Exemple", chemin: "accueil" },
    { cle: "f:v1", nom: "Verrier Exemple", chemin: "accueil" },
    { cle: "f:s1", nom: "Autre site", chemin: "adresse" },
  ]);
  // Jamais les colonnes secrètes : seulement les réponses et les noms des fiches
  assert.ok(lues.every((l) => !/identifiant|mot_de_passe|consignes|cle\b/.test(l.split(":")[1])), lues.join(" | "));
  // Lecture en échec (champ ou table pas encore là) : rien de réglé, le robot fait comme avant
  assert.deepEqual(await chargerCheminsConnexion(db(new Set(["cartes_catalogue", "fiches_norme"]))), []);
  assert.deepEqual(await chargerCheminsConnexion({ from: () => { throw new Error("hors ligne"); } }), []);
  assert.deepEqual(fichesAvecChemin({ cartes: [], plateformes: [], mutuelles: [], fiches: [] }), []);
});

test("réglage vide : comportement inchangé pour le logiciel, la messagerie, les verriers et les autres plateformes", () => {
  // Carte Korelio sans la réponse (avant la migration) : aucun plan, aucun refus, aucun onglet retiré
  const fiches = fichesAvecChemin({ cartes: [{ plateforme_id: PLATEFORME, reponses: { canal: "x" } }], plateformes: [{ id: PLATEFORME, nom: "Korelio" }], mutuelles: [], fiches: [] });
  for (const s of [accesSite, accesNomme, logiciel, messagerie, autrePlateforme, verrier]) assert.equal(planOuverture(s, fiches), null, s.nom);
  assert.equal(refusSaisie({ pageUrl: "https://n-importe-ou.example/", plan: planOuverture(accesSite, fiches) }), null);
  assert.equal(refusEnregistrerAdresse(planOuverture(accesSite, fiches)), null);
  assert.equal(ongletPermis({ adresse: "https://www.korelio.com/x", plans: [], gardeParCetteMission: false, ouvertParLeChemin: false }), true);
  assert.equal(texteCheminsConnexion([]), "");
  // Korelio réglé : seuls ses accès changent
  const regle = fichesAvecChemin({ cartes: [{ plateforme_id: PLATEFORME, reponses: { chemin_connexion: GOOGLE } }], plateformes: [{ id: PLATEFORME, nom: "Korelio" }], mutuelles: [], fiches: [] });
  for (const s of [logiciel, messagerie, autrePlateforme, verrier]) assert.equal(planOuverture(s, regle), null, s.nom);
  assert.ok(planOuverture(accesSite, regle) && planOuverture(accesNomme, regle));
});

// ---------------------------------------------------------------------------
// La norme : migration, retour arrière, champ marqué « utilisé par Miya »
// ---------------------------------------------------------------------------
test("migration : champ « Chemin de connexion » pour les 4 genres, réponse Google fusionnée dans la carte de Korelio", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20270123_chemin_connexion.sql", import.meta.url), "utf8");
  assert.match(sql, /insert into public\.champs_norme \(genre, cle, nom, question, type, options, plusieurs, qui, facultatif, ordre, onglet\)/);
  assert.match(sql, /'chemin_connexion', 'Chemin de connexion', 'Comment Miya arrive-t-elle sur la page de connexion \?', 'choix',/);
  assert.match(sql, /array\['Ouvrir l''adresse enregistrée', 'Passer par une recherche Google', 'Passer par la page d''accueil du site'\], false, 'tous', true,/);
  assert.match(sql, /values \('plateforme', \d+\), \('mutuelle', \d+\), \('verrier', \d+\), \('autre', \d+\)/);
  assert.match(sql, /cle = 'chemin_optique'\), 'Connexion'\)/);
  assert.match(sql, /where not exists \(select 1 from public\.champs_norme where genre = g\.genre and cle = 'chemin_connexion'\)/);
  // Carte de Korelio : fusion (||), seulement si vide, confirmée
  assert.match(sql, /reponses = coalesce\(reponses, '\{\}'::jsonb\) \|\| jsonb_build_object\('chemin_connexion', 'Passer par une recherche Google'\)/);
  assert.match(sql, /where plateforme_id = '8f039bd8-4860-4887-8a08-fde4604f47d3' and coalesce\(reponses->>'chemin_connexion', ''\) = ''/);
  assert.match(sql, /array_append\(confirmes, 'chemin_connexion'\)/);
  // Ajouts seulement : aucune suppression ni remplacement des réponses existantes
  assert.doesNotMatch(sql, /\bdelete\b|\bdrop\b|\btruncate\b|reponses = jsonb_build_object/i);
  // Les libellés sont exactement ceux que le robot reconnaît
  for (const libelle of Object.values(CHOIX_CHEMIN_CONNEXION)) assert.ok(sql.includes(libelle.replace(/'/g, "''")), libelle);
  const retour = readFileSync(new URL("../supabase/rollback/20270123_chemin_connexion_down.sql", import.meta.url), "utf8");
  assert.match(retour, /delete from public\.champs_norme where cle = 'chemin_connexion'/);
  assert.match(retour, /reponses = reponses - 'chemin_connexion', confirmes = array_remove\(confirmes, 'chemin_connexion'\)/);
  assert.match(retour, /and reponses->>'chemin_connexion' = 'Passer par une recherche Google'/);
  // La norme : le champ est marqué « utilisé par le vrai Miya » (pas supprimable)
  const tableau = readFileSync(new URL("../app/espace/admin/former/TableauNorme.tsx", import.meta.url), "utf8");
  assert.match(tableau, /const UTILISES = \[[^\]]*"chemin_connexion"[^\]]*\];/);
});

// ---------------------------------------------------------------------------
// Code du robot : jamais l'adresse enregistrée pour un site réglé, aux endroits où le robot ouvre un site
// ---------------------------------------------------------------------------
const robot = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
const entre = (debut: string, fin: string) => {
  const i = robot.indexOf(debut);
  assert.ok(i >= 0, `introuvable : ${debut}`);
  const j = robot.indexOf(fin, i + debut.length);
  assert.ok(j > i, `introuvable : ${fin}`);
  return robot.slice(i, j);
};

test("code du robot : chemins lus avec les sites de la mission, un seul endroit ouvre la recherche Google ou l'accueil", () => {
  assert.match(robot, /const fichesChemin: FicheChemin\[\] = await chargerCheminsConnexion\(db\);/);
  assert.match(robot, /s \? planOuverture\(s, fichesChemin, reglePortail\) : null;/);
  assert.match(robot, /const planPrincipal = planDe\(acces\);/);
  const suivre = entre("const suivreLeChemin = async", "let consigneCheminDebut");
  assert.match(suivre, /ongletsDuChemin\.add\(page\);\s*journal\.push\(\{ t: new Date\(\)\.toISOString\(\), texte: plan\.journal \}\);\s*await page\.goto\(plan\.adresse, \{ waitUntil: "domcontentloaded" \}\);/);
  // Toutes les ouvertures du site principal par son adresse sont des branches « sans chemin réglé »
  assert.equal(robot.split("await page.goto(acces.url").length - 1, 4);
  // Reprise : écran rouvert par le chemin ; départ : idem ; la consigne est dite à l'IA
  const reprise = entre("} else if (repriseDeSaMission) {", "ongletDuSitePrincipal(");
  assert.match(reprise, /await ongletNeufSiOccupe\(\);\s*(\/\/[^\n]*\n\s*)*if \(planPrincipal\) await suivreLeChemin\(acces, planPrincipal\);\s*else await page\.goto\(acces\.url/);
  assert.match(reprise, /if \(planPrincipal\) consigneCheminDebut = `\$\{planPrincipal\.consigne\}\\n\\n`;/);
  const depart = entre("const ongletRepris = ongletDuSitePrincipal(", "travailleDans(page);\n      await attendreStabilisationPage(page, 15_000);");
  assert.match(depart, /await ongletNeufSiOccupe\(\);\s*if \(planPrincipal\) \{\s*await suivreLeChemin\(acces, planPrincipal\);\s*consigneCheminDebut = `\$\{planPrincipal\.consigne\}\\n\\n`;\s*\} else await page\.goto\(acces\.url/);
  assert.match(robot, /consigneCheminDebut \+ phraseOngletDebut \+\s*"Commence par une capture d'écran/);
  // Jamais un onglet déjà ouvert sur ce site (sauf gardé pour sa reprise / ouvert par le chemin), au départ et à la reprise
  assert.match(robot, /const ouvertsAuDebut = contexte\.pages\(\)\.filter\(\(p\) => !p\.isClosed\(\) && ongletLibreDesChemins\(p\)\);/);
  assert.match(robot, /gardeParCetteMission: memoireOnglets\.gardePar\(p\) === m\.id, ouvertParLeChemin: ongletsDuChemin\.has\(p\)/);
  // Parcours fictif (site fictif de recette) : inchangé
  assert.match(robot, /travailleDans\(page\);\s*await page\.goto\(acces\.url, \{ waitUntil: "domcontentloaded" \}\);\s*await diffuser\(\);\s*return navigateurProcedure/);
});

test("code du robot : ouvrir_site, entraînements et rejeu passent par le chemin réglé", () => {
  const ouvrir = entre("const ouvrirSite = async", "const repondreSurLeSite = async");
  assert.match(ouvrir, /const planCible = planDe\(cible\);/);
  assert.match(ouvrir, /ouverts: contexte\.pages\(\)\.filter\(\(p\) => !p\.isClosed\(\) && ongletLibreDesChemins\(p\)\)/);
  assert.match(ouvrir, /if \(planCible\) \{ cheminSuivi = planCible; await suivreLeChemin\(cible, planCible\); \}\s*else await page\.goto\(cible\.url/);
  assert.match(ouvrir, /\} else if \(planCible\) \{\s*cheminSuivi = planCible;\s*await suivreLeChemin\(cible, planCible\);\s*\} else \{\s*await page\.goto\(cible\.url/);
  assert.equal(ouvrir.split("page.goto(cible.url").length - 1, 2);
  assert.match(ouvrir, /\$\{cheminSuivi \? `\$\{cheminSuivi\.consigne\}\\n` : ""\}Consignes pour ce site/);
  // Le portail qui n'accepte pas les robots est refusé avant toute ouverture
  assert.ok(ouvrir.indexOf('if (ouverture.action === "refuser")') < ouvrir.indexOf("const planCible = planDe(cible);"));
  // Entraînements : jamais l'adresse du site pour un site réglé
  const entrainement = entre("const ouvrirPourEntrainement = async", "const suivreOnglets = async");
  assert.match(entrainement, /if \(plan\) \{\s*await ongletNeufSiOccupe\(\);\s*await suivreLeChemin\(acces, plan\);\s*return;\s*\}/);
  assert.ok(entrainement.indexOf("if (plan) {") < entrainement.indexOf("if (choix.charger) await page.goto(adresse"));
  assert.match(robot, /\}\), adresseMontree, planPrincipal\);/);
  const essai = entre("if (donnees.entrainement_progressif) {", "const bilan = await executerEssaiProgressifSansIA(");
  assert.match(essai, /if \(planPrincipal\?\.chemin === "google"\) originesMagasin\.push\(\.\.\.ORIGINES_GOOGLE\);/);
  assert.match(essai, /if \(planPrincipal\) \{\s*(\/\/[^\n]*\n\s*)*await ouvrirPourEntrainement\(\{ action: "nouvel_onglet", charger: true \}, acces\.url, planPrincipal\);[\s\S]*?await priseEnMain\(priseEnMainParLeChemin\(planPrincipal,[\s\S]*?\} else if \(planExistant\) \{/);
  const rejeu = entre("if (donnees.entrainement_rejeu) {", "if (donnees.entrainement_progressif) {");
  assert.match(rejeu, /\}, planPrincipal\?\.chemin === "google" \? ORIGINES_GOOGLE : \[\]\) \? route\.continue\(\) : route\.abort\(\);/);
  assert.match(rejeu, /if \(planPrincipal\) \{\s*await ongletNeufSiOccupe\(\);\s*await suivreLeChemin\(acces, planPrincipal\);[\s\S]*?if \(!mainRendue \|\| arrete\) return \{[\s\S]*?\}\s*(\/\/[^\n]*\n\s*)*travailleDans\(page\);\s*await page\.goto\(plan\.session\.origine/);
  const demo = entre("if (cibleOuverture) {\n        const originesMagasin", "const ouvertsAuDebut = ");
  assert.match(demo, /if \(planPrincipal\?\.chemin === "google"\) originesMagasin\.push\(\.\.\.ORIGINES_GOOGLE\);/);
});

test("code du robot : saisie du compte, enregistrer_adresse_site et ouvrir_url gardés ; sécurité du site inchangée", () => {
  // Saisie : vérifiée avant chaque action (écran et outils), pour saisir_identifiant / saisir_mot_de_passe et l'identifiant tapé
  assert.equal(robot.split("const saisieHorsSite = refusSaisieDuCompte(a.name, a.input as Record<string, unknown>);").length - 1, 2);
  const verif = entre("const refusSaisieDuCompte = ", "\n  };\n");
  assert.match(verif, /outil === "saisir_identifiant" \|\| outil === "saisir_mot_de_passe"\) return refusSaisie\(\{ pageUrl: page\.url\(\), plan: planDe\(compteDe\(input\.compte\)\) \}\)/);
  assert.match(verif, /outil === "type" \? String\(input\.text \?\? ""\) : outil === "remplir" \? String\(input\.texte \?\? ""\)/);
  // Avant le switch des outils, après le refus du portail qui n'accepte pas les robots
  const outils = entre("const portailInterdit = actionSurPortailSansRobot({ reglePortail, outil: a.name, site, pageUrl: page.url() });\n        if (portailInterdit) {", "switch (a.name) {");
  assert.match(outils, /const saisieHorsSite = refusSaisieDuCompte/);
  const enregistrer = entre('case "enregistrer_adresse_site": {', "case \"saisir_identifiant\": {");
  assert.match(enregistrer, /^case "enregistrer_adresse_site": \{\s*(\/\/[^\n]*\n\s*)*const garderAdresse = refusEnregistrerAdresse\(planDe\(site\)\);\s*if \(garderAdresse\) \{ texte = garderAdresse; break; \}/);
  assert.ok(enregistrer.indexOf("garderAdresse") < enregistrer.indexOf('db.from("acces").update('));
  const url = entre('case "ouvrir_url": {', 'case "ouvrir_site": {');
  assert.match(url, /const horsChemin = refusOuvrirUrl\(\{ url, pageUrl: page\.url\(\), plans: plansDesSites\(\) \}\);/);
  assert.match(url, /else if \(horsChemin\) \{ texte = horsChemin; erreur = true; \}\s*else await page\.goto\(url/);
  // Consignes de l'IA
  assert.match(robot, /\$\{cheminsConnexion \? `\$\{cheminsConnexion\}\\n` : ""\}\$\{texteAutresSites\(/);
  // Sécurité du site : rien ne masque l'automatisation, aucun CAPTCHA résolu (l'IA passe la main)
  for (const interdit of [/navigator\.webdriver/, /userAgent/i, /user-agent/i, /AutomationControlled/, /stealth/i, /addInitScript/, /disable-blink-features/, /captcha.{0,40}(r[ée]sou|solve)/i]) {
    assert.doesNotMatch(robot, interdit, String(interdit));
  }
  const lib = readFileSync(new URL("../lib/robot-chemin-connexion.ts", import.meta.url), "utf8");
  assert.doesNotMatch(lib, /navigator\.webdriver|userAgent|stealth|addInitScript/i);
  assert.match(robot, /name: "besoin_humain",\s*description: "À utiliser si un humain est indispensable : code de double authentification \(SMS\), captcha/);
});
