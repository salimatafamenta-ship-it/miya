// Protections du lot 2 : bon de livraison ajouté une seule fois, e-mail envoyé une seule fois et jamais sans ses pièces,
// réponse longue de La norme gardée entière, suppressions qui disent ce qu'elles effacent. Données inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decisionAjoutStock, messagePieceIllisible } from "../lib/une-seule-fois";
import { LONGUEUR_REPONSE } from "../lib/reponses-fiche";

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
const fonction = (source: string, nom: string) => {
  const debut = source.indexOf(`export async function ${nom}(`);
  assert.ok(debut >= 0, nom);
  const fin = source.indexOf("\nexport async function ", debut + 10);
  return source.slice(debut, fin < 0 ? undefined : fin);
};

test("stock : un bon de livraison ne s'ajoute qu'une fois", () => {
  assert.equal(decisionAjoutStock([{ statut: "a_faire" }]), "reserver");
  assert.equal(decisionAjoutStock([{ statut: "fait" }]), "deja");
  assert.equal(decisionAjoutStock([{ statut: "fait" }, { statut: "a_faire" }]), "reserver");
  assert.equal(decisionAjoutStock([]), "marquer");
  assert.equal(decisionAjoutStock(null), "marquer");
  const f = fonction(lire("app/espace/actions.ts"), "ajouterAuStock");
  // La tâche est fermée (seulement si encore à faire) avant la première écriture dans le stock
  const reserve = f.indexOf('.eq("statut", "a_faire")'), ecrit = f.indexOf('from("montures")');
  assert.ok(reserve > 0 && ecrit > reserve);
  assert.match(f, /if \(decision === "deja"\) redirect/);
  assert.match(f, /if \(!prises\?\.length\) redirect/);
});

test("e-mail : deux clics n'envoient qu'une fois, un envoi raté rouvre la tâche ou l'email", () => {
  const source = lire("app/espace/actions.ts");
  const brouillon = fonction(source, "envoyerBrouillon");
  const prise = brouillon.indexOf('.eq("statut", "a_faire").select("id")'), envoi = brouillon.indexOf("await envoyerEmail(");
  assert.ok(prise > 0 && envoi > prise);
  assert.match(brouillon, /catch \{\s*if \(t\) await supabase\.from\("taches"\)\.update\(\{ statut: "a_faire" \}\)/);
  const reponse = fonction(source, "repondreEmail");
  const pris = reponse.indexOf('.eq("statut", "a_traiter").select("id")'), envoi2 = reponse.indexOf("await envoyerEmail(");
  assert.ok(pris > 0 && envoi2 > pris);
  assert.match(reponse, /if \(!pris\?\.length\)/);
  assert.match(reponse, /update\(\{ statut: "a_traiter" \}\)[\s\S]{0,60}throw erreur/);
  // Le bouton est bloqué pendant l'envoi et le refus s'affiche
  const carte = lire("components/Tache.tsx");
  assert.match(carte, /<form action=\{envoyer\}/);
  assert.match(carte, /<button disabled=\{pending\}[^>]*>Envoyer l'email</);
  assert.match(carte, /role="alert">\{erreurEnvoi\}/);
});

test("e-mail : une pièce jointe illisible arrête l'envoi et nomme la pièce", () => {
  const m = messagePieceIllisible(["Ordonnance Exemple.pdf"]);
  assert.match(m, /n'est pas parti/);
  assert.match(m, /« Ordonnance Exemple\.pdf »/);
  assert.match(messagePieceIllisible(["a.pdf", "b.pdf"]), /« a\.pdf », « b\.pdf »/);
  const brouillon = fonction(lire("app/espace/actions.ts"), "envoyerBrouillon");
  const refus = brouillon.indexOf("return { erreur: messagePieceIllisible(illisibles) }"), envoi = brouillon.indexOf("await envoyerEmail(");
  assert.ok(refus > 0 && envoi > refus);
  assert.match(brouillon, /else illisibles\.push\(/);
});

test("La norme : une réponse écrite à la main n'est plus coupée à 200 caractères", () => {
  assert.equal(LONGUEUR_REPONSE, 8000);
  const tableau = lire("app/espace/admin/former/TableauNorme.tsx");
  assert.doesNotMatch(tableau, /brouillon\.trim\(\)\.slice\(0, 200\)/);
  assert.match(tableau, /brouillon\.trim\(\)\.slice\(0, LONGUEUR_REPONSE\)/);
});

test("suppressions : la confirmation dit ce qui est effacé", () => {
  assert.match(lire("app/espace/admin/former/TableauNorme.tsx"), /Retirer la fiche « \$\{f\.nom\} » de la norme \? Toutes ses réponses seront effacées\. C’est définitif\./);
  const catalogue = lire("app/espace/admin/mutuelles/page.tsx");
  assert.match(catalogue, /Sa fiche, ses réponses et ses consignes seront effacées\. C’est définitif\./);
  assert.doesNotMatch(catalogue, /perdent seulement ce lien ; les règles/);
});
