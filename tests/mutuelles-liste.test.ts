// Liste déroulante des mutuelles : contenu (catalogue commun + magasin), ordre, accès du magasin, libellés.
// Tests GRATUITS : aucune base, aucun site. Données fictives (noms d'organismes seulement).
import test from "node:test";
import assert from "node:assert/strict";
import {
  accesALaPlateforme, accesAuSiteDeLaMutuelle, accesPourLaListe, aideAccesMutuelle, etatDuChoix, groupesMutuelles, libelleMutuelle,
  mutuelleDeLaListe, mutuellesDepuisNoms, type AccesOrganisme, type MutuelleProposee,
} from "../lib/mutuelles-liste";
import { organismesVente } from "../lib/vente-habitudes";

const cat = {
  plateformes: [{ id: "p1", nom: "Almerys" }, { id: "p2", nom: "Viamedis" }],
  mutuelles: [
    { id: "m1", nom: "MGEN", owner_id: null }, { id: "m2", nom: "CCMO", owner_id: null, url: "https://www.ccmo.exemple/pro", domaines: ["ccmo.exemple"] },
    { id: "m3", nom: "Apivia", owner_id: null }, { id: "m4", nom: "Mutuelle des Tilleuls", owner_id: "magasin-1" },
    { id: "m5", nom: "Ociane", owner_id: null },
  ],
  liens: [{ mutuelle_id: "m1", plateforme_id: "p1" }, { mutuelle_id: "m5", plateforme_id: "p2" }],
};
const acces = (o: Partial<AccesOrganisme> & { id: string; nom: string }): AccesOrganisme => ({ url: null, type: "portail_mutuelle", plateforme_id: null, mutuelle_id: null, ...o });

test("Toutes les mutuelles répertoriées : catalogue commun, fiches du magasin et réponses de l'inscription", () => {
  const o = organismesVente(cat, { mutuelles: ["Apivia", "Mutuelle Fictive du Port"] });
  assert.deepEqual(o.mutuelles.map((m) => m.nom).sort(), ["Apivia", "CCMO", "MGEN", "Mutuelle des Tilleuls", "Mutuelle Fictive du Port", "Ociane"].sort());
  // Celles du magasin d'abord (inscription ou fiche ajoutée par le magasin), chaque groupe par ordre alphabétique
  assert.deepEqual(o.mutuelles.map((m) => m.nom), ["Apivia", "Mutuelle des Tilleuls", "Mutuelle Fictive du Port", "CCMO", "MGEN", "Ociane"]);
  assert.deepEqual(o.mutuelles.filter((m) => m.duMagasin).map((m) => m.nom), ["Apivia", "Mutuelle des Tilleuls", "Mutuelle Fictive du Port"]);
  // La liaison mutuelle → plateforme du catalogue est gardée (elle préremplit la plateforme)
  assert.equal(o.mutuelles.find((m) => m.nom === "MGEN")!.plateforme, "Almerys");
  assert.equal(o.mutuelles.find((m) => m.nom === "Apivia")!.plateforme, null);
  // Sans accès donnés : aucune mention d'accès (rien n'est supposé)
  assert.ok(o.mutuelles.every((m) => m.acces === undefined));
});

test("Une mutuelle ajoutée plus tard au catalogue apparaît sans code", () => {
  const plus = { ...cat, mutuelles: [...cat.mutuelles, { id: "m9", nom: "Nouvelle Mutuelle Exemple", owner_id: null }] };
  assert.ok(organismesVente(plus, {}).mutuelles.some((m) => m.nom === "Nouvelle Mutuelle Exemple"));
  // Catalogue illisible : les mutuelles de l'inscription restent proposées
  assert.deepEqual(organismesVente(null, { mutuelles: ["Apivia"] }).mutuelles.map((m) => m.nom), ["Apivia"]);
});

test("Accès du magasin : le site de la mutuelle (fiche reliée, nom ou adresse) et celui de sa plateforme", () => {
  const liste = [
    acces({ id: "a1", nom: "Espace pro CCMO (exemple)", url: "https://pro.exemple" }),
    acces({ id: "a2", nom: "Portail fictif", url: "https://extranet.ociane.exemple", mutuelle_id: "m5" }),
    acces({ id: "a3", nom: "Almerys", url: "https://almerys.exemple" }),
    acces({ id: "a4", nom: "Logiciel du magasin", type: "logiciel", url: "https://mgen.logiciel.exemple" }),
  ];
  const o = organismesVente(cat, {}, liste);
  const m = (nom: string) => o.mutuelles.find((x) => x.nom === nom)!;
  assert.equal(m("CCMO").acces, true, "accès à son nom");
  assert.equal(m("Ociane").acces, true, "accès relié à sa fiche");
  assert.equal(m("MGEN").acces, false, "le logiciel ne compte jamais");
  assert.equal(m("MGEN").accesPlateforme, true, "accès à sa plateforme");
  assert.equal(m("Ociane").accesPlateforme, false);
  // Une mutuelle dont le magasin a l'accès passe en tête, avec celles du magasin (ici sa fiche « Mutuelle des Tilleuls »)
  assert.deepEqual(o.mutuelles.slice(0, 3).map((x) => x.nom), ["CCMO", "Mutuelle des Tilleuls", "Ociane"]);
  assert.deepEqual(o.mutuelles.slice(3).map((x) => x.nom), ["Apivia", "MGEN"]);
  // Par l'adresse : sur l'un des domaines de la fiche
  assert.ok(accesAuSiteDeLaMutuelle(cat.mutuelles[1], [acces({ id: "b", nom: "Mon espace", url: "https://extranet.ccmo.exemple/connexion" })]));
  // Un accès relié à une plateforme, ou à une autre mutuelle, n'est pas le site de la mutuelle
  assert.ok(!accesAuSiteDeLaMutuelle({ id: "m2", nom: "CCMO" }, [acces({ id: "c", nom: "CCMO", plateforme_id: "p1" })]));
  assert.ok(!accesAuSiteDeLaMutuelle({ id: "m2", nom: "CCMO" }, [acces({ id: "d", nom: "CCMO", mutuelle_id: "m3" })]));
  // Un favori « Autre » ne fait pas le site d'une mutuelle ; il peut faire celui d'une plateforme
  assert.ok(!accesAuSiteDeLaMutuelle({ nom: "CCMO" }, [acces({ id: "e", nom: "CCMO", type: "autre" })]));
  assert.ok(accesALaPlateforme({ id: "p2", nom: "Viamedis" }, [acces({ id: "f", nom: "Viamedis", type: "autre" })]));
  assert.ok(!accesALaPlateforme({ id: "p2", nom: "Viamedis" }, [acces({ id: "g", nom: "Viamedis", type: "verrier" })]));
});

test("« Je ne l'utilise pas » : l'accès ne compte plus ; seuls nom, adresse, genre et fiche reliée sont gardés", () => {
  const brut = [{ id: "a1", nom: "Almerys", url: "https://almerys.exemple", type: "portail_mutuelle", plateforme_id: null, mutuelle_id: null, compte: true,
    identifiant: "ne-doit-pas-sortir", mot_de_passe_chiffre: "ne-doit-pas-sortir" }] as unknown as AccesOrganisme[];
  const lus = accesPourLaListe(brut, { "plateforme-almerys.canal": { valeur: "Je ne l'utilise pas" } });
  assert.equal(lus[0].indisponible, true);
  assert.ok(!JSON.stringify(lus).includes("ne-doit-pas-sortir"));
  assert.ok(!accesALaPlateforme({ id: "p1", nom: "Almerys" }, lus));
  assert.ok(accesALaPlateforme({ id: "p1", nom: "Almerys" }, accesPourLaListe(brut, {})));
});

test("Groupes de la liste déroulante, comme pour les plateformes, et libellés", () => {
  const liste: MutuelleProposee[] = [
    { nom: "Ociane", duMagasin: false, plateforme: "Viamedis" },
    { nom: "CCMO", duMagasin: false, plateforme: null, acces: true },
    { nom: "Apivia", duMagasin: true, plateforme: null },
    { nom: "MGEN", duMagasin: false, plateforme: "Almerys", accesPlateforme: true },
    { nom: "mgen", duMagasin: false, plateforme: null },
  ];
  assert.deepEqual(groupesMutuelles(liste).map((g) => [g.titre, g.mutuelles.map((m) => m.nom)]),
    [["Mutuelles de votre magasin", ["Apivia", "CCMO"]], ["Autres mutuelles", ["MGEN", "Ociane"]]]);
  assert.deepEqual(groupesMutuelles(liste.filter((m) => !m.duMagasin && !m.acces)).map((g) => g.titre), ["Mutuelles"]);
  assert.deepEqual(groupesMutuelles([]), []);
  // Le nom d'abord (recherche au clavier par les premières lettres), puis la plateforme et l'accès
  assert.equal(libelleMutuelle(liste[0]), "Ociane · par Viamedis");
  assert.equal(libelleMutuelle(liste[1]), "CCMO · accès enregistré");
  assert.equal(libelleMutuelle(liste[2]), "Apivia");
  // Un nom lu sans majuscules ni accents retrouve celui de la liste ; un nom inconnu reste inconnu
  assert.equal(mutuelleDeLaListe("  ccmo ", liste)?.nom, "CCMO");
  assert.equal(mutuelleDeLaListe("Mutuelle Inconnue", liste), undefined);
  assert.equal(mutuelleDeLaListe("", liste), undefined);
  // Ancien format (noms seulement) : des mutuelles du magasin, sans plateforme ni accès supposés
  assert.deepEqual(mutuellesDepuisNoms(["Apivia", " "]), [{ nom: "Apivia", duMagasin: true, plateforme: null }]);
});

test("Ce que l'opticien lit sous la mutuelle choisie : l'accès à son site, à sa plateforme si c'est elle qui est choisie", () => {
  const mgen: MutuelleProposee = { nom: "MGEN", duMagasin: false, plateforme: "Almerys", accesPlateforme: true };
  assert.equal(aideAccesMutuelle(mgen, "Almerys"), "Accès Almerys enregistré dans « Sites & accès ».");
  assert.equal(aideAccesMutuelle(mgen, "Viamedis"), null);
  assert.equal(aideAccesMutuelle({ ...mgen, accesPlateforme: false }, "Almerys"), "Pas encore d’accès Almerys dans « Sites & accès ».");
  assert.equal(aideAccesMutuelle({ nom: "CCMO", duMagasin: false, plateforme: null, acces: true }, null), "Accès au site de CCMO enregistré dans « Sites & accès ».");
  assert.equal(aideAccesMutuelle(undefined, null), null);
  assert.equal(aideAccesMutuelle({ nom: "Apivia", duMagasin: true, plateforme: null }), null);
});

test("Une valeur enregistrée écrite autrement est choisie dans la liste, sans être réécrite ; une valeur inconnue reste affichée", () => {
  const liste: MutuelleProposee[] = [
    { nom: "Harmonie Mutuelle", duMagasin: false, plateforme: "Viamedis" },
    { nom: "MGEN", duMagasin: true, plateforme: "Almerys" },
  ];
  // « HARMONIE MUTUELLE » (écrit par un assistant) : l'option « Harmonie Mutuelle » est choisie, pas de ligne « pas dans la liste »
  const e = etatDuChoix("HARMONIE MUTUELLE", liste);
  assert.equal(e.reconnue?.nom, "Harmonie Mutuelle");
  assert.equal(e.horsListe, "");
  // L'option reconnue porte la valeur enregistrée : rien ne change à l'envoi tant que l'opticien ne choisit rien
  assert.equal(e.valeurOption(e.reconnue!), "HARMONIE MUTUELLE");
  assert.equal(e.valeurOption(e.groupes[0].mutuelles[0]), "MGEN");
  // Même chose sans accents ni majuscules
  assert.equal(etatDuChoix(" mgen ", liste).valeurOption(liste[1]), " mgen ");
  // Une mutuelle pas encore répertoriée : gardée telle quelle et choisie
  const inconnue = etatDuChoix("Mutuelle Fictive du Port", liste);
  assert.equal(inconnue.reconnue, undefined);
  assert.equal(inconnue.horsListe, "Mutuelle Fictive du Port");
  assert.deepEqual(liste.map(inconnue.valeurOption), ["Harmonie Mutuelle", "MGEN"]);
  // Rien de choisi
  assert.equal(etatDuChoix("", liste).horsListe, "");
  assert.equal(etatDuChoix("", liste).reconnue, undefined);
});
