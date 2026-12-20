import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTONOMIE, OPERATIONS, autonomieMagasin, consignesAutorisations, etatFiche, etatPage, fichesChoisies, fusionner, pagesInscription,
  questionsFiche, reglagesEnClair, reponsesAdmises, reponsesDepuis, adresseComplete, libelleReponseFiche, tailleGrille,
  type CatalogueInscription, type FicheInscription, type Reponses,
} from "../lib/inscription";
import { connaissancesEnTexte, sansConnaissances } from "../lib/connaissances-serveur";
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
  assert.equal(clair["Vos plateformes et vos mutuelles"]["Quelles plateformes de tiers payant utilisez-vous ?"], "Almerys");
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
