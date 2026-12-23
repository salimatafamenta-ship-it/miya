// « À facturer sur les plateformes » : la liste entière assemblée (lib/facturer-chaine.ts, construireChaine), la liste
// papier (blocs Saisie / Dépôt), le PDF, la double facture (lib/double-facture.ts), la question « Déposé sur X ? »
// (lib/depot-portail.ts), la note des ordonnances (lib/ordonnance-portail.ts) et le délai de paiement de la fiche.
// Tests GRATUITS : aucun appel à l'IA, aucun site, aucune base. Noms et numéros inventés.
import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import {
  construireChaine, groupesPourPapier, lignesPretes, TITRE_PORTAIL_INCONNU, type ChampConnu, type FichePortail,
} from "../lib/facturer-chaine";
import { pdfAFacturer, type FactureLue } from "../lib/liste-facturer-plateformes";
import { decisionDoubleFacture, MESSAGE_FACTURES_ILLISIBLES, refaitUneFacture } from "../lib/double-facture";
import { MESSAGE_FACTURE_EMISE } from "../lib/facture-emission";
import { avertissementClos, questionDepot, regleSoiMeme, reponseApresDepot, reponseDepot } from "../lib/depot-portail";
import { facturesPortailFaites, noteOrdonnanceSupprimee } from "../lib/ordonnance-portail";
import { envoiEnregistre } from "../lib/facture-logiciel";
import { ficheIdDeRegle } from "../lib/facturation-portail";

const OPTICIEN = "L'opticien facture lui-même sur le portail";
const AUJ = "2027-01-20";
const fiches: FichePortail[] = [
  { id: "p:1", genre: "plateforme", nom: "Plateforme Exemple Santé",
    reponses: { facturation_portail: OPTICIEN, infos_portail: "N° PEC ; N° de facture ; Part mutuelle", delai_paiement_jours: "15 jours" } },
  { id: "m:1", genre: "mutuelle", nom: "Mutuelle Portail Propre",
    reponses: { facturation_portail: OPTICIEN, pieces_portail: "Accord de prise en charge signé par le client ; Facture" } },
];
const champs: ChampConnu[] = [
  { cle: "numero_pec", nom: "N° PEC", type: "texte" }, { cle: "numero_facture", nom: "N° de facture", type: "texte" },
  { cle: "part_mutuelle", nom: "Part mutuelle", type: "montant" },
];
const facture = (id: string, dossier: string, plateforme: string, part: number, extra: Record<string, unknown> = {}): FactureLue => ({
  id, dossier_id: dossier, numero: `F-TEST-${id}`, statut: "emise", date_emission: "2027-01-10", part_mutuelle: part,
  details: { transmission: "portail_opticien", envoi_mutuelle: "a_faire", portail: { plateforme, accord: "", date_delivrance: "2027-01-10" }, ...extra },
});

test("construireChaine : un bloc par portail, Prêt / À vérifier (écart au centime) / Incomplet / portail inconnu", () => {
  const blocs = construireChaine({
    factures: [
      facture("1", "d1", "Plateforme Exemple Santé", 120),
      facture("2", "d2", "Plateforme Exemple Santé", 112.09),
      facture("3", "d3", "Mutuelle Portail Propre", 80),
      facture("4", "d4", "Portail Inventé", 50),
      // Déjà facturée sur le portail : hors de la liste
      { ...facture("5", "d5", "Plateforme Exemple Santé", 60), details: { transmission: "portail_opticien", envoi_mutuelle: "envoyee", portail: { plateforme: "Plateforme Exemple Santé" } } },
    ],
    dossiers: [
      { id: "d1", titre: "Client Exemple Un", champs: { numero_pec: "PEC-TEST-1", montant_accorde: 120, date_validite: "2027-02-28" } },
      { id: "d2", titre: "Client Exemple Deux", champs: { numero_pec: "PEC-TEST-2", montant_accorde: 100, date_validite: "2027-01-25" } },
      { id: "d3", titre: "Client Exemple Trois", champs: { numero_pec: "PEC-TEST-3", montant_accorde: 80, date_validite: "2027-03-01" } },
      { id: "d4", titre: "Client Exemple Quatre", champs: {} },
      { id: "d5", titre: "Client Exemple Cinq", champs: {} },
    ],
    documents: [], pecs: [], champs, fiches, aujourdhui: AUJ,
  });
  assert.deepEqual(blocs.map((b) => b.portail), ["Mutuelle Portail Propre", "Plateforme Exemple Santé", TITRE_PORTAIL_INCONNU]);
  const [depot, saisie, inconnu] = blocs;
  // Bloc Saisie : informations seulement ; lignes triées par date limite (la plus proche d'abord)
  assert.deepEqual(saisie.badges, { saisie: true, depot: false });
  assert.deepEqual(saisie.lignes.map((l) => l.client), ["Client Exemple Deux", "Client Exemple Un"]);
  const [deux, un] = saisie.lignes;
  assert.equal(un.etat, "pret");
  assert.equal(un.infos[0].libelle, "N° PEC");
  assert.equal(un.infos[0].copie, "PEC-TEST-1");
  assert.ok(un.verifications.some((v) => /au centime près/.test(v)));
  assert.ok(un.verifications.some((v) => /28\/02\/2027/.test(v)));
  assert.equal(deux.etat, "a_verifier");
  assert.match(deux.phrase, /Écart de 12,09 € : la facture dépasse l’accord/);
  assert.equal(deux.limite?.urgent, true);
  assert.deepEqual(lignesPretes(saisie).map((l) => l.factureId), ["1"]);
  // Bloc Dépôt : pièces réglées, aucune dans le dossier → Incomplet, il manque …
  assert.deepEqual(depot.badges, { saisie: false, depot: true });
  assert.equal(depot.lignes[0].etat, "incomplet");
  assert.match(depot.lignes[0].phrase, /il manque/i);
  // Portail inconnu : jamais Prêt
  assert.equal(inconnu.inconnu, true);
  assert.equal(inconnu.lignes[0].etat, "a_verifier");
  // La liste papier : blocs Dépôt avec les pièces (✓ ou manque), Saisie comme avant
  const papier = groupesPourPapier(blocs);
  assert.equal(papier[0].depot, true);
  assert.deepEqual(papier[0].lignes[0].depot?.pieces.map((p) => p.ok), [false, false]);
  assert.equal(papier[1].depot, undefined);
  assert.equal(papier[1].lignes[1].accord, "PEC-TEST-1");
});

test("PDF : un bloc Dépôt et un bloc Saisie tiennent sur une page, sans erreur", async () => {
  const octets = await pdfAFacturer({ magasin: "Magasin Exemple", date: AUJ, groupes: [
    { plateforme: "Mutuelle Portail Propre", depot: true, lignes: [{ factureId: "a", dossierId: "d", client: "Client Exemple", naissance: "", accord: "", delivrance: "", numero: "F-TEST-1", montant: null,
      depot: { equipement: "Lunettes", pieces: [{ libelle: "Accord de prise en charge signé par le client", ok: true }, { libelle: "Facture", ok: false }] } }] },
    { plateforme: "Plateforme Exemple Santé", lignes: [{ factureId: "b", dossierId: "e", client: "Client Exemple Deux", naissance: "1980-01-02", accord: "PEC-TEST-2", delivrance: "2027-01-10", numero: "F-TEST-2", montant: 100 }] },
  ] });
  const doc = await PDFDocument.load(octets);
  assert.equal(doc.getPageCount(), 1);
});

test("double facture : refus si une facture est émise, sauf pour reprendre l'envoi d'une facture déjà faite", () => {
  assert.deepEqual(decisionDoubleFacture([]), { genre: "libre" });
  assert.deepEqual(decisionDoubleFacture([{ numero: "F-TEST-1", statut: "brouillon" }, { numero: "F-TEST-0", statut: "annulee" }]), { genre: "libre" });
  assert.deepEqual(decisionDoubleFacture(null), { genre: "refus", message: MESSAGE_FACTURES_ILLISIBLES });
  // Facture faite dans le logiciel, envoi à la mutuelle encore à faire par Miya : la mission part, sans nouvelle facture
  const envoi = decisionDoubleFacture([{ numero: "F-TEST-2", statut: "emise", details: { envoi_mutuelle: "a_faire" } }]);
  assert.equal(envoi.genre, "envoi_seul");
  assert.match(envoi.genre === "envoi_seul" ? envoi.consigne : "", /F-TEST-2.*ne refais jamais de facture/);
  // Déjà envoyée, payée : refus, avec le même message que pour les ventes sans tiers payant
  const r = decisionDoubleFacture([{ numero: "F-TEST-3", statut: "payee", details: { envoi_mutuelle: "envoyee" } }]);
  assert.equal(r.genre, "refus");
  assert.ok(r.genre === "refus" && r.message.startsWith(MESSAGE_FACTURE_EMISE.replace("pour ce dossier", "pour ce dossier (n° F-TEST-3)")));
  // À facturer par l'opticien sur un portail : refus, et le chemin pour la faire
  const p = decisionDoubleFacture([{ numero: "F-TEST-4", statut: "emise", details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Exemple Santé" } } }]);
  assert.ok(p.genre === "refus" && /vous-même sur Plateforme Exemple Santé/.test(p.message));
  // Quelle mission refait une facture
  assert.equal(refaitUneFacture({ principale: "auto.facture", titre: "Envoyer la facture" }), true);
  assert.equal(refaitUneFacture({ principale: "auto.pec", titre: "Facturation de la PEC" }), false);
  assert.equal(refaitUneFacture({ principale: null, titre: "Facturation · Vente prête" }), true);
  assert.equal(refaitUneFacture({ principale: null, titre: "Suivi des paiements" }), false);
});

test("« Déposé sur X ? » : reconnaître « réglé moi-même », puis la réponse et sa date", () => {
  assert.equal(regleSoiMeme("Je l'ai facturé moi-même sur Plateforme Exemple", "Plateforme Exemple Santé"), true);
  assert.equal(regleSoiMeme("C'est fait, déposé sur le portail ce matin"), true);
  assert.equal(regleSoiMeme("J'ai réglé ce dossier moi-même"), true);
  assert.equal(regleSoiMeme("J'ai ajouté la facture au dossier"), false);
  assert.equal(regleSoiMeme("Je ne l'ai pas encore facturé sur le portail"), false);
  assert.equal(regleSoiMeme("Tu peux facturer sur le portail ?"), false);
  assert.deepEqual(reponseDepot("Oui", AUJ), { genre: "oui", date: AUJ });
  assert.deepEqual(reponseDepot("oui, le 18/01", AUJ), { genre: "oui", date: "2027-01-18" });
  assert.deepEqual(reponseDepot("Oui le 28/12", AUJ), { genre: "oui", date: "2026-12-28" });
  assert.deepEqual(reponseDepot("oui hier", AUJ), { genre: "oui", date: "2027-01-19" });
  assert.deepEqual(reponseDepot("oui avant-hier", AUJ), { genre: "oui", date: "2027-01-18" });
  assert.deepEqual(reponseDepot("Pas encore", AUJ), { genre: "pas_encore" });
  assert.equal(reponseDepot("oui le 31/02", AUJ), null);
  assert.equal(reponseDepot("oui le 25/01/2027", AUJ), null);
  assert.equal(reponseDepot("peut-être", AUJ), null);
  // Une date à venir de cette année n'est pas ramenée à l'an dernier (« le 24/12 » écrit le 23/12) ; l'an dernier
  // seulement pour une date récente (60 jours au plus)
  assert.equal(reponseDepot("Oui le 24/12", "2026-12-23"), null);
  assert.equal(reponseDepot("Oui, le 28/12", "2026-12-23"), null);
  assert.deepEqual(reponseDepot("oui le 22/11", AUJ), { genre: "oui", date: "2026-11-22" });
  assert.equal(reponseDepot("oui le 20/11", AUJ), null);
  assert.deepEqual(reponseDepot("Oui le 20/12", "2026-12-23"), { genre: "oui", date: "2026-12-20" });
  assert.match(questionDepot("Plateforme Exemple Santé", "F-TEST-1"), /n° F-TEST-1 est-elle déposée sur Plateforme Exemple Santé \?/);
  assert.match(reponseApresDepot("Plateforme Exemple Santé", "F-TEST-1", { genre: "oui", date: "2027-01-18" }), /le 18\/01/);
  assert.match(avertissementClos("F-TEST-1", "Plateforme Exemple Santé"), /^Dossier clos, mais la facture n° F-TEST-1 est encore à facturer sur Plateforme Exemple Santé/);
  assert.match(avertissementClos("F-TEST-1", "X", "sans_suite"), /« Sans suite »/);
});

test("ordonnance gardée pour le dépôt : la note dit « après Facturé sur X » quand c'est le cas", () => {
  const faites = facturesPortailFaites([
    { owner_id: "o", dossier_id: "d1", statut: "emise", details: { transmission: "portail_opticien", envoi_mutuelle: "envoyee", envoyee_le: "2027-01-15", portail: { plateforme: "Plateforme Exemple Santé" } } },
    { owner_id: "o", dossier_id: "d2", statut: "annulee", details: { transmission: "portail_opticien", envoi_mutuelle: "envoyee", envoyee_le: "2027-01-15" } },
  ]);
  assert.deepEqual([...faites.keys()], ["o:d1"]);
  assert.match(noteOrdonnanceSupprimee("Ordonnance exemple.pdf", { expireLe: "2027-01-05T08:00:00Z", facture: faites.get("o:d1") }),
    /supprimée de Miya après « Facturé sur Plateforme Exemple Santé » le 15\/01\/2027/);
  // Délai passé après le dépôt, ou sans dépôt : la note d'avant
  assert.match(noteOrdonnanceSupprimee("Ordonnance exemple.pdf", { expireLe: "2027-01-18T08:00:00Z", facture: faites.get("o:d1") }), /après 5 jours/);
  assert.match(noteOrdonnanceSupprimee("Ordonnance exemple.pdf", { expireLe: "2027-01-18T08:00:00Z" }), /après 5 jours/);
});

test("échéance après « Facturé sur X » : date du dépôt + délai de la fiche, 30 jours sinon", () => {
  const f = { statut: "emise", details: { transmission: "portail_opticien", envoi_mutuelle: "a_faire" } };
  const avec = envoiEnregistre(f, "2027-01-10", 15);
  const sans = envoiEnregistre(f, "2027-01-10", null);
  assert.ok(!("erreur" in avec) && !("erreur" in sans));
  assert.equal("echeance" in avec ? avec.echeance : null, "2027-01-25");
  assert.equal("echeance" in sans ? sans.echeance : null, "2027-02-09");
});

test("fiche de la facture : « p:id » ou « m:id » d'après la règle", () => {
  const cartes = [
    { plateforme_id: "c1", nom: "Plateforme Exemple Santé", reponses: { facturation_portail: OPTICIEN } },
    { mutuelle_id: "c2", nom: "Mutuelle Portail Propre", reponses: { facturation_portail: OPTICIEN } },
  ];
  type Regle = Parameters<typeof ficheIdDeRegle>[0];
  assert.equal(ficheIdDeRegle(null, cartes), null);
  assert.equal(ficheIdDeRegle({ plateforme: "Plateforme Exemple Santé" } as Regle, cartes), "p:c1");
  assert.equal(ficheIdDeRegle({ plateforme: "Mutuelle Portail Propre" } as Regle, cartes), "m:c2");
  assert.equal(ficheIdDeRegle({ plateforme: "Portail Inventé" } as Regle, cartes), null);
});
