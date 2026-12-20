#!/usr/bin/env node
// Faux Supabase LOCAL pour les captures et les tests de navigation : aucune connexion à la vraie base.
// Répond aux appels d'authentification et de données de l'application avec des données fictives
// (scripts/apercu/donnees.mjs). Les écritures sont acceptées et ignorées.
//
//   node scripts/apercu/faux-supabase.mjs            (port 54321)
//
// Le compte connecté dépend du jeton : « admin » (créatrice) ou « opticien ».
import { createServer } from "node:http";
import { PDFDocument } from "pdf-lib";
import { DONNEES, UTILISATEURS } from "./donnees.mjs";

const PORT = Number(process.env.PORT_FAUX_SUPABASE ?? 54321);

function jwt(sub) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub, role: "authenticated", exp: 4102444800, aud: "authenticated" })}.signature`;
}
export const jetonDe = (qui) => jwt(UTILISATEURS[qui].id);

function utilisateurDuJeton(req) {
  const a = req.headers.authorization ?? "";
  const t = a.replace(/^Bearer /, "");
  try {
    const sub = JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString()).sub;
    return Object.values(UTILISATEURS).find((u) => u.id === sub) ?? null;
  } catch { return null; }
}

function filtrer(lignes, params) {
  let res = lignes;
  for (const [cle, val] of params) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(cle) || cle.includes(".") || cle === "or" || cle === "and") continue;
    const [op, ...reste] = val.split(".");
    const v = reste.join(".");
    const champ = (l) => l[cle];
    if (op === "eq") res = res.filter((l) => String(champ(l)) === v);
    else if (op === "neq") res = res.filter((l) => String(champ(l)) !== v);
    else if (op === "is") res = res.filter((l) => (v === "null" ? champ(l) == null : String(champ(l)) === v));
    else if (op === "in") { const set = v.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")); res = res.filter((l) => set.includes(String(champ(l)))); }
    else if (op === "not" && reste[0] === "is") res = res.filter((l) => champ(l) != null);
    else if (op === "not" && reste[0] === "in") { const set = reste.slice(1).join(".").replace(/^\(|\)$/g, "").split(","); res = res.filter((l) => !set.includes(String(champ(l)))); }
  }
  const limite = Number(params.get("limit") ?? 0);
  return limite ? res.slice(0, limite) : res;
}

const serveur = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const corps = await new Promise((ok) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => ok(d)); });
  res.setHeader("Access-Control-Allow-Origin", "*");
  const json = (code, o, entetes = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...entetes }); res.end(req.method === "HEAD" ? undefined : JSON.stringify(o)); };

  // --- Authentification
  if (url.pathname === "/auth/v1/user") {
    const u = utilisateurDuJeton(req);
    return u ? json(200, u) : json(401, { message: "invalid token" });
  }
  if (url.pathname.startsWith("/auth/v1/")) return json(200, {});

  // --- Stockage documentaire fictif
  const fichier = /^\/storage\/v1\/object\/(?:authenticated\/)?bibliotheque-miya\/(.+)$/.exec(url.pathname);
  if (fichier && req.method === "GET") {
    const utilisateur = utilisateurDuJeton(req);
    const doc = DONNEES.documentation_plateforme.find((d) => d.fichier === fichier[1]);
    if (!doc || !utilisateur || (doc.owner_id !== utilisateur.id && doc.portee !== "generale")) {
      return json(404, { message: "Fichier fictif indisponible" });
    }
    const pdf = await PDFDocument.create();
    pdf.addPage().drawText("Document de recette Miya", { x: 50, y: 700 });
    res.writeHead(200, { "Content-Type": "application/pdf" });
    res.end(Buffer.from(await pdf.save()));
    return;
  }

  // --- Stockage : URL signées factices
  if (url.pathname.startsWith("/storage/v1/")) return json(200, { signedURL: "/robot/miya.png", signedUrl: "/robot/miya.png" });

  // L'option de recette isole les écritures nécessaires à la vérification des parcours en mémoire.
  const parcours = process.env.APERCU_POINTS_ECRITURE === "1";
  const u = utilisateurDuJeton(req);
  if (parcours && req.method === "POST" && url.pathname === "/rest/v1/rpc/composer_point_depart") {
    if (u?.app_metadata?.role !== "admin") return json(403, { message: "Créateur requis" });
    const { p_point, p_id, p_briques } = JSON.parse(corps);
    const id = p_id ?? "60000000-0000-4000-8000-000000000022";
    DONNEES.savoir_faire.push(...p_briques.map((t) => ({ ...t, owner_id: u.id, statut: "valide", updated_at: new Date().toISOString() })));
    (DONNEES.points_depart ??= []).push({ ...p_point, id, owner_id: u.id });
    return json(200, id);
  }
  if (url.pathname.startsWith("/rest/v1/rpc/")) return json(200, null);

  // --- Tables
  const m = /^\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
  if (!m) return json(404, { message: "inconnu" });
  const table = m[1];
  // Formulaires de la créatrice : table lue et écrite par le serveur seul (clé secrète), gardée en mémoire.
  // APERCU_SANS_FORMULAIRES=1 simule la base d'avant la migration (table absente).
  if (table === "formulaires") {
    if (process.env.APERCU_SANS_FORMULAIRES === "1") return json(404, { code: "PGRST205", message: "Could not find the table 'public.formulaires' in the schema cache" });
    if (!(req.headers.apikey ?? "").startsWith("faux-secret")) return json(200, []);
    if (req.method === "POST") {
      let o = {}; try { o = JSON.parse(corps || "{}"); } catch { /* vide */ }
      const recues = Array.isArray(o) ? o : [o];
      for (const x of recues) {
        const ligne = (DONNEES.formulaires ??= []).find((f) => f.cle === x.cle);
        if (ligne) Object.assign(ligne, x); else DONNEES.formulaires.push({ publie: {}, brouillon: {}, precedent: null, publie_le: null, precedent_le: null, ...x });
      }
      const l = recues.map((x) => DONNEES.formulaires.find((f) => f.cle === x.cle));
      return json(201, (req.headers.accept ?? "").includes("vnd.pgrst.object") ? l[0] : l);
    }
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    // Écritures ignorées : on renvoie ce qui a été envoyé (avec un id) pour que l'interface continue
    let o = {}; try { o = JSON.parse(corps || "{}"); } catch { /* vide */ }
    let l = Array.isArray(o) ? o : [{ id: "00000000-0000-4000-8000-000000000999", ...o }];
    if (parcours && table === "dossiers" && req.method === "PATCH" && o.champs?.parcours_points) {
      l = filtrer(DONNEES.dossiers.filter((ligne) => ligne.owner_id === u?.id), url.searchParams);
      for (const ligne of l) Object.assign(ligne, o);
    }
    if (parcours && table === "observations" && req.method === "POST" && o.agent_id === "suivi_processus") {
      (DONNEES.observations ??= []).push({ ...o, owner_id: u?.id, created_at: new Date().toISOString() });
    }
    const objet = (req.headers.accept ?? "").includes("vnd.pgrst.object");
    return json(201, objet ? l[0] : l);
  }
  const service = (req.headers.apikey ?? "").startsWith("faux-secret");
  let lignes = DONNEES[table] ?? [];
  // RLS simplifiée : un opticien ne voit que ses lignes (le créateur voit les siennes ; la clé secrète voit tout)
  if (!service && u && lignes.length && "owner_id" in lignes[0] && !["savoir_faire", "plateforme_parametres", "lecons", "robots_actifs"].includes(table)) {
    lignes = lignes.filter((l) => l.owner_id === u.id);
  }
  if (table === "documentation_plateforme") {
    lignes = (DONNEES.documentation_plateforme ?? []).filter((doc) => u && (doc.owner_id === u.id || doc.portee === "generale"));
  }
  if (table === "points_depart" && parcours) {
    lignes = (DONNEES.points_depart ?? []).filter((p) => p.owner_id === u?.id || (p.publie && p.actif && (p.magasin_id === null || p.magasin_id === u?.id)));
  }
  lignes = filtrer(lignes, url.searchParams);
  const entetes = { "Content-Range": lignes.length ? `0-${lignes.length - 1}/${lignes.length}` : "*/0" };
  if ((req.headers.accept ?? "").includes("vnd.pgrst.object")) {
    if (!lignes.length) return json(406, { code: "PGRST116", message: "0 rows" }, entetes);
    return json(200, lignes[0], entetes);
  }
  return json(200, lignes, entetes);
});

serveur.listen(PORT, () => console.log(`Faux Supabase (données fictives) sur http://localhost:${PORT}`));
