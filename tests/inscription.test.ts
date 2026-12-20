import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTONOMIE, OPERATIONS, autonomieMagasin, consignesAutorisations, etatFiche, etatPage, fichesChoisies, fusionner, pagesInscription,
  questionsFiche, reglagesEnClair, reponsesAdmises, reponsesDepuis, adresseComplete, libelleReponseFiche, tailleGrille,
  appliquerEnvoi, premiereManquante, nombreManquantes, manquantes, IDS_FIXES,
  type CatalogueInscription, type FicheInscription, type MagasinInscription, type Reponses,
} from "../lib/inscription";
import { connaissancesEnTexte, sansConnaissances } from "../lib/connaissances-serveur";
import { messageErreurAuth, verifierCreation } from "../lib/creation-compte";
import type { ChampNorme } from "../lib/norme";

const champ = (genre: string, cle: string, qui: "defaut" | "opticien", plus: Partial<ChampNorme> = {}): ChampNorme => ({
  id: `${genre}-${cle}`, genre, cle, nom: cle, question: `Question ${cle}`, type: "choix", options: [], plusieurs: false, qui, fiches: [], ordre: 10,
  facultatif: false, options_fiche: {}, onglet: "", ...plus,
} as ChampNorme);
const fiche = (genre: FicheInscription["genre"], nom: string, plus: Partial<FicheInscription> = {}): FicheInscription =>
  ({ id: `${genre[0]}:${nom}`, genre, nom, norme: {}, acces: "aucun", methode: false, ...plus });

const CANAL = ["Sur son site (portail)", "Depuis mon logiciel (PEC électronique)", "Par email", "Je ne l'utilise pas"];
const CATALOGUE: CatalogueInscription = {
  logiciels: [fiche("logiciel", "MyEasy")],
  plateformes: [
    fiche("plateforme", "Almerys", { norme: { canal: "Sur son site (portail)", code_securite: "Oui, par SMS", verriers_imposes: "Non, l'opticien choisit librement" }, methode: true, acces: "compte" }),
    fiche("plateforme", "Viamedis", { norme: { type_demande: "Un devis d'abord, puis la demande", verriers_imposes: "Oui, dans une liste" } }),
  ],
  mutuelles: [fiche("mutuelle", "APGIS", { norme: { via: "Almerys" } })],
  verriers: [fiche("verrier", "Hephilens")],
  champs: [
    champ("plateforme", "identifiant_type", "defaut", { ordre: 1, facultatif: true, type: "texte" }),
    champ("plateforme", "code_par_qui", "defaut", { ordre: 3, facultatif: true, options: ["Moi", "Le robot le lit"] }),
    champ("plateforme", "canal", "defaut", { ordre: 10, options: CANAL }),
    champ("plateforme", "simulation", "defaut", { ordre: 20, options: ["Oui, toujours", "Non"] }),
    champ("plateforme", "verriers_autorises", "opticien", { ordre: 60, plusieurs: true, options: ["Hephilens", "Essilor"] }),
    champ("plateforme", "verriers_autorises_2", "opticien", { ordre: 61, type: "texte" }),
    champ("verrier", "canal", "opticien", { ordre: 10, plusieurs: true, options: ["Depuis mon logiciel (EDI)", "Sur leur site"] }),
    champ("verrier", "compte", "opticien", { ordre: 20, type: "texte" }),
    champ("verrier", "prix", "opticien", { ordre: 30, type: "texte" }),
  ],
};
const DATE = "2026-12-19T12:00:00.000Z";
const nouveau = (p: Record<string, unknown> = {}) => ({ ...p, inscription: { version: 2, nouveau: true } });

test("l'inscription a trois onglets et des pages courtes", () => {
  const pages = pagesInscription(CATALOGUE, {});
  assert.deepEqual([...new Set(pages.map((p) => p.onglet))], [1, 2, 3]);
  for (const p of pages) assert.ok(p.questions.length <= 7, `${p.id} : ${p.questions.length} questions sur un seul écran`);
  // Toutes les opérations d'autonomie sont posées, une par une
  const ids = pages.flatMap((p) => p.questions.map((q) => q.id));
  for (const o of OPERATIONS) assert.ok(ids.includes(o.id), o.id);
  assert.equal(new Set(ids).size, ids.length, "une question n'est posée qu'une fois");
});

test("seuls les outils choisis ont une fiche, et rien n'est choisi d'avance", () => {
  assert.equal(pagesInscription(CATALOGUE, {}).filter((p) => p.fiche).length, 0);
  const c = fichesChoisies(CATALOGUE, {});
  assert.deepEqual([c.plateformes.length, c.mutuelles.length, c.verriers.length], [0, 0, 0]);
  const rep: Reponses = { plateformes: ["Almerys"], verriers: ["Hephilens", "Verrier Maison"], mutuelles: ["Aucune en direct"] };
  const fiches = [...new Set(pagesInscription(CATALOGUE, rep).filter((p) => p.fiche).map((p) => p.fiche))];
  assert.deepEqual(fiches, ["Almerys", "Hephilens", "Verrier Maison"], "« Aucune en direct » n'est pas une mutuelle");
  // Un verrier ajouté par l'opticien (« Autre ») a une fiche, et sa grille de prix
  assert.ok(pagesInscription(CATALOGUE, rep).some((p) => p.id === "3A:verrier-maison"));
});

test("une fiche ne pose que les questions utiles", () => {
  const almerys = CATALOGUE.plateformes[0], viamedis = CATALOGUE.plateformes[1];
  const cles = (f: FicheInscription, rep: Reponses = {}) => questionsFiche(CATALOGUE, f, rep).map((q) => q.id.split(".")[1]);
  // Accès enregistré : pas de question sur l'identifiant. Code demandé : qui le donne. Verrier libre : pas de liste.
  assert.deepEqual(cles(almerys), ["code_par_qui", "canal", "simulation"]);
  // Cotation imposée : la simulation n'est pas un choix. Verriers imposés : la liste est demandée.
  assert.deepEqual(cles(viamedis), ["identifiant_type", "canal", "verriers_autorises"]);
  assert.deepEqual(cles(viamedis, { "plateforme-viamedis.verriers_autorises": ["Autre"] }), ["identifiant_type", "canal", "verriers_autorises", "verriers_autorises_2"]);
  // « Je ne l'utilise pas » : plus rien d'autre n'est demandé, et la fiche n'attend plus rien
  assert.deepEqual(cles(viamedis, { "plateforme-viamedis.canal": "Je ne l'utilise pas" }), ["canal"]);
  assert.equal(etatFiche(CATALOGUE, viamedis, { "plateforme-viamedis.canal": "Je ne l'utilise pas" }), "Prête");
  // Verrier : le prix de vente se saisit dans la grille, pas dans la fiche d'achat
  assert.deepEqual(cles(CATALOGUE.verriers[0]), ["canal", "compte"]);
  // Mutuelle en direct : par où passe la demande, puis seulement ce qui en découle
  const apgis = CATALOGUE.mutuelles[0];
  assert.deepEqual(cles(apgis), ["passage"]);
  assert.deepEqual(cles(apgis, { "plateforme-apgis.passage": "Par une plateforme" }), ["passage", "passage_plateforme"]);
  assert.deepEqual(cles(apgis, { "plateforme-apgis.passage": "Par son site, en direct" }), ["passage", "canal", "reglement", "suivi_paiement"]);
});

test("une proposition n'est pas une réponse", () => {
  const almerys = CATALOGUE.plateformes[0];
  const canal = questionsFiche(CATALOGUE, almerys, {}).find((q) => q.id === "plateforme-almerys.canal")!;
  assert.equal(canal.propose, "Sur son site (portail)");
  assert.equal(canal.origine, "Proposé par l’équipe Miya");
  // Tant que l'opticien n'a pas validé, la fiche reste à compléter et rien n'est transmis
  assert.equal(etatFiche(CATALOGUE, almerys, {}), "À compléter");
  assert.deepEqual(reglagesEnClair(CATALOGUE, { plateformes: ["Almerys"] })["Almerys (Plateforme de tiers payant)"], undefined);
  // Réponse générale du magasin proposée dans la fiche d'un verrier
  const verrier = questionsFiche(CATALOGUE, CATALOGUE.verriers[0], { commande_canal: "Sur leur site" }).find((q) => q.id.endsWith(".canal"))!;
  assert.deepEqual(verrier.propose, ["Sur leur site"]);
  assert.equal(verrier.origine, "Votre réponse générale");
});

test("un verrier ajouté sans rien d'écrit (« Rhein Vision ») ou par « Autre » n'est jamais « Prête »", () => {
  const rep: Reponses = { "verrier-rhein-vision.canal": ["Sur leur site"], "verrier-rhein-vision.compte": "12", "verrier-hephilens.canal": ["Sur leur site"], "verrier-hephilens.compte": "7" };
  const rhein = fiche("verrier", "Rhein Vision", { acces: "compte", vierge: true });
  assert.equal(etatFiche(CATALOGUE, rhein, rep), "À montrer");
  assert.equal(etatFiche(CATALOGUE, { ...rhein, id: "", vierge: undefined }, rep), "À montrer");
  // Un verrier déjà renseigné par la créatrice garde son état
  assert.equal(etatFiche(CATALOGUE, { ...CATALOGUE.verriers[0], acces: "compte" }, rep), "Prête");
});

test("états d'une fiche : à compléter, accès à renseigner, à montrer, prête", () => {
  const rep: Reponses = { "plateforme-almerys.canal": "Sur son site (portail)", "plateforme-almerys.simulation": "Non" };
  const almerys = CATALOGUE.plateformes[0];
  assert.equal(etatFiche(CATALOGUE, almerys, rep), "Prête");
  assert.equal(etatFiche(CATALOGUE, { ...almerys, acces: "favori" }, rep), "Accès à renseigner");
  assert.equal(etatFiche(CATALOGUE, { ...almerys, methode: false }, rep), "À montrer");
  assert.equal(etatFiche(CATALOGUE, almerys, {}), "À compléter");
});

test("enregistrer une page n'efface rien d'autre", () => {
  const avant = {
    logiciel: "MyEasy", plateformes: ["Almerys"], autre_cle: { a: 1 },
    connaissances: { "prix.rac_max_pourcent": { valeur: "10", source: "opticien", date: "2026-01-01" }, "mail.devis": { valeur: "Bonjour", source: "opticien", date: "x" } },
  };
  const apres = fusionner(avant, reponsesAdmises({ nom: "  Magasin d'essai ", "auto.pec": "Miya prépare, je valide", "plateforme-almerys.canal": "Par email" }), DATE);
  assert.equal(apres.logiciel, "MyEasy");
  assert.deepEqual(apres.plateformes, ["Almerys"]);
  assert.deepEqual(apres.autre_cle, { a: 1 });
  assert.equal(apres.nom, "Magasin d'essai");
  const c = apres.connaissances as Record<string, { valeur: unknown; source: string }>;
  assert.equal(c["prix.rac_max_pourcent"].valeur, "10");
  assert.equal(c["mail.devis"].valeur, "Bonjour");
  assert.deepEqual(c["auto.pec"], { valeur: "Miya prépare, je valide", source: "opticien", date: DATE });
  assert.equal(c["plateforme-almerys.canal"].valeur, "Par email");
  assert.deepEqual(avant.connaissances["prix.rac_max_pourcent"], { valeur: "10", source: "opticien", date: "2026-01-01" }, "l'objet d'origine n'est pas modifié");
  // Une réponse vidée est retirée, sans toucher aux autres
  const vide = fusionner(apres, reponsesAdmises({ "auto.pec": "", nom: "" }), DATE);
  assert.equal("auto.pec" in (vide.connaissances as object), false);
  assert.equal("nom" in vide, false);
  assert.equal((vide.connaissances as typeof c)["prix.rac_max_pourcent"].valeur, "10");
});

test("seules les réponses de l'inscription sont admises", () => {
  const r = reponsesAdmises({
    nom: "A", autonomie: "totale", onboarding_termine: true, inscription: { nouveau: false }, mode_demo: false, robot: "local",
    "auto.pec": "Miya le fait seule", "auto.inconnue": "x", "plateforme-almerys.canal": "Par email", "plateforme-ALMERYS.canal": "x",
    "connaissances": { a: 1 }, "verrier-hephilens.compte": "12345", plateformes: ["Almerys", "Almerys", " "],
  });
  assert.deepEqual(Object.keys(r).sort(), ["auto.pec", "nom", "plateforme-almerys.canal", "plateformes", "verrier-hephilens.compte"]);
  assert.deepEqual(r.plateformes, ["Almerys"]);
  assert.deepEqual(reponsesAdmises(null), {});
  assert.deepEqual(reponsesAdmises("x"), {});
});

test("réseaux et fourchette de monture rejoignent « Ce que Miya sait »", () => {
  const p = fusionner({}, reponsesAdmises({ reseaux: ["Santéclair", "Itelis"], monture_min: "100", monture_max: "135" }), DATE);
  const c = p.connaissances as Record<string, { valeur: unknown }>;
  assert.deepEqual(c["pec.reseaux"].valeur, ["Santéclair", "Itelis"]);
  assert.equal(c["prix.monture_b_fourchette"].valeur, "100 € – 135 €");
  const sans = fusionner(p, reponsesAdmises({ reseaux: [] }), DATE);
  assert.equal("pec.reseaux" in (sans.connaissances as object), false);
});

test("la grille de vente reste à part du prix d'achat du verrier", () => {
  const admis = reponsesAdmises({ "grille:Hephilens": { "Panier A · Unifocaux": [{ libelle: "Unifocal 1.5", prix_ttc_par_verre: "45", indice: "1.5" }, { libelle: "", prix_ttc_par_verre: "" }], "Autre partie": [{ libelle: "x", prix_ttc_par_verre: "1" }] } });
  const p = fusionner({}, admis, DATE);
  const grilles = p.grilles as Record<string, Record<string, unknown[]>>;
  assert.deepEqual(Object.keys(grilles.Hephilens), ["Panier A · Unifocaux"]);
  assert.equal(grilles.Hephilens["Panier A · Unifocaux"].length, 1, "une ligne vide ne compte pas");
  assert.equal(tailleGrille(grilles.Hephilens as never), 1);
  assert.equal("verrier-hephilens.prix" in (p.connaissances as object), false, "un prix de vente ne devient jamais la grille d'achat");
  assert.equal("grilles" in fusionner(p, reponsesAdmises({ "grille:Hephilens": {} }), DATE), false);
});

test("sans réponse, jamais d'autonomie totale", () => {
  assert.equal(autonomieMagasin(nouveau()), "validation");
  const toutes = Object.fromEntries(OPERATIONS.map((o) => [o.id, { valeur: AUTONOMIE[0].valeur }]));
  assert.equal(autonomieMagasin(nouveau({ connaissances: toutes })), "totale");
  // Une seule opération gardée par l'opticien, ou passée, suffit
  assert.equal(autonomieMagasin(nouveau({ connaissances: { ...toutes, "auto.commande": { valeur: AUTONOMIE[2].valeur } } })), "validation");
  const { "auto.lettrage": _passe, ...presque } = toutes;
  assert.equal(autonomieMagasin(nouveau({ connaissances: presque })), "validation");
  assert.equal(autonomieMagasin(nouveau({ connaissances: { ...toutes, "auto.pec": { valeur: AUTONOMIE[1].valeur } } })), "validation");
});

test("un ancien compte garde son fonctionnement", () => {
  // Jamais passé par ce formulaire : rien ne change
  assert.equal(autonomieMagasin({ logiciel: "MyEasy" }), null);
  assert.equal(consignesAutorisations({ logiciel: "MyEasy" }), "");
  // Il rouvre le formulaire sans répondre aux autorisations : toujours rien
  const ancien = { inscription: { version: 2, nouveau: false } };
  assert.equal(autonomieMagasin(ancien), null);
  assert.equal(consignesAutorisations(ancien), "");
  // Il répond à une opération : seule cette réponse est dite, sans la règle « sans réponse, aucune autorisation »
  const texte = consignesAutorisations({ ...ancien, connaissances: { "auto.commande": { valeur: AUTONOMIE[2].valeur } } });
  assert.match(texte, /Commander les verres : l'opticien s'en occupe lui-même/);
  assert.doesNotMatch(texte, /Sans réponse du magasin/);
});

test("les autorisations sont dites au robot, opération par opération", () => {
  const p = nouveau({
    apres_accord: "Elle s’arrête et me prévient",
    connaissances: { "auto.pec": { valeur: AUTONOMIE[0].valeur }, "auto.commande": { valeur: AUTONOMIE[1].valeur }, "auto.facture": { valeur: AUTONOMIE[2].valeur } },
  });
  const texte = consignesAutorisations(p);
  assert.match(texte, /Envoyer une demande de prise en charge : Miya le fait seule\./);
  assert.match(texte, /Commander les verres : prépare tout jusqu'au dernier écran, n'envoie et ne valide rien/);
  assert.match(texte, /Facturer le dossier : l'opticien s'en occupe lui-même\. Ne le fais jamais/);
  assert.match(texte, /Sans réponse du magasin \(.*télétransmettre.*\) : aucune autorisation/);
  assert.match(texte, /Après l'accord de la mutuelle : elle s’arrête et me prévient\./);
  // Le robot reçoit ce texte avec les règles générales du magasin, sans le suivi du formulaire
  const regles = sansConnaissances({ ...p, autorisations_miya: texte });
  assert.equal("inscription" in regles, false);
  assert.equal("connaissances" in regles, false);
  assert.equal(regles.autorisations_miya, texte);
});

test("les réponses arrivent au robot en clair", () => {
  const rep: Reponses = {
    plateformes: ["Almerys"], verriers: ["Hephilens"], logiciel: "MyEasy", "auto.pec": AUTONOMIE[1].valeur, "prix.rac_max_pourcent": "10",
    "plateforme-almerys.canal": "Par email", "verrier-hephilens.compte": "C-204",
  };
  const clair = reglagesEnClair(CATALOGUE, rep);
  assert.equal(clair["Votre logiciel"]["Quel logiciel utilisez-vous ?"], "MyEasy");
  assert.equal(clair["Vos plateformes et vos mutuelles"]["Quelles plateformes utilisez-vous ?"], "Almerys");
  assert.equal(clair["Vos prises en charge"]["Envoyer une demande de prise en charge"], "Miya prépare, je valide");
  assert.equal(clair["Reste à charge"]["Plafond de reste à charge (en % du total net) (%)"], "10");
  assert.equal(clair["Almerys (Plateforme de tiers payant)"]["Question canal"], "Par email");
  assert.equal(clair["Hephilens (Verrier)"]["Question compte"], "C-204");
  // … et dans « Ce que Miya sait », y compris pour une réponse de fiche que la liste de départ ne connaît pas
  const p = fusionner({}, reponsesAdmises({ "auto.modifier_pec": AUTONOMIE[2].valeur, "plateforme-almerys.suivi_paiement": ["Sur son portail"], "verrier-verrier-maison.compte": "77" }), DATE);
  const texte = connaissancesEnTexte(p);
  assert.match(texte, /Modifier une demande de prise en charge → Jamais Miya/);
  assert.match(texte, /\[Plateforme almerys\] Où le magasin voit le paiement → Sur son portail/);
  assert.match(texte, /\[Verrier verrier-maison\] N° de compte client → 77/);
  assert.equal(libelleReponseFiche("auto.pec"), undefined);
});

test("relire les réponses : identité du magasin, adresse et grilles", () => {
  const p = fusionner({}, reponsesAdmises({ adresse: "12 rue des Lilas", code_postal: "75011", ville: "Paris", "grille:Hephilens": { "Suppléments": [{ libelle: "Transition", prix_ttc_par_verre: "60", couleurs: "gris, brun" }] } }), DATE);
  const { reponses, grilles } = reponsesDepuis(p, { nom: "Magasin d'essai", adresse: "12 rue des Lilas\n75011 Paris", email: "magasin@exemple.fr" });
  assert.equal(reponses.nom, "Magasin d'essai");
  assert.equal(reponses.adresse, "12 rue des Lilas", "la rue reste seule : pas de code postal en double après un nouvel enregistrement");
  assert.equal(adresseComplete(reponses), "12 rue des Lilas\n75011 Paris");
  assert.equal(grilles.Hephilens["Suppléments"]![0].couleurs, "gris, brun");
  // Une page sans question obligatoire n'est jamais « à compléter »
  const pages = pagesInscription(CATALOGUE, { verriers: ["Hephilens"] });
  assert.equal(etatPage(pages.find((x) => x.id === "3A:hephilens")!, {}), "libre");
  assert.equal(etatPage(pages.find((x) => x.id === "1A")!, {}), "a_completer");
});

// ---------------------------------------------------------------------------- Un ancien compte passe par le formulaire

/** Un compte inscrit avec l'ancien questionnaire, qui a aussi répondu dans « Ce que Miya sait ». */
const ANCIEN: MagasinInscription & { autonomie: string } = {
  nom: "Magasin d'avant", adresse: "3 quai du Port, 13000 Marseille", siret: "11111111111111", numero_adeli: "139999999", finess: null,
  telephone: "04 00 00 00 00", email: "bonjour@exemple.test", onboarding_termine: true, autonomie: "totale",
  parametres: {
    nom: "Magasin d'avant", logiciel: "MyEasy", logiciel_url: "https://logiciel.exemple", plateformes: ["Almerys", "Santéclair"], reseaux: ["Kalixia"],
    autonomie: "Totale : Miya fait tout seule et me tient informé", reste_a_charge: "Minimum 5 % du total", remise_max: "10", coef_montures: "2.8",
    canal_contact: "WhatsApp", responsable: "Camille", verriers: ["Hephilens"], verrier_principal: "Hephilens", remarques: "Fermé le lundi.",
    cle_d_un_autre_ecran: { a: [1, 2] },
    connaissances: {
      "auto.pec": { valeur: "Miya le fait seule", source: "opticien", date: "2026-11-02" },
      "prix.rac_max_pourcent": { valeur: "5", source: "opticien", date: "2026-11-02" },
      "mail.devis": { valeur: "Bonjour,", source: "opticien", date: "2026-11-02" },
      "plateforme-almerys.canal": { valeur: "Par email", source: "deduit", date: "2026-11-03" },
    },
  },
};
const copie = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
/** Rejoue un envoi comme le fait l'enregistrement : la ligne du magasin reçoit les colonnes rendues. */
const passer = (m: typeof ANCIEN, envoi: Parameters<typeof appliquerEnvoi>[1], date = DATE) => {
  const { maj, sortie } = appliquerEnvoi(m, envoi, CATALOGUE, date);
  return { magasin: { ...m, ...maj } as typeof ANCIEN, maj, sortie };
};

test("un ancien compte garde toutes ses réponses et son autonomie après un passage par le formulaire", () => {
  const depart = copie(ANCIEN);
  // Il ouvre « Compléter les réponses manquantes », répond à deux questions, en passe une, puis termine
  let { magasin, maj } = passer(depart, { reponses: { code_postal: "13000", ville: "Marseille" }, position: "1B", vue: "1A" });
  assert.equal("autonomie" in maj, false, "le niveau d'autonomie n'est jamais réécrit pour un ancien compte");
  assert.equal(magasin.adresse, "3 quai du Port, 13000 Marseille", "l'adresse d'« Identité du magasin » n'est pas remplacée par le seul code postal");
  ({ magasin, maj } = passer(magasin, { reponses: {}, position: "1C", vue: "1B", plusTard: true }));
  assert.equal("autonomie" in maj, false);
  ({ magasin, maj } = passer(magasin, { reponses: { "auto.commande": AUTONOMIE[2].valeur, tiers_payant: "Sécu + mutuelle" }, position: "3E", vue: "3E", sortie: "terminer" }));
  assert.equal("autonomie" in maj, false);
  assert.equal(magasin.autonomie, "totale");

  const avant = ANCIEN.parametres as Record<string, unknown>, apres = magasin.parametres as Record<string, unknown>;
  // Chaque ancienne réponse est là, à l'identique, y compris celles que le formulaire ne connaît pas
  for (const [k, v] of Object.entries(avant)) if (k !== "connaissances") assert.deepEqual(apres[k], v, k);
  const c0 = avant.connaissances as Record<string, unknown>, c1 = apres.connaissances as Record<string, unknown>;
  for (const [k, v] of Object.entries(c0)) assert.deepEqual(c1[k], v, k);
  // Les nouvelles réponses s'ajoutent
  assert.equal(apres.code_postal, "13000");
  assert.equal(apres.tiers_payant, "Sécu + mutuelle");
  assert.deepEqual(c1["auto.commande"], { valeur: AUTONOMIE[2].valeur, source: "opticien", date: DATE });
  // L'identité n'a pas bougé, le compte n'est pas recréé, et il n'est pas traité comme un nouveau magasin
  for (const k of ["nom", "siret", "numero_adeli", "telephone", "email"] as const) assert.equal(magasin[k], ANCIEN[k], k);
  const suivi = apres.inscription as Record<string, unknown>;
  assert.equal(suivi.nouveau, false);
  assert.equal(suivi.version, 2);
  assert.ok(suivi.termine_le);
  assert.deepEqual(suivi.plus_tard, ["1B"], "la page passée reste à compléter : aucune réponse n'y a été mise");
  assert.equal("orga.societe" in c1, false, "une question passée reste sans réponse");
  // Ses autorisations : seulement ce qu'il a dit, jamais la règle « sans réponse, aucune autorisation » des nouveaux magasins
  assert.match(String(apres.autorisations_miya), /Envoyer une demande de prise en charge : Miya le fait seule\./);
  assert.match(String(apres.autorisations_miya), /Commander les verres : l'opticien s'en occupe lui-même/);
  assert.doesNotMatch(String(apres.autorisations_miya), /Sans réponse du magasin/);
  assert.deepEqual(depart, ANCIEN, "la ligne de départ n'est pas modifiée en place");
});

test("une ancienne rue des réglages ne remplace jamais l'adresse corrigée dans « Identité du magasin »", () => {
  // L'ancien questionnaire avait écrit la rue dans les réglages ; l'adresse a ensuite été corrigée dans « Identité du magasin »
  const m = { ...copie(ANCIEN), adresse: "14 rue Neuve, 75002 Paris", parametres: { ...copie(ANCIEN.parametres), adresse: "12 rue Ancienne" } };
  assert.equal(reponsesDepuis(m.parametres, m as unknown as Record<string, string | null>).reponses.adresse, "14 rue Neuve, 75002 Paris", "le formulaire montre l'adresse en vigueur");
  const { magasin, maj } = passer(m, { reponses: { code_postal: "75002", ville: "Paris" }, position: "1B", vue: "1A" });
  assert.equal("adresse" in maj, false);
  assert.equal(magasin.adresse, "14 rue Neuve, 75002 Paris");
  assert.match(JSON.stringify((magasin.parametres as Record<string, unknown>).reglages_magasin), /14 rue Neuve, 75002 Paris/);
  // Une adresse écrite par le formulaire suit, elle, les corrections faites dans le formulaire
  const neuf: MagasinInscription = { parametres: {}, onboarding_termine: false, nom: "Nouveau magasin" };
  let r = appliquerEnvoi(neuf, { reponses: { adresse: "12 rue des Lilas", code_postal: "75011", ville: "Paris" }, position: "1B", vue: "1A" }, CATALOGUE, DATE);
  assert.equal(r.maj.adresse, "12 rue des Lilas\n75011 Paris");
  r = appliquerEnvoi({ ...neuf, ...r.maj } as MagasinInscription, { reponses: { code_postal: "75012" }, position: "1B", vue: "1A" }, CATALOGUE, DATE);
  assert.equal(r.maj.adresse, "12 rue des Lilas\n75012 Paris");
  // Une rue tapée dans le formulaire passe avant l'adresse de la colonne
  assert.equal(passer(m, { reponses: { adresse: "20 rue Autre" }, position: "1B", vue: "1A" }).maj.adresse, "20 rue Autre");
});

test("une ville seule n'est pas une rue : la colonne de l'adresse attend la rue", () => {
  let magasin: MagasinInscription = { parametres: {}, onboarding_termine: false, nom: "Look Optique Paris" };
  const envoyer = (reponses: Record<string, string>) => {
    const { maj } = appliquerEnvoi(magasin, { reponses, position: "1B", vue: "1A" }, CATALOGUE, DATE);
    magasin = { ...magasin, ...maj } as MagasinInscription;
    return maj;
  };
  assert.equal("adresse" in envoyer({ ville: "Paris" }), false);
  const relire = () => reponsesDepuis(magasin.parametres, magasin as unknown as Record<string, string | null>).reponses;
  assert.equal(relire().adresse, undefined, "la rue reste sans réponse");
  assert.equal("adresse" in envoyer({ code_postal: "75011" }), false);
  assert.equal(relire().adresse, undefined);
  assert.doesNotMatch(JSON.stringify((magasin.parametres as Record<string, unknown>).reglages_magasin), /Adresse \(numéro et rue\)/);
  assert.equal(envoyer({ adresse: "12 rue de la Paix" }).adresse, "12 rue de la Paix\n75011 Paris");
  assert.equal(relire().adresse, "12 rue de la Paix");
});

test("une colonne « 75011 Paris » écrite sans rue par la version précédente n'est pas relue comme la rue", () => {
  // Version précédente : rue passée, code postal et ville remplis, colonne écrite avec « code postal ville » seulement
  let magasin: MagasinInscription = {
    parametres: { code_postal: "75011", ville: "Paris", inscription: { version: 2, nouveau: true } },
    onboarding_termine: false, nom: "Look Optique Paris", adresse: "75011 Paris",
  };
  const relire = () => reponsesDepuis(magasin.parametres, magasin as unknown as Record<string, string | null>).reponses;
  assert.equal(relire().adresse, undefined, "la rue reste sans réponse");
  const page1A = pagesInscription(CATALOGUE, relire()).find((x) => x.id === "1A")!;
  assert.ok(manquantes(page1A, relire()).some((x) => x.id === "adresse"), "et elle est proposée comme manquante");
  // Le code postal change : la colonne suit, rien n'est envoyé au robot comme rue
  let r = appliquerEnvoi(magasin, { reponses: { code_postal: "75012" }, position: "1B", vue: "1A" }, CATALOGUE, DATE);
  assert.equal(r.maj.adresse, "75012 Paris");
  const clair = JSON.stringify((r.maj.parametres as Record<string, unknown>).reglages_magasin);
  assert.doesNotMatch(clair, /Adresse \(numéro et rue\)/);
  assert.match(clair, /Code postal":"75012/);
  magasin = { ...magasin, ...r.maj } as MagasinInscription;
  assert.equal(relire().adresse, undefined);
  // La rue enfin tapée complète la colonne
  r = appliquerEnvoi(magasin, { reponses: { adresse: "12 rue de la Paix" }, position: "1B", vue: "1A" }, CATALOGUE, DATE);
  assert.equal(r.maj.adresse, "12 rue de la Paix\n75012 Paris");
  // Une adresse complète corrigée dans « Identité du magasin » n'est jamais prise pour une colonne sans rue
  const corrige = { ...magasin, adresse: "14 rue Neuve\n75012 Paris" };
  assert.equal(reponsesDepuis(corrige.parametres, corrige as unknown as Record<string, string | null>).reponses.adresse, "14 rue Neuve, 75012 Paris");
  assert.equal("adresse" in appliquerEnvoi(corrige, { reponses: { ville: "Paris" }, position: "1B", vue: "1A" }, CATALOGUE, DATE).maj, false);
});

test("rouvrir le formulaire sans rien toucher ne change aucune réponse", () => {
  const { magasin, maj } = passer(copie(ANCIEN), { reponses: {}, position: "2A", vue: "1A" });
  assert.deepEqual(Object.keys(maj), ["parametres"], "ni identité, ni adresse, ni autonomie, ni fin d'inscription");
  const { inscription: _i, reglages_magasin: _r, autorisations_miya: _a, ...reste } = magasin.parametres as Record<string, unknown>;
  assert.deepEqual(reste, ANCIEN.parametres);
});

test("un nouveau magasin : une page passée ne donne aucune autorisation", () => {
  const neuf: MagasinInscription = { parametres: {}, onboarding_termine: false, nom: "Nouveau magasin" };
  const { maj } = appliquerEnvoi(neuf, { reponses: {}, position: "3D", vue: "3C", plusTard: true }, CATALOGUE, DATE);
  assert.equal(maj.autonomie, "validation");
  const p = maj.parametres as Record<string, unknown>;
  assert.equal((p.inscription as Record<string, unknown>).nouveau, true);
  assert.deepEqual(p.connaissances, {});
  assert.match(String(p.autorisations_miya), /Sans réponse du magasin .* aucune autorisation/);
  assert.equal("onboarding_termine" in maj, false, "passer une page ne termine pas l'inscription");
});

test("« Compléter les réponses manquantes » vise la première question sans réponse", () => {
  const { reponses } = reponsesDepuis(ANCIEN.parametres, ANCIEN as unknown as Record<string, string | null>);
  const pages = pagesInscription(CATALOGUE, reponses);
  // Nom, téléphone, adresse et e-mail sont connus : la première question manquante est le code postal
  assert.deepEqual(premiereManquante(pages, reponses), { page: "1A", question: "code_postal" });
  assert.ok(nombreManquantes(pages, reponses) > 10);
  const tout: Reponses = {};
  for (const p of pagesInscription(CATALOGUE, {})) for (const q of p.questions) tout[q.id] = "x";
  assert.equal(premiereManquante(pagesInscription(CATALOGUE, {}), tout), null);
});

test("les questions ajoutées gardent les identifiants déjà enregistrés et ceux de « Ce que Miya sait »", () => {
  // Identifiants en production depuis le 19 décembre : aucun ne disparaît (sauf « mutuelles_direct », relu dans la liste des mutuelles)
  for (const id of ["nom", "adresse", "code_postal", "ville", "orga.societe", "responsable", "canal_contact", "logiciel", "logiciel_url", "plateformes", "pec_canal",
    "commande_canal", "tiers_payant", "mutuelles", "reseaux", "verriers", "verrier_principal", "pieces.rangement", "stock.a_jour", "logiciel_edi",
    "monture_min", "monture_max", "regle_remise", "remise_max", "rac_souhaite", "rac_valeur", "prix.rac_max_pourcent", "apres_accord", "commande.montage",
    "commande.detourage", "commande.delai", "lentilles.quantite", "c2s_commande", "facturer_quand", "facture.jours_apres_accord", "devis_signe", "paiement_frequence",
    "paiement.relance_jours", "paiement.decomptes", ...OPERATIONS.map((o) => o.id)]) assert.ok(IDS_FIXES.has(id), id);
  // Questions ajoutées : celles que « Ce que Miya sait » pose déjà gardent le même identifiant (une seule réponse partout)
  for (const id of ["stock.fournisseurs", "vente.monture_saisie", "commande.secours", "commande.qui", "facture.signature_devis", "facture.exemplaire"]) assert.ok(IDS_FIXES.has(id), id);
  const texte = connaissancesEnTexte(fusionner({}, reponsesAdmises({ "facture.exemplaire": "Sur le portail", "stock.fournisseurs": "Maison Exemple" }), DATE));
  assert.match(texte, /Facture envoyée à la mutuelle → Sur le portail/);
  assert.match(texte, /Vos fournisseurs de montures principaux → Maison Exemple/);
  // … et toutes arrivent au robot en clair, avec leur libellé
  const clair = reglagesEnClair(CATALOGUE, { "commande.secours": "Verrier Exemple" });
  assert.equal(clair["Vos habitudes de commande"]["Vos fournisseurs de secours"], "Verrier Exemple");
});

test("création du compte : confirmation, conditions et erreurs en français", () => {
  const ok = { email: "magasin@exemple.fr", password: "motdepasse1", confirmation: "motdepasse1", conditions: true };
  assert.equal(verifierCreation(ok), null);
  assert.match(String(verifierCreation({ ...ok, confirmation: "autre" })), /différents/);
  assert.match(String(verifierCreation({ ...ok, conditions: false })), /conditions d’utilisation/);
  assert.match(String(verifierCreation({ ...ok, password: "court", confirmation: "court" })), /au moins 8/);
  assert.match(String(verifierCreation({ ...ok, email: "pas-une-adresse" })), /pas valide/);
  assert.match(messageErreurAuth({ code: "user_already_exists", message: "User already registered" }), /existe déjà/);
  assert.match(messageErreurAuth({ message: "User already registered" }), /existe déjà/);
  assert.match(messageErreurAuth({ code: "weak_password", message: "Password should be at least 6 characters." }), /trop simple/);
  assert.match(messageErreurAuth({ code: "over_email_send_rate_limit", message: "email rate limit exceeded", status: 429 }), /Patientez/);
  // Un message inconnu n'est jamais montré en anglais
  const inconnu = messageErreurAuth({ message: "Something unexpected happened" });
  assert.doesNotMatch(inconnu, /Something/);
  assert.match(inconnu, /n’a pas abouti/);
});

test("les mutuelles se cochent à côté des plateformes, et l'ancienne réponse « en direct » se relit dans la liste", () => {
  const pages = pagesInscription(CATALOGUE, {});
  const page = pages.find((p) => p.questions.some((q) => q.id === "plateformes"))!;
  assert.ok(page.questions.some((q) => q.id === "mutuelles"), "plateformes et mutuelles sont sur la même page");
  assert.ok(!pages.some((p) => p.questions.some((q) => q.id === "mutuelles_direct")), "la question préalable n'est plus posée");
  // Une mutuelle cochée, du catalogue ou ajoutée (« Autre »), a sa fiche sans autre condition
  assert.deepEqual(fichesChoisies(CATALOGUE, { mutuelles: ["APGIS", "Ma Mutuelle"] }).mutuelles.map((f) => f.nom), ["APGIS", "Ma Mutuelle"]);
  assert.equal(fichesChoisies(CATALOGUE, { mutuelles: ["À compléter"] }).mutuelles.length, 0);
  // Un ancien « Non » reste un « non » tant que la liste n'a pas été enregistrée ; rien n'est coché à la place de l'opticien
  assert.deepEqual(reponsesDepuis({ mutuelles_direct: "Non", mutuelles: ["APGIS"] }).reponses.mutuelles, ["Aucune en direct"]);
  assert.deepEqual(reponsesDepuis({ mutuelles_direct: "À compléter" }).reponses.mutuelles, ["À compléter"]);
  assert.deepEqual(reponsesDepuis({ mutuelles_direct: "Oui", mutuelles: ["APGIS"] }).reponses.mutuelles, ["APGIS"]);
  assert.equal(reponsesDepuis({}).reponses.mutuelles, undefined);
  // Une fois la liste enregistrée, elle fait foi et les autres réglages ne bougent pas
  const p = fusionner({ mutuelles_direct: "Non", plateformes: ["Almerys"] }, { mutuelles: ["APGIS"] }, DATE);
  assert.equal(p.mutuelles_direct, undefined);
  assert.deepEqual(p.plateformes, ["Almerys"]);
  assert.deepEqual(reponsesDepuis(p).reponses.mutuelles, ["APGIS"]);
  // Un enregistrement qui ne touche pas aux mutuelles garde l'ancienne réponse
  assert.equal(fusionner({ mutuelles_direct: "Non" }, { plateformes: ["Almerys"] }, DATE).mutuelles_direct, "Non");
});

test("fournisseurs de montures et autres outils : listes de la norme, rien de coché, réponses transmises à Miya", () => {
  const cat: CatalogueInscription = { ...CATALOGUE, montures: ["CAZAL", "Luxottica"], outils: ["AmeliPro", "CDO"] };
  const page = pagesInscription(cat, {}).find((p) => p.questions.some((q) => q.id === "stock.fournisseurs"))!;
  const [fournisseurs, outils] = ["stock.fournisseurs", "autres_outils"].map((id) => page.questions.find((q) => q.id === id)!);
  assert.ok(outils, "les deux questions sont sur la même page");
  assert.equal(fournisseurs.label, "Quels fournisseurs de montures utilisez-vous ?");
  assert.equal(outils.label, "Quels autres outils utilisez-vous ?");
  for (const q of [fournisseurs, outils]) { assert.equal(q.type, "multi"); assert.ok(q.autre && q.facultatif); assert.equal(q.propose, undefined, "rien de coché d'avance"); }
  assert.deepEqual(fournisseurs.options, ["CAZAL", "Luxottica"]);
  assert.deepEqual(outils.options, ["AmeliPro", "CDO"]);
  // Sans les listes (colonne absente, lecture échouée) : la page reste, avec « Autre » seulement
  const sans = pagesInscription(CATALOGUE, {}).find((p) => p.id === page.id)!;
  assert.deepEqual(sans.questions.find((q) => q.id === "stock.fournisseurs")!.options, []);
  assert.ok(IDS_FIXES.has("autres_outils"));
  // Les réponses arrivent à Miya : « Ce que Miya sait » (même identifiant qu'avant) et réglages en clair
  const p = fusionner({}, reponsesAdmises({ "stock.fournisseurs": ["CAZAL", "Maison Exemple"], autres_outils: ["AmeliPro"] }), DATE);
  assert.match(connaissancesEnTexte(p), /Vos fournisseurs de montures principaux → CAZAL, Maison Exemple/);
  assert.deepEqual(p.autres_outils, ["AmeliPro"]);
  const clair = reglagesEnClair(cat, reponsesDepuis(p).reponses);
  assert.equal(clair[page.titre]["Quels autres outils utilisez-vous ?"], "AmeliPro");
  assert.equal(clair[page.titre]["Quels fournisseurs de montures utilisez-vous ?"], "CAZAL, Maison Exemple");
  // Une ancienne réponse en texte libre se relit comme une liste, sans rien réécrire
  const ancien = { connaissances: { "stock.fournisseurs": { valeur: "Luxottica, Maison Exemple", source: "opticien", date: DATE } } };
  assert.deepEqual(reponsesDepuis(ancien).reponses["stock.fournisseurs"], ["Luxottica", "Maison Exemple"]);
  assert.equal((ancien.connaissances["stock.fournisseurs"]).valeur, "Luxottica, Maison Exemple");
});
