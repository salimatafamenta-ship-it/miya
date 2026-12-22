import test from "node:test";
import assert from "node:assert/strict";
import { BROUILLONS, PARCOURS } from "../lib/departs";
import {
  CONSIGNE_A_FORMER, PHRASE_A_FORMER, RUBRIQUES_DOSSIER, RUBRIQUE_A_FORMER, RUBRIQUE_AUTRES, autresTachesDossier, tacheCorrespond, tachesPourDossier,
  type EtatTache, type TacheCatalogue,
} from "../lib/tache-confier";
import { siteAFormer } from "../lib/apprentissage-site";

const prete: EtatTache = { etat: "prete", raison: "" };
const tous = () => new Map<string, EtatTache | null>(Object.values(PARCOURS).map((id) => [id, prete]));
const CREATRICE = "11111111-1111-4111-8111-111111111111";
const AUTRE = "22222222-2222-4222-8222-222222222222";

const catalogue: TacheCatalogue[] = [
  { id: "a28", titre: "28 · Envoyer la facture à la mutuelle", publie: true, owner_id: CREATRICE, statut: "valide" },
  { id: "a12", titre: "Archiver un document", publie: true, owner_id: CREATRICE, statut: "valide" },
  { id: "v-sp", titre: "Envoyer la facture · SP Santé", publie: true, owner_id: CREATRICE, statut: "valide" },
  { id: PARCOURS.facturer, titre: "Facturation · Vente prête à facturer", publie: true, owner_id: CREATRICE, statut: "valide" },
  { id: BROUILLONS.accord_recu, titre: "Accord déjà reçu", publie: false, owner_id: CREATRICE, statut: "valide" },
  { id: "brouillon", titre: "Déposer la facture sur Almerys", publie: false, owner_id: CREATRICE, statut: "valide" },
  { id: "propose", titre: "Geste proposé par un opticien", publie: false, owner_id: CREATRICE, statut: "propose" },
  { id: "autre", titre: "Brouillon d'un autre compte", publie: false, owner_id: AUTRE, statut: "valide" },
];
const versions = new Set(["v-sp"]);

test("autres tâches : toutes les tâches publiées hors rubriques, triées par nom, sans version ni brouillon", () => {
  const r = autresTachesDossier(catalogue, { ownerId: AUTRE, createur: false, versions });
  assert.deepEqual(r.publiees.map((t) => t.id), ["a28", "a12"]);
  assert.ok(r.publiees.every((t) => t.etat === "prete" && t.cle === null && !t.aFormer));
  // Un opticien ne voit jamais les tâches non publiées, même les siennes
  assert.deepEqual(r.aFormer, []);
  assert.deepEqual(autresTachesDossier(catalogue, { ownerId: AUTRE, createur: false, versions }).aFormer, []);
});

test("à former : la créatrice seule, ses propres tâches non publiées, jamais celles d'un autre compte", () => {
  const r = autresTachesDossier(catalogue, { ownerId: CREATRICE, createur: true, versions });
  assert.deepEqual(r.aFormer.map((t) => t.id), ["brouillon"]);
  assert.equal(r.aFormer[0].aFormer, true);
  // Un compte « créatrice » sur un autre magasin ne reçoit pas les brouillons de la créatrice
  assert.deepEqual(autresTachesDossier(catalogue, { ownerId: AUTRE, createur: true, versions }).aFormer.map((t) => t.id), ["autre"]);
});

test("dossier existant : les rubriques d'origine d'abord, puis « Autres tâches » et « À former · vous seule » s'ils ne sont pas vides", () => {
  const avec = tachesPourDossier(tous(), new Map(), { etape: "a_facturer" }, autresTachesDossier(catalogue, { ownerId: CREATRICE, createur: true, versions }));
  assert.deepEqual(avec.map((g) => g.titre), [...RUBRIQUES_DOSSIER.map((r) => r.titre), RUBRIQUE_AUTRES.titre, RUBRIQUE_A_FORMER.titre]);
  const opticien = tachesPourDossier(tous(), new Map(), {}, autresTachesDossier(catalogue, { ownerId: AUTRE, createur: false, versions }));
  assert.deepEqual(opticien.map((g) => g.titre).slice(-1), [RUBRIQUE_AUTRES.titre]);
  // Sans autres tâches : exactement les rubriques d'origine
  assert.deepEqual(tachesPourDossier(tous(), new Map(), {}, { publiees: [], aFormer: [] }).map((g) => g.titre), RUBRIQUES_DOSSIER.map((r) => r.titre));
});

test("chercher une tâche : sans accents ni majuscules, chaque mot compte", () => {
  assert.ok(tacheCorrespond("28 · Envoyer la facture à la mutuelle", "facture MUTUELLE"));
  assert.ok(tacheCorrespond("Résoudre un refus de PEC", "resoudre"));
  assert.ok(!tacheCorrespond("Commander les verres", "facture"));
  assert.ok(tacheCorrespond("Commander les verres", "  "));
});

test("à former : Miya fait la tâche seule jusqu'au bout, selon les autorisations du magasin, et ses gestes deviennent une proposition", () => {
  assert.match(CONSIGNE_A_FORMER, /faites l'opération vous-même jusqu'au bout/);
  assert.match(CONSIGNE_A_FORMER, /suivez sa fiche \(consignes, réponses de La norme\)/);
  assert.match(CONSIGNE_A_FORMER, /Les autorisations du magasin et les consignes prioritaires de cette mission s'appliquent/);
  assert.match(CONSIGNE_A_FORMER, /Je m'en occupe/);
  assert.match(CONSIGNE_A_FORMER, /proposition d'étapes/);
  assert.doesNotMatch(CONSIGNE_A_FORMER, /TÂCHE EN APPRENTISSAGE|demander_confirmation|demander_prise_en_main|Je valide|n'envoies jamais seule|plus forte que/);
});

test("relecture : « à former » ne promet des étapes que pour une action sur une plateforme ou une mutuelle (ni parcours, ni logiciel)", () => {
  assert.match(PHRASE_A_FORMER, /Pour une action faite sur une plateforme ou une mutuelle, elle vous propose ensuite ses étapes/);
  assert.match(PHRASE_A_FORMER, /pour un parcours ou une tâche faite dans le logiciel, rien n’est proposé/);
  assert.match(CONSIGNE_A_FORMER, /Sur une plateforme ou une mutuelle, tes gestes deviendront une proposition d'étapes/);
  // Ce que le robot retient réellement : rien pour le logiciel (siteAFormer)
  assert.equal(siteAFormer({ aFormer: true, connus: [], site: { nom: "MyEasy", type: "logiciel" }, tache: { id: "t1" } }), null);
  assert.equal(siteAFormer({ aFormer: true, connus: [], site: { nom: "Verrier", type: "verrier" }, tache: { id: "t1" } }), null);
});
