// Un scan lourd n'est plus une impasse : les documents trop lourds pour l'hébergeur partent à part (lib/envoi-direct.ts),
// puis le serveur les remet à leur place. Tests GRATUITS, données fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CHAMP_A_PART, cheminAPart, cheminAPartValide, fichiersAEnvoyerAPart, formulaireAvecDocumentsAPart, LIMITE_DOCUMENT, lireDocumentsAPart,
  messageDepotEchoue, messageDocumentTropLourd, MESSAGE_REPRISE_ECHOUEE, nomSur, remettreAuxPlaces, typeAccepte, typeDuFichier, verifierDemandes,
} from "../lib/envoi-direct";
import { LIMITE_ENVOI, poidsEnvoi } from "../lib/envoi-formulaire";

const Mo = 1024 * 1024;
const MAGASIN = "b0000000-0000-4000-8000-000000000002";
const AUTRE = "a0000000-0000-4000-8000-000000000001";
const ID = "c1111111-2222-4333-8444-555555555555";
const fichier = (octets: number, nom = "scan.pdf", type = "application/pdf") => new File([new Uint8Array(octets).fill(7)], nom, { type });

test("rien ne change pour un envoi ordinaire : seuls les envois trop lourds passent par le dépôt à part", () => {
  const places = [{ cle: "pieces", index: 0, taille: 2 * Mo }, { cle: "pieces", index: 1, taille: 1 * Mo }];
  assert.deepEqual(fichiersAEnvoyerAPart(places, 3 * Mo), []);
  assert.deepEqual(fichiersAEnvoyerAPart(places, LIMITE_ENVOI), []);
});

test("un scan de 5 Mo part à part ; ensuite, seulement les plus lourds jusqu'à ce que le reste passe", () => {
  // Le cas de l'opticienne : un seul PDF lourd
  assert.deepEqual(fichiersAEnvoyerAPart([{ cle: "pieces", index: 0, taille: 5 * Mo }], 5 * Mo + 2000).map((f) => f.index), [0]);
  // Plusieurs pièces : la plus lourde d'abord, les petites restent dans l'envoi habituel
  const places = [
    { cle: "pieces", index: 0, taille: 700 * 1024 },
    { cle: "ordonnance_lunettes", index: 0, taille: 3 * Mo },
    { cle: "pieces", index: 1, taille: 2 * Mo },
    { cle: "pieces", index: 2, taille: 0 },
  ];
  const choisis = fichiersAEnvoyerAPart(places, 5.7 * Mo + 3000);
  assert.deepEqual(choisis.map((f) => `${f.cle}:${f.index}`), ["ordonnance_lunettes:0"]);
  assert.deepEqual(fichiersAEnvoyerAPart(places, 8 * Mo).map((f) => `${f.cle}:${f.index}`), ["ordonnance_lunettes:0", "pieces:1"]);
  assert.deepEqual(fichiersAEnvoyerAPart(places, 10 * Mo).map((f) => `${f.cle}:${f.index}`), ["ordonnance_lunettes:0", "pieces:1", "pieces:0"]);
});

test("le formulaire qui part : un champ vide à la place de chaque document mis à part, les types des pièces restent alignés", () => {
  const f = new FormData();
  f.append("nom", "ESSAI");
  f.append("pieces", fichier(10, "carte.jpg", "image/jpeg"));
  f.append("pieces_type", "Carte mutuelle");
  f.append("pieces", fichier(5 * Mo, "ordonnance.pdf"));
  f.append("pieces_type", "Ordonnance");
  f.set("ordonnance_lunettes", fichier(10, "lunettes.jpg", "image/jpeg"));
  const docs = [{ cle: "pieces", index: 1, chemin: cheminAPart(MAGASIN, ID, "ordonnance.pdf"), nom: "ordonnance.pdf", type: "application/pdf" }];
  const sortant = formulaireAvecDocumentsAPart(f, docs);
  const pieces = sortant.getAll("pieces");
  assert.equal(pieces.length, 2);
  assert.equal((pieces[0] as File).name, "carte.jpg");
  assert.equal(pieces[1], "");
  assert.deepEqual(sortant.getAll("pieces_type"), ["Carte mutuelle", "Ordonnance"]);
  assert.equal((sortant.get("ordonnance_lunettes") as File).name, "lunettes.jpg");
  assert.deepEqual(lireDocumentsAPart(sortant.get(CHAMP_A_PART)), docs);
  // Ce qui part reste sous la limite de l'hébergeur
  assert.ok(poidsEnvoi(sortant) < 4096, `poids ${poidsEnvoi(sortant)}`);
});

test("côté serveur : chaque document revient à sa place, comme s'il était venu avec le formulaire", () => {
  const recu = new FormData();
  recu.append("pieces", fichier(10, "carte.jpg", "image/jpeg"));
  recu.append("pieces_type", "Carte mutuelle");
  recu.append("pieces", "");
  recu.append("pieces_type", "Ordonnance");
  recu.set("ordonnance_lentilles", "");
  const ordonnance = fichier(5 * Mo, "ordonnance.pdf");
  const lentilles = fichier(4.5 * Mo, "lentilles.pdf");
  assert.equal(remettreAuxPlaces(recu, [{ cle: "pieces", index: 1, fichier: ordonnance }, { cle: "ordonnance_lentilles", index: 0, fichier: lentilles }]), true);
  const pieces = recu.getAll("pieces") as File[];
  assert.deepEqual(pieces.map((p) => p.name), ["carte.jpg", "ordonnance.pdf"]);
  assert.equal(pieces[1].size, 5 * Mo);
  assert.deepEqual(recu.getAll("pieces_type"), ["Carte mutuelle", "Ordonnance"]);
  assert.equal((recu.get("ordonnance_lentilles") as File).name, "lentilles.pdf");
  // Une place qui n'est pas un champ vide (formulaire abîmé) : rien n'est remplacé
  const abime = new FormData();
  abime.append("pieces", "texte");
  assert.equal(remettreAuxPlaces(abime, [{ cle: "pieces", index: 0, fichier: ordonnance }]), false);
  assert.equal(abime.get("pieces"), "texte");
  assert.equal(remettreAuxPlaces(new FormData(), [{ cle: "pieces", index: 0, fichier: ordonnance }]), false);
});

test("emplacements : seulement le dépôt provisoire de ce magasin, jamais un autre magasin ni un document déjà rangé", () => {
  const chemin = cheminAPart(MAGASIN, ID, "Ordonnance Élodie (scan).pdf");
  assert.equal(chemin, `${MAGASIN}/envoi/${ID}-Ordonnance_Elodie_scan_.pdf`);
  assert.equal(cheminAPartValide(chemin, MAGASIN), true);
  assert.equal(cheminAPartValide(chemin, AUTRE), false);
  assert.equal(cheminAPartValide(`${MAGASIN}/${ID}-scan.pdf`, MAGASIN), false); // un document rangé
  assert.equal(cheminAPartValide(`${MAGASIN}/depot/${ID}-scan.pdf`, MAGASIN), false); // les dépôts du robot
  assert.equal(cheminAPartValide(`${MAGASIN}/envoi/${ID}-../x.pdf`, MAGASIN), false);
  assert.equal(cheminAPartValide(`${MAGASIN}/envoi/${ID}-a/b.pdf`, MAGASIN), false);
  assert.equal(cheminAPartValide(chemin, ".*"), false);
  assert.equal(nomSur("../../secret"), "secret");
  assert.equal(nomSur("   "), "document");
  assert.ok(nomSur("x".repeat(300) + ".pdf").length <= 80);
  assert.ok(nomSur("x".repeat(300) + ".pdf").endsWith(".pdf"));
});

test("liste des documents à part : abîmée ou trop longue, elle est refusée", () => {
  assert.equal(lireDocumentsAPart(null), null);
  assert.equal(lireDocumentsAPart("pas du json"), null);
  assert.equal(lireDocumentsAPart("[]"), null);
  assert.equal(lireDocumentsAPart(JSON.stringify([{ cle: "pieces", index: -1, chemin: "x", nom: "a", type: "application/pdf" }])), null);
  assert.equal(lireDocumentsAPart(JSON.stringify(Array.from({ length: 13 }, (_, i) => ({ cle: "pieces", index: i, chemin: "x", nom: "a", type: "application/pdf" })))), null);
  // Un type inconnu n'est pas repris tel quel
  assert.equal(lireDocumentsAPart(JSON.stringify([{ cle: "pieces", index: 0, chemin: "x", nom: "a", type: "text/html" }]))?.[0].type, "application/octet-stream");
});

test("demandes du navigateur : photos et PDF seulement, 20 Mo au plus par document, 12 au plus", () => {
  assert.deepEqual(verifierDemandes([{ nom: "scan.pdf", taille: 5 * Mo, type: "application/pdf" }]), { demandes: [{ nom: "scan.pdf", taille: 5 * Mo, type: "application/pdf" }] });
  assert.ok("erreur" in verifierDemandes([]));
  assert.ok("erreur" in verifierDemandes("x"));
  assert.ok("erreur" in verifierDemandes(Array.from({ length: 13 }, () => ({ nom: "a.pdf", taille: 10, type: "application/pdf" }))));
  const html = verifierDemandes([{ nom: "page.html", taille: 10, type: "text/html" }]);
  assert.ok("erreur" in html && /ni une photo ni un PDF/.test(html.erreur));
  const lourd = verifierDemandes([{ nom: "scan.pdf", taille: LIMITE_DOCUMENT + 1, type: "application/pdf" }]);
  assert.ok("erreur" in lourd && lourd.erreur === messageDocumentTropLourd("scan.pdf", LIMITE_DOCUMENT + 1));
  assert.equal(typeAccepte("image/heic"), true);
  assert.equal(typeAccepte("application/pdf"), true);
  assert.equal(typeAccepte(""), false);
  assert.equal(typeDuFichier({ name: "SCAN.PDF", type: "" }), "application/pdf");
  assert.equal(typeDuFichier({ name: "photo.jpg", type: "" }), "image/jpeg");
  assert.equal(typeDuFichier({ name: "carte.png", type: "image/png" }), "image/png");
});

test("messages : le poids, que rien n'est parti, quoi faire ; sans jargon", () => {
  const m = messageDocumentTropLourd("ordonnance.pdf", 25 * Mo);
  assert.match(m, /« ordonnance\.pdf » pèse 25,0 Mo/);
  assert.match(m, /20,0 Mo au plus/);
  assert.match(m, /Rien n’a été envoyé/);
  assert.match(m, /prenez chaque page en photo/);
  for (const t of [m, messageDepotEchoue("scan.pdf"), MESSAGE_REPRISE_ECHOUEE]) assert.doesNotMatch(t, /error|server|upload|storage|bucket|token/i);
  assert.match(messageDepotEchoue(""), /« Un document »/);
});

test("code : la vente et la fiche du dossier reprennent les documents envoyés à part, avec le client du compte connecté", () => {
  const lire = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
  // lancerVente : la reprise vient juste après la connexion, avant tout contrôle
  assert.match(lire("app/espace/actions.ts"),
    /export async function lancerVente\([^)]*\)[^{]*\{\s*const \{ supabase, user \} = await requireUser\(\);[\s\S]{0,200}await reprendreDocumentsAPart\(supabase, user\.id, form\);/);
  const actions = lire("app/espace/envoi-a-part/actions.ts");
  assert.match(actions, /export async function preparerEnvoiAPart[\s\S]{0,120}await requireUser\(\)/);
  assert.match(actions, /export async function ajouterDocumentsAuDossier[\s\S]{0,200}await requireUser\(\)[\s\S]{0,200}reprendreDocumentsAPart\(supabase, user\.id, form\)[\s\S]{0,400}await ajouterDocumentsDossier\(form\)/);
  // La fiche du dossier passe par l'écran protégé (plus de formulaire nu vers ajouterDocumentsDossier)
  const fiche = lire("app/espace/dossiers/[id]/page.tsx");
  assert.doesNotMatch(fiche, /action=\{ajouterDocumentsDossier\}/);
  assert.match(fiche, /<AjoutDocuments dossierId=\{d\.id\} \/>/);
  // Les écrans d'envoi passent par l'envoi à part
  for (const f of ["app/espace/vente/FormulaireVente.tsx", "app/espace/vente/PlusieursDossiers.tsx", "app/espace/dossiers/[id]/AjoutDocuments.tsx"]) {
    assert.match(lire(f), /await envoyerLesLourdsAPart\(/, f);
  }
  // Côté serveur, jamais la clé qui contourne les règles du stockage
  assert.doesNotMatch(lire("lib/envoi-direct-serveur.ts"), /createAdminClient/);
});
