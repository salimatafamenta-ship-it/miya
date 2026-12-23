// consulter_fiche (lib/robot-consulter-fiche.ts) : ce que Miya sait d'une plateforme, d'une mutuelle ou d'un verrier
// par son nom, même sans accès. Un faux client enregistre chaque requête (table, filtres) : lecture seule, jamais la
// table acces, jamais une donnée d'accès, jamais la documentation d'un autre magasin.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  consulterFiche, documentsLisibles, estCleSecrete, fichesConnues, reponsesLisibles, texteFiche, texteFicheInconnue, trouverFiche,
  MAX_TEXTE_FICHE, type FicheConnue,
} from "../lib/robot-consulter-fiche";

type Appel = { table: string; op: string; filtres: [string, string, unknown][]; colonnes?: string };
function fauxClient(repondre: (a: Appel) => unknown[] | null) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => { appels.push(a); const r = repondre(a); return Promise.resolve(r ? { data: r, error: null } : { data: null, error: { message: "absente" } }); };
    const filtre = (op: string) => (k: string, v: unknown) => { a.filtres.push([k, op, v]); return q; };
    const q: Record<string, unknown> = {
      select: (c?: string) => { a.colonnes = c; return q; },
      insert: () => { a.op = "insert"; return q; }, update: () => { a.op = "update"; return q; }, delete: () => { a.op = "delete"; return q; },
      eq: filtre("eq"), in: filtre("in"), is: filtre("is"), or: filtre("or"), order: () => q, limit: () => q,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from }, appels };
}
const val = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[2];

const SP = "11111111-1111-4111-8111-111111111111", MGEN = "22222222-2222-4222-8222-222222222222", HOYA = "33333333-3333-4333-8333-333333333333";
const SANTECLAIR = "44444444-4444-4444-8444-444444444444", PROC = "55555555-5555-4555-8555-555555555555";
const MAGASIN = "magasin-a";

function base(a: Appel): unknown[] | null {
  switch (a.table) {
    case "plateformes_tp": return [{ id: SP, nom: "SP Santé" }, { id: SANTECLAIR, nom: "Santéclair" }];
    case "mutuelles": return [{ id: MGEN, nom: "MGEN" }];
    case "fiches_norme":
      if (val(a, "id") === HOYA) return [{ reponses: { delai: "48 heures", compte: "C-998877", prix: "remise 40 %", consigne: "Commander depuis le logiciel." } }];
      return [{ id: HOYA, genre: "verrier", nom: "Hoya" }, { id: "66666666-6666-4666-8666-666666666666", genre: "logiciel", nom: "MyEasy" }];
    case "cartes_catalogue":
      return val(a, "plateforme_id") === SP ? [{
        reponses: {
          canal: "Sur son site (portail)", pieces: "Ordonnance ; Devis signé", consignes: "1. Menu Tiers payant\n2. Nouvelle demande",
          facturation_portail: "L'opticien facture lui-même sur le portail", identifiant: "OPT-123", mot_de_passe: "secret", adresse: "https://pro.spsante.fr",
          signature: "Signature électronique du client sur le devis", habitudes: "Dérogation : appeler la plateforme",
        },
        consignes: "Toujours vérifier les droits avant la demande.", process_pec_id: null, process_facturation_id: PROC,
      }] : [];
    case "process_partages": return [{ id: PROC, nom: "Facturation portail", etape: "facturation", mode: "portail", email: "", pieces: ["Facture"], details: "" }];
    case "champs_norme": return [
      { cle: "canal", nom: "Prise en charge", ordre: 10 }, { cle: "pieces", nom: "Pièces à joindre", ordre: 30 },
      { cle: "consignes", nom: "Où cliquer", ordre: 40 }, { cle: "reglement", nom: "Facturation", ordre: 70 }, { cle: "delai", nom: "Délai de livraison", ordre: 40 },
    ];
    case "lecons": return val(a, "agent_id") ? [{ texte: "Le bouton Valider est en bas à droite." }] : [{ texte: "Joindre l'ordonnance en PDF." }];
    case "documentation_plateforme": return [
      { id: "doc-general", titre: "Guide opticien SP Santé", url: null, fichier: "x/doc-general.pdf", nature: "guide", portee: "generale", owner_id: "createur" },
      { id: "doc-mien", titre: "Mes notes", url: "https://exemple.fr/notes", fichier: null, nature: "manuel", portee: "magasin", owner_id: MAGASIN },
      { id: "doc-autre", titre: "Notes d'un autre magasin", url: "https://exemple.fr/autre", fichier: null, nature: "manuel", portee: "magasin", owner_id: "magasin-b" },
    ];
    case "mutuelle_plateformes": return [{ plateforme_id: SANTECLAIR }];
    default: return [];
  }
}

test("consulter_fiche : la fiche d'une plateforme sans accès, avec consignes, norme, leçons et documentation", async () => {
  const { db, appels } = fauxClient(base);
  const r = await consulterFiche(db, { ownerId: MAGASIN, nom: "sp sante" });
  assert.equal(r.fiche?.id, `p:${SP}`);
  assert.match(r.texte, /Fiche « SP Santé » \(plateforme\)/);
  assert.match(r.texte, /- Prise en charge : Sur son site \(portail\)/);
  assert.match(r.texte, /- Pièces à joindre : Ordonnance ; Devis signé/);
  assert.match(r.texte, /- Qui facture sur le portail : L'opticien facture lui-même sur le portail/);
  assert.match(r.texte, /- Signature : Signature électronique du client/);
  // Process partagé de facturation : le mode de facturation est donné
  assert.match(r.texte, /- Facturation : En déposant la facture sur le portail/);
  // Consignes de la fiche et « Où cliquer »
  assert.match(r.texte, /Toujours vérifier les droits avant la demande\./);
  assert.match(r.texte, /Menu Tiers payant/);
  assert.match(r.texte, /Joindre l'ordonnance en PDF\..*Le bouton Valider est en bas à droite\./);
  // Documentation : celle de l'équipe Miya et celle du magasin, jamais celle d'un autre magasin
  assert.deepEqual(r.documents.map((d) => d.id), ["doc-general", "doc-mien"]);
  assert.match(r.texte, /\[doc-general\] Guide opticien SP Santé \(PDF\)/);
  assert.doesNotMatch(r.texte, /autre magasin/);
  // Aucune donnée d'accès
  assert.doesNotMatch(r.texte, /OPT-123|secret|pro\.spsante\.fr/);
  // Lecture seule, jamais la table acces
  assert.ok(appels.every((a) => a.op === "select"));
  assert.ok(!appels.some((a) => a.table === "acces"));
  assert.ok(r.texte.length <= MAX_TEXTE_FICHE);
});

test("consulter_fiche : une mutuelle dit par quelle plateforme elle passe ; un verrier sans compte ni tarif", async () => {
  const { db } = fauxClient(base);
  const mgen = await consulterFiche(db, { ownerId: MAGASIN, nom: "MGEN" });
  assert.equal(mgen.fiche?.genre, "mutuelle");
  assert.match(mgen.texte, /Passe par : Santéclair\./);
  const hoya = await consulterFiche(db, { ownerId: MAGASIN, nom: "hoya" });
  assert.equal(hoya.fiche?.genre, "verrier");
  assert.match(hoya.texte, /- Délai de livraison : 48 heures/);
  assert.match(hoya.texte, /Commander depuis le logiciel\./);
  assert.doesNotMatch(hoya.texte, /C-998877|remise 40/);
});

test("consulter_fiche : nom inconnu → les fiches proches ; tables absentes → une réponse, jamais une erreur", async () => {
  const { db } = fauxClient(base);
  const r = await consulterFiche(db, { ownerId: MAGASIN, nom: "Santeclere" });
  assert.equal(r.fiche, null);
  assert.match(r.texte, /Fiches proches : « Santéclair » \(plateforme\)/);
  assert.deepEqual(r.documents, []);
  const vide = await consulterFiche(fauxClient(() => null).db, { ownerId: MAGASIN, nom: "SP Santé" });
  assert.equal(vide.fiche, null);
  assert.match(vide.texte, /Aucune fiche n'est lisible pour l'instant/);
});

test("trouverFiche : nom exact sans accents, nom contenu unique, sinon fiches proches", () => {
  const fiches: FicheConnue[] = fichesConnues({
    plateformes: [{ id: "a", nom: "SP Santé" }, { id: "b", nom: "Santéclair" }, { id: "c", nom: "Viamedis" }],
    mutuelles: [{ id: "d", nom: "MGEN" }, { id: "e", nom: "Harmonie Mutuelle" }],
    norme: [{ id: "f", genre: "verrier", nom: "Essilor" }, { id: "g", genre: "autre", nom: "Gmail" }],
  });
  assert.deepEqual(trouverFiche("sp-santé", fiches), { fiche: { id: "p:a", genre: "plateforme", nom: "SP Santé" } });
  assert.deepEqual(trouverFiche("SPSANTE", fiches), { fiche: { id: "p:a", genre: "plateforme", nom: "SP Santé" } });
  assert.deepEqual(trouverFiche("harmonie", fiches), { fiche: { id: "m:e", genre: "mutuelle", nom: "Harmonie Mutuelle" } });
  assert.deepEqual(trouverFiche("Gmail", fiches), { fiche: { id: "f:g", genre: "autre", nom: "Gmail" } });
  // « santé » est dans deux noms : pas de choix au hasard, les deux sont proposés
  const sante = trouverFiche("santé", fiches);
  assert.ok("proches" in sante);
  assert.deepEqual("proches" in sante ? sante.proches.map((f) => f.nom).sort() : [], ["SP Santé", "Santéclair"]);
  assert.deepEqual(trouverFiche("Viamedys", fiches), { proches: [{ id: "p:c", genre: "plateforme", nom: "Viamedis" }] });
  assert.deepEqual(trouverFiche("", fiches), { proches: [] });
  assert.match(texteFicheInconnue("Zzz", [], fiches), /Quelques fiches connues : « SP Santé » \(plateforme\)/);
});

test("réponses de la norme : jamais une donnée d'accès, un compte ou un tarif ; libellés de La norme, valeurs bornées", () => {
  for (const cle of ["identifiant", "mot_de_passe", "password", "compte", "prix", "adresse", "url", "code", "code_acces", "token", "iban"]) assert.ok(estCleSecrete(cle), cle);
  for (const cle of ["canal", "pieces", "code_securite", "code_par_qui", "signature", "reglement", "facturation_portail", "delai", "detourage"]) assert.ok(!estCleSecrete(cle), cle);
  const r = reponsesLisibles(
    { pieces: ["Ordonnance", "Devis signé"], canal: "Portail", note: "identifiant : X42", vide: "  ", long: "x".repeat(2000), oui: true },
    [{ cle: "canal", nom: "Prise en charge", ordre: 1 }, { cle: "pieces", nom: "Pièces à joindre", ordre: 2 }],
  );
  assert.deepEqual(r.slice(0, 2), [{ libelle: "Prise en charge", valeur: "Portail" }, { libelle: "Pièces à joindre", valeur: "Ordonnance ; Devis signé" }]);
  assert.ok(!r.some((x) => /X42/.test(x.valeur)));
  assert.ok(!r.some((x) => x.libelle === "Vide"));
  assert.ok(r.find((x) => x.libelle === "Long")!.valeur.length <= 601);
  assert.equal(r.find((x) => x.libelle === "Oui")?.valeur, "Oui");
});

test("texte de la fiche : borné, sans doublon de document, et une fiche vide le dit", () => {
  const fiche: FicheConnue = { id: "p:a", genre: "plateforme", nom: "Viamedis" };
  const docs = documentsLisibles([
    { id: "d1", titre: "Guide", url: null, fichier: "f.pdf", nature: "guide", portee: "generale" },
    { id: "d1", titre: "Guide", url: null, fichier: "f.pdf", nature: "guide", portee: "generale" },
    { id: "d2", titre: "Sans portée", url: "https://x.fr", fichier: null, nature: "guide" },
  ], MAGASIN);
  assert.deepEqual(docs.map((d) => d.id), ["d1"]);
  const long = texteFiche({ fiche, via: [], documents: docs, consignes: ["c".repeat(5000)], lecons: Array.from({ length: 40 }, (_, i) => `leçon ${i} ${"l".repeat(400)}`),
    reponses: Array.from({ length: 30 }, (_, i) => ({ libelle: `Champ ${i}`, valeur: "v".repeat(600) })) });
  assert.ok(long.length <= MAX_TEXTE_FICHE, String(long.length));
  assert.match(long, /ouvrir_site/);
  const vide = texteFiche({ fiche, via: [], documents: [], consignes: [], lecons: [], reponses: [] });
  assert.match(vide, /Rien n'est encore écrit dans cette fiche/);
});
