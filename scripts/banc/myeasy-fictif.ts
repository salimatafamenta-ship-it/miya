import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { proposerProcedure, type PlanProcedure } from "../../lib/procedures/moteur";

export const COMPTE_FICTIF = "magasin-essai:compte-essai";
export const planMyEasyFictif = proposerProcedure("myeasy-fictif-v1", [
  { type: "verifier", cible: { role: "heading", nom: "Recherche client fictive" } },
  { type: "saisir", cible: { role: "textbox", nom: "Référence client fictive" }, variable: "reference" },
  { type: "rechercher", cible: { role: "button", nom: "Rechercher" }, resultat: { role: "status", nom: "Résultat" } },
])!.plan satisfies PlanProcedure;

export async function servirMyEasyFictif() {
  const serveur = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method !== "GET" || url.pathname !== "/") { res.writeHead(404).end(); return; }
    const recherche = url.searchParams.get("reference");
    const etat = recherche === null ? "" : recherche === "ESSAI-1" ? "unique" : recherche === "ESSAI-2" ? "multiple" : "absent";
    const compte = url.searchParams.has("autre-compte") ? "autre" : COMPTE_FICTIF;
    const bouton = `<button data-miya-resultat="Résultat">${url.searchParams.has("derive") ? "Trouver" : "Rechercher"}</button>`;
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="fr"><body data-miya-compte="${compte}">
      <h1>Recherche client fictive</h1>
      <form method="get" action="/"><label>Référence client fictive <input name="reference" data-miya-variable="reference" aria-label="Référence client fictive"></label>${bouton}</form>
      ${etat && `<output aria-label="Résultat" data-resultat="${etat}">${etat}</output>`}
      </body></html>`);
  });
  await new Promise<void>((resolve) => serveur.listen(0, "127.0.0.1", resolve));
  return { serveur, url: `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/` };
}
