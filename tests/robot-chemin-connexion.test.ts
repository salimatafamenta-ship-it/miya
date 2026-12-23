import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  adresseAccueil, adresseRechercheGoogle, chargerCheminsConnexion, CHOIX_CHEMIN_CONNEXION, cheminDeLaReponse, domaineDuCatalogue, domaineEnregistrable,
  estAdresseGoogle, estIdentifiant, ficheDuSite, fichesAvecChemin, HEBERGEURS_PARTAGES, ongletPermis, ongletsDeCheminAFermer, ORIGINES_GOOGLE,
  planOuverture, priseEnMainParLeChemin, REFUS_SAISIE_HORS_SITE, refusEnregistrerAdresse, refusOnglet, refusOuvrirUrl, refusSaisie, refusSaisieDuCompte,
  surLeSiteDuPlan, surUnSiteConnu, texteCheminsConnexion, type CompteSaisie, type FicheChemin, type PlanChemin,
} from "../lib/robot-chemin-connexion";
import { PLATEFORMES_PREREMPLIES } from "../lib/mutuelles-preremplissage";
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
  assert.deepEqual(plan.domaines, ["korelio.com"]);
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
  // Identifiant tapé à la main : le texte entier, jamais un texte qui le contient
  assert.equal(estIdentifiant("magasin-123", "MAGASIN-123"), true);
  assert.equal(estIdentifiant(" magasin-123\n", "magasin-123"), true);
  assert.equal(estIdentifiant(" x magasin-123 ", "magasin-123"), false);
  assert.equal(estIdentifiant("FINESS 750012345", "750012345"), false);
  assert.equal(estIdentifiant("845213", "4521"), false);
  assert.equal(estIdentifiant("Korelio", "magasin-123"), false);
  assert.equal(estIdentifiant("ab", "ab"), false);
  assert.equal(estIdentifiant("texte", ""), false);
});

// ---------------------------------------------------------------------------
// Domaines officiels : connexion unique et hébergeurs partagés (catalogue commun : colonnes url et domaines)
// ---------------------------------------------------------------------------
const catalogue = (nom: string) => {
  const e = PLATEFORMES_PREREMPLIES.find((x) => x.nom === nom);
  assert.ok(e, nom);
  return e;
};
const ficheDuCatalogue = (nom: string, reponse = GOOGLE) => fichesAvecChemin({
  cartes: [{ plateforme_id: `p-${nom}`, reponses: { chemin_connexion: reponse } }],
  plateformes: [{ id: `p-${nom}`, nom, url: catalogue(nom).url, domaines: catalogue(nom).domaines }], mutuelles: [], fiches: [],
});

test("hébergeur partagé ou connexion unique : le site est l'hôte complet, jamais le domaine commun", () => {
  assert.equal(domaineEnregistrable("https://viamedisb2c.b2clogin.com/viamedisb2c.onmicrosoft.com/oauth2/v2.0/authorize"), "viamedisb2c.b2clogin.com");
  assert.equal(domaineEnregistrable("https://piege.b2clogin.com/x"), "piege.b2clogin.com");
  assert.notEqual(domaineEnregistrable("https://evil.my.site.com/"), domaineEnregistrable("https://exemple.my.site.com/"));
  assert.equal(domaineEnregistrable("https://bucket.s3.eu-west-3.amazonaws.com/x"), "bucket.s3.eu-west-3.amazonaws.com");
  assert.equal(domaineEnregistrable("https://exemple.github.io/"), "exemple.github.io");
  // Les autres adresses : inchangées
  assert.equal(domaineEnregistrable("https://www.viamedis.net/ViamedisNet/page/accueil/index"), "viamedis.net");
  for (const h of HEBERGEURS_PARTAGES) assert.equal(h, h.toLowerCase());
  // Domaines lus au catalogue : propres, jamais trop larges
  assert.equal(domaineDuCatalogue(" ViamedisB2C.b2clogin.com "), "viamedisb2c.b2clogin.com");
  assert.equal(domaineDuCatalogue("https://www.exemple.fr/connexion?x=1"), "exemple.fr");
  assert.equal(domaineDuCatalogue("*.exemple.fr"), "exemple.fr");
  for (const large of ["b2clogin.com", "my.site.com", "fr", "co.uk", "gouv.fr", "google.com", "www.google.fr", "mail.google.com", "", "pas un domaine", null, 3]) {
    assert.equal(domaineDuCatalogue(large), "", String(large));
  }
});

test("connexion unique au catalogue : la vraie page de connexion est sur le site officiel, une page piège non", () => {
  const fiches = ficheDuCatalogue("Viamedis");
  assert.deepEqual(fiches[0].domaines, ["viamedis.net", "viamedispro.com", "viamedisb2c.b2clogin.com"]);
  const site = { id: "v", nom: "Viamedis", type: "portail_mutuelle", url: catalogue("Viamedis").url };
  const plan = planOuverture(site, fiches) as PlanChemin;
  assert.equal(plan.domaine, "viamedis.net");
  assert.deepEqual(plan.domaines, ["viamedis.net", "viamedispro.com", "viamedisb2c.b2clogin.com"]);
  assert.ok(plan.consigne.includes("Clique sur le résultat officiel viamedis.net (jamais une annonce"));
  assert.ok(plan.consigne.includes("ne se saisit que sur viamedis.net ou viamedispro.com ou viamedisb2c.b2clogin.com"));
  const b2c = "https://viamedisb2c.b2clogin.com/viamedisb2c.onmicrosoft.com/b2c_1_signin/oauth2/v2.0/authorize?client_id=x";
  assert.equal(refusSaisie({ pageUrl: b2c, plan }), null);
  assert.equal(refusSaisie({ pageUrl: "https://www.viamedis.net/ViamedisNet/page/accueil/index", plan }), null);
  for (const piege of ["https://piege.b2clogin.com/x/oauth2/authorize", "https://viamedisb2c.b2clogin.com.piege.example/", "https://b2clogin.com/", "https://viamedis.net.annonce.example/"]) {
    const refus = refusSaisie({ pageUrl: piege, plan });
    assert.ok(refus?.startsWith(REFUS_SAISIE_HORS_SITE), piege);
    assert.ok(refus?.includes("connexion aussi sur viamedispro.com, viamedisb2c.b2clogin.com"), piege);
  }
  // Adresse enregistrée sur la page de connexion unique : jamais « b2clogin.com » entier ; le résultat à cliquer est le
  // domaine de l'organisme au catalogue
  const surB2c = planOuverture({ ...site, url: b2c }, fiches) as PlanChemin;
  assert.equal(surB2c.domaine, "viamedis.net");
  assert.ok(surB2c.domaines.includes("viamedisb2c.b2clogin.com") && !surB2c.domaines.includes("b2clogin.com"));
  assert.equal(refusSaisie({ pageUrl: b2c, plan: surB2c }), null);
  assert.ok(refusSaisie({ pageUrl: "https://piege.b2clogin.com/x/oauth2/authorize", plan: surB2c })?.startsWith(REFUS_SAISIE_HORS_SITE));
  // Sans le catalogue : l'hôte complet de l'adresse enregistrée, jamais le domaine commun
  const seul = planOuverture({ ...site, url: b2c }, [{ cle: "p:v", nom: "Viamedis", chemin: "google" }]) as PlanChemin;
  assert.deepEqual(seul.domaines, ["viamedisb2c.b2clogin.com"]);
  assert.equal(surLeSiteDuPlan("https://piege.b2clogin.com/", seul), false);
  assert.equal(surLeSiteDuPlan(b2c, seul), true);
  // Oxantis : même forme au catalogue
  const ox = planOuverture({ nom: "Oxantis", url: catalogue("Oxantis").url, type: "portail_mutuelle" }, ficheDuCatalogue("Oxantis")) as PlanChemin;
  assert.equal(refusSaisie({ pageUrl: "https://oxantisb2c.b2clogin.com/oxantisb2c.onmicrosoft.com/oauth2/v2.0/authorize", plan: ox }), null);
  assert.ok(refusSaisie({ pageUrl: "https://viamedisb2c.b2clogin.com/", plan: ox })?.startsWith(REFUS_SAISIE_HORS_SITE));
  // ouvrir_url et onglets suivent les mêmes domaines
  assert.match(refusOuvrirUrl({ url: b2c, pageUrl: "https://www.google.fr/search?q=Viamedis", plans: [plan] }) ?? "", /^Refusé : pour Viamedis/);
  assert.equal(refusOuvrirUrl({ url: b2c, pageUrl: "https://www.viamedis.net/", plans: [plan] }), null);
  assert.equal(ongletPermis({ adresse: b2c, plans: [plan], gardeParCetteMission: false, ouvertParLeChemin: false }), false);
  // Consignes de l'IA : la page de connexion unique est dite (ce n'est pas un piège)
  assert.match(texteCheminsConnexion([plan]), /- Viamedis : toujours par une recherche Google, puis le résultat officiel viamedis\.net \(jamais une annonce, jamais un autre domaine\)\. Sa connexion peut aussi se faire sur viamedispro\.com, viamedisb2c\.b2clogin\.com\./);
});

// ---------------------------------------------------------------------------
// Identifiant tapé (type, remplir) : refusé seulement hors des sites connus du magasin ; saisir_* : le compte visé
// ---------------------------------------------------------------------------
type Compte = CompteSaisie & { id: string };
const fichesMagasin = (): FicheChemin[] => [korelio, { cle: "p:autre", nom: "Plateforme Exemple", chemin: "adresse" }];
const comptesMagasin = (idKorelio = "750012345"): Compte[] => [
  { ...logiciel, identifiant: "MAGASIN-EXEMPLE" },
  { ...accesNomme, identifiant: idKorelio },
  { ...autrePlateforme, identifiant: "contact@magasin-exemple.fr" },
  { ...messagerie, identifiant: "contact@magasin-exemple.fr" },
];
const controle = (outil: string, input: Record<string, unknown>, pageUrl: string, e: { comptes?: Compte[]; vise?: Compte | null; sites?: { url: string }[] } = {}) => {
  const comptes = e.comptes ?? comptesMagasin();
  return refusSaisieDuCompte<Compte>({
    outil, input, pageUrl, compteVise: () => e.vise === undefined ? comptes[1] : e.vise, comptes,
    sitesConnus: e.sites ?? comptes, planDe: (c) => (c ? planOuverture(c, fichesMagasin()) : null),
  });
};

test("identifiant d'un site réglé tapé sur le logiciel, la messagerie ou une autre plateforme : jamais refusé (comme avant)", () => {
  const LOGICIEL = "https://login.logiciel-exemple.com/client/12";
  // Le FINESS du magasin (= identifiant du site réglé) tapé dans la fiche client du logiciel
  assert.equal(controle("type", { text: "750012345" }, LOGICIEL), null);
  assert.equal(controle("remplir", { ref: "e3", texte: "750012345" }, LOGICIEL), null);
  // Dans une phrase, sur une autre plateforme (non réglée)
  assert.equal(controle("remplir", { ref: "e4", texte: "FINESS 750012345" }, "https://pro.plateforme-exemple.fr/pec"), null);
  assert.equal(controle("type", { text: "750012345" }, "https://pro.plateforme-exemple.fr/pec"), null);
  // Identifiant court contenu dans une référence : aucun refus, même hors des sites connus
  const courts = comptesMagasin("4521");
  assert.equal(controle("type", { text: "845213" }, LOGICIEL, { comptes: courts }), null);
  assert.equal(controle("type", { text: "845213" }, "https://inconnu.example/", { comptes: courts }), null);
  // Messagerie : l'adresse du magasin (identifiant du site réglé) tapée dans un message
  const parMail = comptesMagasin("contact@magasin-exemple.fr");
  const seulRegle = parMail.filter((c) => c.id !== "p2" && c.id !== "g").map((c) => c.id === "a2" ? c : { ...c, identifiant: "autre" });
  assert.equal(controle("type", { text: "contact@magasin-exemple.fr" }, "https://mail.google.com/mail/u/0/#inbox?compose=new",
    { comptes: seulRegle, sites: [...seulRegle, messagerie] }), null);
  assert.equal(controle("type", { text: "contact@magasin-exemple.fr" }, "https://mail.google.com/mail/u/0/",
    { comptes: seulRegle, sites: [...seulRegle, { url: "https://gmail.com" }] }), null);
  // Identifiant partagé avec un compte sans chemin réglé : on ne sait pas où il sert, rien ne change
  assert.equal(controle("type", { text: "contact@magasin-exemple.fr" }, "https://sso.inconnu.example/", { comptes: parMail }), null);
  // Sur le site officiel : permis
  assert.equal(controle("type", { text: "750012345" }, "https://www.korelio.com/koreliopri/login"), null);
  // Autres actions : jamais contrôlées
  for (const outil of ["cliquer", "key", "left_click", "choisir"]) assert.equal(controle(outil, { text: "750012345", texte: "750012345" }, "https://annonce.example/"), null, outil);
});

test("identifiant d'un site réglé tapé sur une page inconnue (annonce, recherche) : refusé, rien n'est saisi", () => {
  for (const page of ["https://korelio-connexion.example/login", "https://www.google.fr/search?q=Korelio", "https://piege.b2clogin.com/x"]) {
    const refus = controle("type", { text: " 750012345\n" }, page);
    assert.ok(refus?.startsWith(REFUS_SAISIE_HORS_SITE), page);
    assert.ok(refus?.includes("korelio.com"), page);
    assert.ok(controle("remplir", { ref: "e1", texte: "750012345" }, page)?.startsWith(REFUS_SAISIE_HORS_SITE), page);
  }
  // Un site « à trouver » (adresse = recherche Google) ne fait pas de la recherche une page connue
  const aTrouver = { url: "https://www.google.fr/search?q=Mutuelle+Exemple" };
  assert.ok(controle("type", { text: "750012345" }, "https://www.google.fr/search?q=Korelio", { sites: [...comptesMagasin(), aTrouver] })?.startsWith(REFUS_SAISIE_HORS_SITE));
  assert.equal(surUnSiteConnu("https://www.google.fr/search?q=x", [aTrouver]), false);
  assert.equal(surUnSiteConnu("https://mail.google.com/mail/u/0/", [{ url: "https://gmail.com/" }]), true);
  assert.equal(surUnSiteConnu("https://www.google.com/", [messagerie]), false);
  assert.equal(surUnSiteConnu("https://app.logiciel-exemple.com/x", [logiciel]), true);
  assert.equal(surUnSiteConnu("https://piege.b2clogin.com/", [{ url: "https://viamedisb2c.b2clogin.com/x" }]), false);
  assert.equal(surUnSiteConnu("about:blank", [logiciel]), false);
});

test("saisir_identifiant / saisir_mot_de_passe : le compte visé, sur son site officiel seulement ; site sans chemin : comme avant", () => {
  const comptes = comptesMagasin();
  for (const outil of ["saisir_identifiant", "saisir_mot_de_passe"]) {
    assert.ok(controle(outil, {}, "https://korelio-connexion.example/login", { vise: comptes[1] })?.startsWith(REFUS_SAISIE_HORS_SITE), outil);
    assert.equal(controle(outil, {}, "https://www.korelio.com/koreliopri/login", { vise: comptes[1] }), null, outil);
    // Compte du logiciel ou d'une plateforme non réglée : aucune vérification ajoutée, où que soit la page
    assert.equal(controle(outil, { compte: "interface 1" }, "https://sso.autre.example/", { vise: comptes[0] }), null, outil);
    assert.equal(controle(outil, {}, "https://sso.autre.example/", { vise: comptes[2] }), null, outil);
    assert.equal(controle(outil, { compte: "inconnu" }, "https://sso.autre.example/", { vise: null }), null, outil);
  }
  // Le nom du compte demandé est passé au robot tel quel
  const vus: unknown[] = [];
  refusSaisieDuCompte<Compte>({ outil: "saisir_identifiant", input: { compte: "KORELIO" }, pageUrl: "https://www.korelio.com/", compteVise: (n) => { vus.push(n); return comptes[1]; },
    comptes, sitesConnus: comptes, planDe: () => null });
  assert.deepEqual(vus, ["KORELIO"]);
});

test("onglets : passer sur un onglet déjà ouvert sur un site réglé est refusé ; anciens onglets des chemins refermés", () => {
  const plan = planOuverture(accesSite, [korelio]) as PlanChemin;
  const ancien = "https://www.korelio.com/koreliopri/demande/42";
  assert.match(refusOnglet({ adresse: ancien, plans: [plan], gardeParCetteMission: false, ouvertParLeChemin: false }) ?? "",
    /^Refusé : cet onglet korelio\.com était déjà ouvert avant cette mission[\s\S]*Pour Korelio, Miya passe par la recherche Google : utilise ouvrir_site \(« Korelio »\)\.$/);
  assert.equal(refusOnglet({ adresse: ancien, plans: [plan], gardeParCetteMission: true, ouvertParLeChemin: false }), null);
  assert.equal(refusOnglet({ adresse: ancien, plans: [plan], gardeParCetteMission: false, ouvertParLeChemin: true }), null);
  assert.equal(refusOnglet({ adresse: "https://app.logiciel-exemple.com/", plans: [plan], gardeParCetteMission: false, ouvertParLeChemin: false }), null);
  assert.equal(refusOnglet({ adresse: ancien, plans: [], gardeParCetteMission: false, ouvertParLeChemin: false }), null);
  // Anciens onglets des chemins : refermés, sauf l'actuel, ceux de cette exécution, les gardés, le logiciel, les autres
  const o = { actuel: "actuel", hier: "hier", avantHier: "avantHier", garde: "garde", logiciel: "logiciel", opticien: "opticien", recent: "recent" };
  const parUnChemin = new Set([o.actuel, o.hier, o.avantHier, o.garde, o.logiciel, o.recent]);
  const fermer = ongletsDeCheminAFermer({
    ouverts: Object.values(o), actuel: o.actuel, parUnChemin: (x) => parUnChemin.has(x), deCetteExecution: (x) => x === o.recent || x === o.actuel,
    garde: (x) => x === o.garde, logiciel: (x) => x === o.logiciel,
  });
  assert.deepEqual(fermer, [o.hier, o.avantHier]);
  // Jamais tous les onglets
  assert.deepEqual(ongletsDeCheminAFermer({ ouverts: ["a"], actuel: null, parUnChemin: () => true, deCetteExecution: () => false, garde: () => false, logiciel: () => false }), []);
  // Dix missions d'affilée sur le site réglé : un seul ancien onglet reste (le dernier écran de la mission d'avant)
  const chrome: string[] = ["logiciel"];
  const chemins = new Set<string>();
  for (let i = 1; i <= 10; i++) {
    const nouvel = `mission-${i}`;
    chrome.push(nouvel); chemins.add(nouvel);
    for (const x of ongletsDeCheminAFermer({ ouverts: chrome, actuel: nouvel, parUnChemin: (p) => chemins.has(p), deCetteExecution: (p) => p === nouvel,
      garde: () => false, logiciel: (p) => p === "logiciel" })) chrome.splice(chrome.indexOf(x), 1);
  }
  assert.deepEqual(chrome, ["logiciel", "mission-10"]);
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
  // echec : tables illisibles ; sansDomaines : colonnes url / domaines illisibles (repli sur les noms)
  const db = (echec: Set<string> = new Set(), sansDomaines = false) => ({
    from: (table: string) => {
      let colonnes = "";
      // Seulement les colonnes demandées, comme la base
      const garder = (l: unknown) => Object.fromEntries(Object.entries(l as object).filter(([k]) => colonnes.split(",").map((c) => c.trim()).includes(k)));
      const r = () => echec.has(table) || (sansDomaines && /domaines/.test(colonnes)) ? { data: null, error: { message: "absente" } } : { data: (lignes[table] ?? []).map(garder), error: null };
      const q = { select: (c: string) => { colonnes = c; lues.push(`${table}:${c}`); return q; }, is: () => q, in: () => q, eq: () => q, then: (ok: (x: unknown) => unknown) => Promise.resolve(r()).then(ok) };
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
  // Jamais les colonnes secrètes : seulement les réponses, les noms et les adresses publiques des fiches
  assert.ok(lues.every((l) => !/identifiant|mot_de_passe|consignes|cle\b/.test(l.split(":")[1])), lues.join(" | "));
  assert.ok(lues.includes("plateformes_tp:id, nom, url, domaines") && lues.includes("mutuelles:id, nom, url, domaines"), lues.join(" | "));
  // Adresses officielles au catalogue : gardées avec la fiche
  lignes.plateformes_tp = [{ id: PLATEFORME, nom: "Korelio", url: "https://www.korelio.com/koreliopri/tieAccueil.do", domaines: ["korelio.com", "b2clogin.com", "connexion.korelio-sso.example"] }];
  assert.deepEqual((await chargerCheminsConnexion(db()))[0], { cle: `p:${PLATEFORME}`, nom: "Korelio", chemin: "google", domaines: ["korelio.com", "connexion.korelio-sso.example"] });
  // Colonnes d'adresse illisibles : les noms seuls, le chemin reste réglé
  lues.length = 0;
  assert.deepEqual((await chargerCheminsConnexion(db(new Set(), true)))[0], { cle: `p:${PLATEFORME}`, nom: "Korelio", chemin: "google" });
  assert.ok(lues.includes("plateformes_tp:id, nom"), lues.join(" | "));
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
  assert.match(suivre, /ongletsDuChemin\.add\(page\);\s*ongletsOuvertsParUnChemin\.add\(page\);\s*journal\.push\(\{ t: new Date\(\)\.toISOString\(\), texte: plan\.journal \}\);/);
  assert.match(suivre, /await page\.goto\(plan\.adresse, \{ waitUntil: "domcontentloaded" \}\);/);
  // Anciens onglets des chemins (missions précédentes) refermés avant d'ouvrir le nouveau : jamais l'actuel, ceux de cette
  // exécution, les gardés pour une reprise, le logiciel
  assert.match(suivre, /const anciens = ongletsDeCheminAFermer\(\{\s*ouverts: contexte\.pages\(\)\.filter\(\(p\) => !p\.isClosed\(\)\), actuel: page, parUnChemin: \(p\) => ongletsOuvertsParUnChemin\.has\(p\),\s*deCetteExecution: \(p\) => ongletsDuChemin\.has\(p\) \|\| ouvertsPendantLaMission\.has\(p\), garde: \(p\) => !!memoireOnglets\.gardePar\(p\),\s*logiciel: \(p\) => estLogicielDuMagasin\(p\.url\(\)\),\s*\}\);\s*for \(const p of anciens\) await p\.close\(\)/);
  assert.ok(suivre.indexOf("for (const p of anciens)") < suivre.indexOf("await page.goto(plan.adresse"));
  assert.match(robot, /^const ongletsOuvertsParUnChemin = new WeakSet<Page>\(\);$/m);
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
  assert.match(robot, /gardeParCetteMission: memoireOnglets\.gardePar\(p\) === m\.id,\s*ouvertParLeChemin: ongletsDuChemin\.has\(p\) \|\| ouvertsPendantLaMission\.has\(p\),/);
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
  // « Montrez-moi » : la consigne à l'opticien dit de cliquer d'abord sur le résultat officiel et de se connecter
  const montrer = entre("if (m.type === \"apprentissage\" && donnees.entrainement) {", "const recherche = demonstrationHttp.recherche;");
  assert.match(montrer, /await priseEnMain\(planPrincipal \? priseEnMainParLeChemin\(planPrincipal, `puis \$\{montrer\.charAt\(0\)\.toLowerCase\(\)\}\$\{montrer\.slice\(1\)\}`\) : montrer,/);
});

test("code du robot : saisie du compte, enregistrer_adresse_site et ouvrir_url gardés ; sécurité du site inchangée", () => {
  // Saisie : vérifiée avant chaque action (écran et outils), pour saisir_identifiant / saisir_mot_de_passe et l'identifiant tapé
  assert.equal(robot.split("const saisieHorsSite = refusSaisieHorsSite(a.name, a.input as Record<string, unknown>);").length - 1, 2);
  // Le robot appelle la fonction testée ci-dessus (lib) avec le compte qu'il saisirait et tous les sites connus du magasin
  const verif = entre("const refusSaisieHorsSite = ", "});\n");
  assert.match(verif, /=> refusSaisieDuCompte\(\{\s*outil, input, pageUrl: page\.url\(\), compteVise: compteDe, comptes, sitesConnus: \[\.\.\.sites, \.\.\.\(tous \?\? \[\]\)\], planDe,\s*$/);
  assert.doesNotMatch(robot, /contientIdentifiant|refusSaisie\(\{/);
  // Avant le switch des outils, après le refus du portail qui n'accepte pas les robots
  const outils = entre("const portailInterdit = actionSurPortailSansRobot({ reglePortail, outil: a.name, site, pageUrl: page.url() });\n        if (portailInterdit) {", "switch (a.name) {");
  assert.match(outils, /const saisieHorsSite = refusSaisieHorsSite/);
  // Outil onglets (« aller ») et raccourcis : jamais sur un onglet déjà ouvert sur un site réglé
  const onglets = entre('case "onglets": {', 'if (action === "fermer") {');
  assert.match(onglets, /const horsChemin = action === "aller" && cible !== page \? refusOngletDesChemins\(cible\) : null;\s*if \(horsChemin\) \{ texte = horsChemin; erreur = true; break; \}\s*if \(action === "aller"\) \{/);
  const raccourci = entre("const raccourciOnglet = async", "const avantAction = async");
  assert.match(raccourci, /const horsChemin = ouverts\[i\] !== page \? refusOngletDesChemins\(ouverts\[i\]\) : null;\s*if \(horsChemin\) return/);
  assert.ok(raccourci.indexOf("if (horsChemin) return") < raccourci.indexOf("await allerSurOnglet(ouverts[i])"));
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
