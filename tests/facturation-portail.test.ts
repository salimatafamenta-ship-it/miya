// Plateformes où l'opticien facture lui-même sur le portail (Mercer Pro Santé). Tests GRATUITS : aucun appel à l'IA,
// aucun site, aucune base.
import test from "node:test";
import assert from "node:assert/strict";
import {
  CHOIX_FACTURATION_PORTAIL, factureParOpticien, memePlateforme, regleFacturationPortail, valeurFactureParOpticien,
  type CarteFacturationPortail,
} from "../lib/facturation-portail";
import { chargerFacturationPortail } from "../lib/cartes-plateformes";

const MERCER = "c15f083f-e90b-4656-9105-000a731d8d09";
const OPTICIEN = CHOIX_FACTURATION_PORTAIL[1];
const cartes: CarteFacturationPortail[] = [
  { plateforme_id: MERCER, nom: "Mercer Pro Santé", reponses: { pieces: "Ordonnance", facturation_portail: OPTICIEN } },
  { plateforme_id: "p-almerys", nom: "Almerys", reponses: { facturation_portail: CHOIX_FACTURATION_PORTAIL[0] } },
  { plateforme_id: "p-viamedis", nom: "Viamedis", reponses: { canal: "Par email" } },
];

test("réglage : seul « L'opticien facture lui-même » (ou « opticien ») dit que l'opticien facture ; vide = Miya, comme avant", () => {
  assert.equal(valeurFactureParOpticien(OPTICIEN), true);
  assert.equal(valeurFactureParOpticien("opticien"), true);
  assert.equal(valeurFactureParOpticien("L’Opticien facture lui-même sur le portail"), true);
  assert.equal(valeurFactureParOpticien("miya"), false);
  assert.equal(valeurFactureParOpticien(CHOIX_FACTURATION_PORTAIL[0]), false);
  assert.equal(valeurFactureParOpticien(""), false);
  assert.equal(valeurFactureParOpticien(undefined), false);
  assert.equal(valeurFactureParOpticien(42), false);
});

test("plateforme : reconnue par son identifiant ou par son nom, avec tolérance « Mercer » / « Mercer Pro Santé »", () => {
  assert.equal(factureParOpticien(MERCER, cartes), true);
  assert.equal(factureParOpticien({ id: MERCER }, cartes), true);
  for (const nom of ["Mercer", "Mercer Pro Santé", "MERCER PRO SANTE", "Mercer Pro-Santé", "Mercer ProSanté", "mercer pro santé"]) {
    assert.equal(factureParOpticien(nom, cartes), true, nom);
  }
  // Autres plateformes : Miya facture comme avant (réglée « Miya », ou pas réglée du tout)
  for (const nom of ["Almerys", "Viamedis", "Santéclair", "", "Pro Santé", "Mer"]) assert.equal(factureParOpticien(nom, cartes), false, nom);
  assert.equal(factureParOpticien(null, cartes), false);
  assert.equal(factureParOpticien("Mercer", []), false);
  // Un identifiant inconnu ne devient pas Mercer par hasard
  assert.equal(factureParOpticien({ id: "p-autre", nom: "Kalixia" }, cartes), false);
});

test("noms tolérants mais pas trop larges", () => {
  assert.equal(memePlateforme("Mercer", "Mercer Pro Santé"), true);
  assert.equal(memePlateforme("Mercer Pro Santé", "Mercer"), true);
  assert.equal(memePlateforme("SP Santé", "SP"), false); // deux lettres ne reconnaissent rien d'autre
  assert.equal(memePlateforme("Santéclair", "Santé"), false);
  assert.equal(memePlateforme("", "Mercer"), false);
});

test("règle d'un dossier : la plateforme nommée par le dossier (ou sa mutuelle), avec le nom du catalogue", () => {
  assert.deepEqual(regleFacturationPortail({ plateformes: ["Mercer"], mutuelles: ["Humanis"] }, cartes),
    { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé", "Mercer"] });
  assert.deepEqual(regleFacturationPortail({ plateformes: ["Mercer Pro Santé"] }, cartes),
    { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé"] });
  assert.equal(regleFacturationPortail({ plateformes: ["Almerys"], mutuelles: ["MGEN"] }, cartes), null);
  assert.equal(regleFacturationPortail({ plateformes: [] }, cartes), null);
  assert.equal(regleFacturationPortail({ plateformes: [], mutuelles: ["Mercer"] }, cartes)?.plateforme, "Mercer Pro Santé");
});

test("lecture des cartes : seulement celles qui ont le réglage, avec le nom ; erreur de lecture = null (rien ne change)", async () => {
  const db = (erreur = false) => ({
    from: (table: string) => {
      const r = table === "cartes_catalogue"
        ? { data: [{ plateforme_id: MERCER, reponses: { facturation_portail: OPTICIEN } }, { plateforme_id: "p-viamedis", reponses: { canal: "x" } }], error: erreur ? { message: "x" } : null }
        : { data: [{ id: MERCER, nom: "Mercer Pro Santé" }], error: null };
      const q = { select: () => q, not: () => q, is: () => q, then: (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok) };
      return q;
    },
  });
  assert.deepEqual(await chargerFacturationPortail(db()), [{ plateforme_id: MERCER, nom: "Mercer Pro Santé", reponses: { facturation_portail: OPTICIEN } }]);
  assert.equal(await chargerFacturationPortail(db(true)), null);
});
