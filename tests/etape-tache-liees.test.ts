import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  champsAvecEtapeChangee, champsTacheGardee, CLE_ETAPE_CHANGEE, etapesEntreeDuChoix, phraseProposition, propositionTache,
  questionProposition, type ChoixAvecEtape,
} from "../lib/changer-tache";
import { BROUILLONS, choixPourMagasin, type LignePoint } from "../lib/departs";

const racine = process.cwd();
const lire = (f: string) => readFileSync(join(racine, f), "utf8");
const MAGASIN = "11111111-1111-4111-8111-111111111111";
const maintenant = new Date("2026-12-22T12:56:00Z");

// La vente du 22/12 : « Lentilles seules sur demande », étape d'entrée « PEC à faire »
const champsVente = {
  mutuelle: "MGEN",
  vente: { equipement: "Lentilles", choix: "pec", etapeEntree: "pec_a_faire", point: { id: "pec", nom: "Vente · Lentilles seules sur demande" } },
};

// Une liste de départs comme celle du magasin : les sept choix, plus un départ publié qui entre à « À facturer »
const ligne = (id: string, o: Partial<LignePoint> = {}): LignePoint => ({
  id, nom: `Ligne ${id}`, processus_id: "22222222-2222-4222-8222-222222222222", deja_realise: null, actif: true,
  magasin_id: null, magasins_ids: null, publie: false, contexte: "tous", etape_entree: null, ...o,
});
const publie = "33333333-3333-4333-8333-333333333333";
const lignes: LignePoint[] = [
  ...Object.values(BROUILLONS).map((id) => ligne(id)),
  ligne(publie, { nom: "Facturer une vente déjà accordée", publie: true, etape_entree: "a_facturer" }),
  ligne("44444444-4444-4444-8444-444444444444", { nom: "Sans étape réglée", publie: true }),
];
const choix = choixPourMagasin(lignes, MAGASIN);

test("changement d'étape noté seulement pour un dossier qui a une vente", () => {
  const c = champsAvecEtapeChangee(champsVente, "pec_a_faire", "a_facturer", "opticien", maintenant)!;
  assert.deepEqual(c[CLE_ETAPE_CHANGEE], { de: "pec_a_faire", vers: "a_facturer", le: maintenant.toISOString(), par: "opticien" });
  // Le reste des champs est gardé tel quel
  assert.equal(c.mutuelle, "MGEN");
  assert.deepEqual(c.vente, champsVente.vente);
  assert.equal(champsAvecEtapeChangee({ mutuelle: "MGEN" }, "pec_a_faire", "a_facturer", "opticien", maintenant), null);
  assert.equal(champsAvecEtapeChangee(null, null, "a_facturer", "opticien", maintenant), null);
  assert.equal(champsAvecEtapeChangee(champsVente, "a_facturer", "a_facturer", "opticien", maintenant), null);
});

test("étapes d'entrée des choix : celles de « Nouvelle vente »", () => {
  const de = (id: string) => etapesEntreeDuChoix(choix.find((c) => c.id === id)!);
  assert.deepEqual(de("pec"), ["pec_a_faire"]);
  assert.deepEqual(de("facturer"), ["a_facturer"]);
  assert.deepEqual(de("facture"), ["facture"]);
  // Choix 5 : une étape par réponse (« déjà partie » → Commandé, « à passer » → Devis)
  assert.deepEqual(de("commande"), ["commande", "devis"]);
  assert.deepEqual(de(`point:${publie}`), ["a_facturer"]);
  // Un départ publié sans étape d'entrée réglée n'entre à aucune étape précise
  assert.deepEqual(de("point:44444444-4444-4444-8444-444444444444"), []);
  // L'étape réglée sur la ligne reliée prime
  const regle = choixPourMagasin(lignes.map((l) => (l.id === BROUILLONS.facture_emise ? { ...l, etape_entree: "a_facturer" } : l)), MAGASIN);
  assert.deepEqual(etapesEntreeDuChoix(regle.find((c) => c.id === "facture")!), ["a_facturer"]);
  // Un choix indisponible n'est jamais proposé
  const indispo: ChoixAvecEtape = { ...choix.find((c) => c.id === "facture")!, disponible: false };
  assert.deepEqual(etapesEntreeDuChoix(indispo), []);
});

test("proposition : étape changée à « À facturer » sur une vente « PEC à faire »", () => {
  const c = champsAvecEtapeChangee(champsVente, "pec_a_faire", "a_facturer", "opticien", maintenant);
  const p = propositionTache(c, "a_facturer", choix)!;
  assert.equal(p.actuelle, "Vente · Lentilles seules sur demande");
  assert.deepEqual(p.candidats.map((x) => x.id), ["facturer", `point:${publie}`]);
  assert.equal(questionProposition(p, "À facturer"),
    "Le dossier est passé à « À facturer ». Lancer une de ces tâches à la place de « Vente · Lentilles seules sur demande » ?");
  const un = { ...p, candidats: p.candidats.slice(0, 1) };
  assert.equal(questionProposition(un, "À facturer"),
    "Le dossier est passé à « À facturer ». Lancer « À facturer » à la place de « Vente · Lentilles seules sur demande » ?");
  // La conversation : une seule phrase, qui ne lance rien
  const phrase = phraseProposition(p, "À facturer");
  assert.equal(phrase, "Le dossier est passé à « À facturer » : pour lancer « À facturer » ou « Facturer une vente déjà accordée » "
    + "à la place de « Vente · Lentilles seules sur demande », choisissez « Changer de tâche » sur la fiche du dossier.");
  assert.equal(phrase.split(/[.?!](\s|$)/).filter((x) => x.trim()).length, 1);
});

test("proposition : rien sans changement noté, après « Non, garder », ni quand l'étape est celle de la tâche", () => {
  // Étape avancée par Miya elle-même (aucun changement noté) : rien
  assert.equal(propositionTache({ ...champsVente }, "a_facturer", choix), null);
  const c = champsAvecEtapeChangee(champsVente, "pec_a_faire", "a_facturer", "opticien", maintenant)!;
  // L'étape a encore changé depuis : la proposition ne vaut plus
  assert.equal(propositionTache(c, "devis", choix), null);
  // « Non, garder » : disparaît pour ce changement, revient au changement suivant
  const garde = champsTacheGardee(c, "a_facturer")!;
  assert.equal(propositionTache(garde, "a_facturer", choix), null);
  assert.equal(champsTacheGardee(garde, "a_facturer"), null);
  assert.equal(champsTacheGardee(c, "devis"), null);
  const ensuite = champsAvecEtapeChangee(garde, "a_facturer", "facture", "conversation", maintenant);
  assert.deepEqual(propositionTache(ensuite, "facture", choix)?.candidats.map((x) => x.id), ["facture"]);
  // Retour à l'étape d'entrée de la tâche actuelle : rien à proposer
  const retour = champsAvecEtapeChangee(c, "a_facturer", "pec_a_faire", "opticien", maintenant);
  assert.equal(propositionTache(retour, "pec_a_faire", choix), null);
  // La tâche actuelle n'est jamais proposée
  const factureActuelle = { vente: { choix: "facturer", etapeEntree: "devis", point: { id: "facturer", nom: "À facturer" } } };
  const p = propositionTache(champsAvecEtapeChangee(factureActuelle, "devis", "a_facturer", "opticien", maintenant), "a_facturer", choix);
  assert.deepEqual(p?.candidats.map((x) => x.id), [`point:${publie}`]);
  const pointActuel = { vente: { etapeEntree: "devis", point: { id: publie, nom: "Facturer une vente déjà accordée" } } };
  const q = propositionTache(champsAvecEtapeChangee(pointActuel, "devis", "a_facturer", "opticien", maintenant), "a_facturer", choix);
  assert.deepEqual(q?.candidats.map((x) => x.id), ["facturer"]);
  // Aucun départ n'entre à cette étape : rien
  assert.equal(propositionTache(champsAvecEtapeChangee(champsVente, "pec_a_faire", "paye", "opticien", maintenant), "paye", choix), null);
});

test("code : l'étape changée est notée par « Changer d'étape », le glisser-déposer et la conversation", () => {
  const actions = lire("app/espace/actions.ts");
  const changer = actions.slice(actions.indexOf("export async function changerEtape"), actions.indexOf("export async function majChamps"));
  assert.match(changer, /champsAvecEtapeChangee\(d\.champs, d\.etape, etape, "opticien"/);
  assert.match(changer, /deplacerDossier[\s\S]*changerEtape\(f\)/);
  const conv = lire("lib/agents/commentaire.ts");
  assert.match(conv, /champsAvecEtapeChangee\(champs \?\? champsFrais, [^)]*"conversation"/);
  // Les champs sont relus juste avant d'écrire (la réponse de l'IA prend plusieurs secondes), dans le magasin seulement,
  // et l'écriture ne passe que si le dossier n'a pas bougé depuis (lib/champs-ecriture.ts)
  assert.match(conv, /ecrireSurChampsRelus\(db, ownerId, dossierId, \(champsFrais\) =>/);
  const ecriture = lire("lib/champs-ecriture.ts");
  assert.match(ecriture, /select\("champs, updated_at"\)\.eq\("id", dossierId\)\.eq\("owner_id", ownerId\)/);
  assert.match(ecriture, /\.eq\("id", dossierId\)\.eq\("owner_id", ownerId\)\.eq\("updated_at", d\.updated_at\)/);
  assert.match(conv, /phraseProposition\(/);
  // « Non, garder » : dossier du magasin seulement, corbeille exclue
  const garder = lire("app/espace/dossiers/[id]/proposition-actions.ts");
  assert.match(garder, /requireUser\(\)/);
  assert.match(garder, /\.eq\("owner_id", user\.id\)/);
  assert.match(garder, /supprime_le/);
  // La fiche pose la proposition
  assert.match(lire("app/espace/dossiers/[id]/page.tsx"), /<PropositionTache dossierId=\{d\.id\} etape=\{d\.etape\} champs=\{d\.champs\} \/>/);
});
