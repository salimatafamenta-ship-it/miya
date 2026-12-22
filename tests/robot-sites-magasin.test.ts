import test from "node:test";
import assert from "node:assert/strict";
import { autresSitesDuMagasin, CONSIGNE_AUTRES_SITES, genreDuSite, MAX_AUTRES_SITES, texteAutresSites, type AccesDuMagasin } from "../lib/robot-sites-magasin";

// Le magasin du 22/12 : MyEasy (site de la mission), la messagerie, SP Santé (vrai compte + favori importé en double),
// Almerys (« Je ne l'utilise pas »), Viamedis, un verrier, et l'accès d'un AUTRE magasin
const MAGASIN = "magasin-a";
const acces: AccesDuMagasin[] = [
  { id: "myeasy", owner_id: MAGASIN, nom: "MyEasy", type: "logiciel", url: "https://login.myeasyoptic.com" },
  { id: "gmail", owner_id: MAGASIN, nom: "Gmail", type: "email", url: "https://mail.google.com" },
  { id: "verrier", owner_id: MAGASIN, nom: "Essilor Pro", type: "verrier", url: "https://essilor.example" },
  { id: "sp-favori", owner_id: MAGASIN, nom: "SP Santé", type: "portail_mutuelle", url: "https://www.spsante.fr", compte: false },
  { id: "sp", owner_id: MAGASIN, nom: "SP Santé", type: "portail_mutuelle", url: "https://www.spsante.fr/opticiens", compte: true },
  { id: "almerys", owner_id: MAGASIN, nom: "Almerys", type: "portail_mutuelle", url: "https://www.almerys.com" },
  { id: "viamedis", owner_id: MAGASIN, nom: "Viamedis", type: "portail_mutuelle", url: "https://www.viamedis.fr" },
  { id: "autre-magasin", owner_id: "magasin-b", nom: "Kalixia", type: "portail_mutuelle", url: "https://www.kalixia.fr" },
];
const connaissances = { "plateforme-almerys.canal": { valeur: "Je ne l'utilise pas", source: "opticien", date: "" } };
const mission = [{ id: "myeasy" }];

test("autres sites du magasin : SP Santé du dossier en tête, marqué ; ni la mission, ni « Je ne l'utilise pas », ni un autre magasin", () => {
  const r = autresSitesDuMagasin({ tous: acces, mission, ownerId: MAGASIN, connaissances, dossier: { plateformes: ["SP Santé"], mutuelles: ["Sogarep"] } });
  assert.deepEqual(r.sites.map((s) => s.nom), ["SP Santé", "Viamedis", "Essilor Pro"]);
  assert.equal(r.sites[0].dossier, true);
  assert.equal(r.sites[0].id, "sp", "le vrai compte, pas le favori importé");
  assert.equal(r.sites[1].dossier, false);
  assert.equal(r.restants, 0);
  const texte = texteAutresSites(r);
  assert.match(texte, /^Autres sites du magasin \(tu peux les ouvrir avec ouvrir_site quand la tâche le demande\) : « SP Santé » \(plateforme\) \(dossier\) ; « Viamedis » \(plateforme\) ; « Essilor Pro » \(verrier\)\./);
  assert.ok(texte.endsWith(CONSIGNE_AUTRES_SITES));
  assert.doesNotMatch(texte, /Almerys|Kalixia|MyEasy|Gmail/);
});

test("autres sites du magasin : jamais d'adresse, d'identifiant, de mot de passe ni de consignes d'accès", () => {
  const avecSecrets = acces.map((a) => ({ ...a, identifiant: "jean.dupont", mot_de_passe_chiffre: "XXSECRETXX", consignes: "code porte 1234" }));
  const texte = texteAutresSites(autresSitesDuMagasin({ tous: avecSecrets, mission, ownerId: MAGASIN, connaissances }));
  assert.doesNotMatch(texte, /jean\.dupont|XXSECRETXX|1234|https?:|spsante\.fr/);
});

test("autres sites du magasin : la messagerie seulement quand elle est ouvrable (fermée pour une facturation sans envoi permis)", () => {
  const sans = autresSitesDuMagasin({ tous: acces, mission, ownerId: MAGASIN });
  assert.ok(!sans.sites.some((s) => s.id === "gmail"));
  const avec = autresSitesDuMagasin({ tous: acces, mission, ownerId: MAGASIN, messagerie: true });
  assert.equal(avec.sites.find((s) => s.id === "gmail")?.genre, "messagerie");
});

test("autres sites du magasin : un site déjà dans la mission n'y revient pas (ni son favori du même nom)", () => {
  const r = autresSitesDuMagasin({ tous: acces, mission: [{ id: "myeasy" }, { id: "sp" }], ownerId: MAGASIN, dossier: { plateformes: ["SP Santé"], mutuelles: [] } });
  assert.ok(!r.sites.some((s) => s.nom === "SP Santé"));
  assert.ok(!r.sites.some((s) => s.dossier));
});

test("autres sites du magasin : la mutuelle du dossier est marquée « mutuelle » et passe en tête", () => {
  const r = autresSitesDuMagasin({ tous: [...acces, { id: "harmonie", owner_id: MAGASIN, nom: "Harmonie Mutuelle", type: "portail_mutuelle", url: "https://harmonie.example" }],
    mission, ownerId: MAGASIN, dossier: { plateformes: [], mutuelles: ["Harmonie Mutuelle"] } });
  assert.deepEqual(r.sites[0], { id: "harmonie", nom: "Harmonie Mutuelle", genre: "mutuelle", dossier: true });
});

test("autres sites du magasin : au plus 40 noms, le reste compté", () => {
  const beaucoup: AccesDuMagasin[] = Array.from({ length: 55 }, (_, i) => ({ id: `s${i}`, owner_id: MAGASIN, nom: `Site ${i}`, type: "autre", url: `https://site${i}.example` }));
  const r = autresSitesDuMagasin({ tous: beaucoup, mission: [], ownerId: MAGASIN });
  assert.equal(r.sites.length, MAX_AUTRES_SITES);
  assert.equal(r.restants, 15);
  assert.match(texteAutresSites(r), /et 15 autres \(donne son nom à ouvrir_site\)\./);
});

test("autres sites du magasin : aucun site de plus → une ligne courte, sans consigne", () => {
  assert.equal(texteAutresSites(autresSitesDuMagasin({ tous: [acces[0]], mission, ownerId: MAGASIN })), "Autres sites du magasin : aucun.");
});

test("genre d'un accès : catégories de « Sites & accès »", () => {
  assert.equal(genreDuSite({ type: "logiciel" }), "logiciel");
  assert.equal(genreDuSite({ type: "portail_mutuelle", mutuelle_id: "m1" }), "mutuelle");
  assert.equal(genreDuSite({ type: "portail_mutuelle", plateforme_id: "p1" }), "plateforme");
  assert.equal(genreDuSite({ type: "email" }), "messagerie");
  assert.equal(genreDuSite({ type: null }), "autre");
});

test("autres sites du magasin : sans colonne « compte », le vrai compte (identifiant ou mot de passe enregistré) passe avant le favori", () => {
  const sansCompte: AccesDuMagasin[] = [
    { id: "sp-favori", owner_id: MAGASIN, nom: "SP Santé", type: "portail_mutuelle", url: "https://www.spsante.fr" },
    { id: "sp", owner_id: MAGASIN, nom: "SP Santé", type: "portail_mutuelle", url: "https://www.spsante.fr/opticiens", identifiant: "opt-1" } as AccesDuMagasin,
  ];
  const r = autresSitesDuMagasin({ tous: sansCompte, mission, ownerId: MAGASIN });
  assert.deepEqual(r.sites.map((s) => s.id), ["sp"]);
  assert.doesNotMatch(texteAutresSites(r), /opt-1/);
});
