#!/usr/bin/env node
// Inventaire de non-régression : pour chaque page (et chaque mise en page), la liste des liens,
// champs de formulaire, actions serveur et boutons qu'elle contient, composants importés compris.
//
//   node scripts/inventaire.mjs            → écrit docs/inventaire.json et docs/INVENTAIRE.md
//   node scripts/inventaire.mjs --verifier → compare au fichier docs/inventaire.json de référence :
//                                            tout élément disparu fait échouer la commande.
//
// Un élément peut changer de page (ex. lien déplacé dans la barre latérale) : la vérification
// cherche d'abord sur la même page, puis dans toute l'application, et le signale.
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdirSync } from "node:fs";
import { join, dirname, relative, resolve } from "node:path";

const RACINE = resolve(dirname(new URL(import.meta.url).pathname), "..");
const verifier = process.argv.includes("--verifier");

function fichiers(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) fichiers(p, out);
    else if (/^(page|layout)\.tsx$/.test(n)) out.push(p);
  }
  return out;
}

function resoudre(depuis, spec) {
  let base;
  if (spec.startsWith("@/")) base = join(RACINE, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(depuis), spec);
  else return null;
  for (const ext of ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]) {
    const p = base + ext;
    if (existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

/** Fichiers d'interface atteints depuis une page (on s'arrête aux fichiers « lib » : pas d'interface). */
function atteints(fichier, vus = new Set()) {
  if (vus.has(fichier)) return vus;
  vus.add(fichier);
  const src = readFileSync(fichier, "utf8");
  for (const m of src.matchAll(/(?:import|from)\s+[^"';]*?["']([^"']+)["']/g)) {
    const p = resoudre(fichier, m[1]);
    if (p && p.endsWith(".tsx")) atteints(p, vus);
  }
  return vus;
}

// Texte visible d'un bouton, sans emoji ni symboles décoratifs (la refonte retire les emoji de la navigation)
const propre = (s) => s.replace(/\{[^}]*\}/g, "…").replace(/<[^>]+>/g, "")
  .replace(/[\p{Extended_Pictographic}←-⇿⊕➕️＋＋→←]/gu, "").replace(/\s+/g, " ").trim();

function extraire(src) {
  const liens = new Set(), champs = new Set(), actions = new Set(), boutons = new Set();
  for (const m of src.matchAll(/href=(?:"([^"]+)"|\{`([^`]+)`\}|\{"([^"]+)"\})/g)) liens.add((m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]+\}/g, ":var"));
  // Liens passés en données à un composant de navigation : { href: "/…", label: "…" }
  for (const m of src.matchAll(/\bhref:\s*(?:"([^"]+)"|`([^`]+)`)/g)) liens.add((m[1] ?? m[2]).replace(/\$\{[^}]+\}/g, ":var"));
  for (const m of src.matchAll(/\bname=(?:"([^"]+)"|\{"([^"]+)"\})/g)) champs.add(m[1] ?? m[2]);
  for (const m of src.matchAll(/\b(?:action|formAction|deconnexion)=\{\s*([A-Za-z_][\w]*)/g)) actions.add(m[1]);
  for (const m of src.matchAll(/<(button|BoutonConfirmer)\b(?:[^>{]|\{(?:[^{}]|\{[^{}]*\})*\})*>([\s\S]*?)<\/\1>/g)) {
    const t = propre(m[2]);
    if (t && t !== "…") boutons.add(t.slice(0, 80));
  }
  // Boutons portés par un composant (libellé passé en propriété) : FormulaireActionProtegee libelle="…",
  // FenetreAcces / FenetreAction bouton="…" (une valeur « btn … » est une classe CSS, pas un libellé)
  for (const m of src.matchAll(/\blibelle="([^"]+)"/g)) boutons.add(propre(m[1]).slice(0, 80));
  for (const m of src.matchAll(/\bbouton="([^"]+)"/g)) if (!/^btn\b/.test(m[1])) boutons.add(propre(m[1]).slice(0, 80));
  // Actions serveur importées et appelées par le composant (ex. startTransition(() => enregistrer(...)))
  for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*["'][^"']*\/actions["']/g))
    for (const n of m[1].split(",")) { const id = n.replace(/\btype\s+\w+/, "").trim().split(/\s+as\s+/).pop(); if (id && /^[a-z]\w*$/.test(id)) actions.add(id); }
  // Boutons à icône seule : leur nom est dans aria-label
  for (const m of src.matchAll(/<button\b(?:=>|[^>])*?aria-label="([^"]+)"/g)) boutons.add(propre(m[1]).slice(0, 80));
  return { liens, champs, actions, boutons };
}

function inventaire() {
  const res = {};
  for (const page of fichiers(join(RACINE, "app")).sort()) {
    const route = "/" + relative(join(RACINE, "app"), dirname(page)).replace(/\\/g, "/");
    const cle = `${route === "/." ? "/" : route} (${page.endsWith("layout.tsx") ? "layout" : "page"})`.replace("//", "/");
    const agg = { liens: new Set(), champs: new Set(), actions: new Set(), boutons: new Set(), fichiers: [] };
    for (const f of atteints(page)) {
      // Les mises en page n'embarquent pas les pages : chaque fichier est rattaché à ce qui l'importe
      const e = extraire(readFileSync(f, "utf8"));
      for (const k of ["liens", "champs", "actions", "boutons"]) e[k].forEach((v) => agg[k].add(v));
      agg.fichiers.push(relative(RACINE, f));
    }
    res[cle] = Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, [...v].sort()]));
  }
  return res;
}

const actuel = inventaire();
const REF = join(RACINE, "docs", "inventaire.json");

if (!verifier) {
  mkdirSync(join(RACINE, "docs"), { recursive: true });
  writeFileSync(REF, JSON.stringify(actuel, null, 2) + "\n");
  const md = ["# Inventaire de non-régression", "",
    "Généré par `node scripts/inventaire.mjs` à partir du code. Chaque page liste ses liens, champs de formulaire,",
    "actions serveur et boutons (composants importés compris). `npm run inventaire:verifier` échoue si l'un d'eux disparaît.", ""];
  for (const [p, v] of Object.entries(actuel)) {
    md.push(`## ${p}`, "");
    for (const [k, titre] of [["liens", "Liens"], ["champs", "Champs"], ["actions", "Actions serveur"], ["boutons", "Boutons"]])
      if (v[k].length) md.push(`- **${titre}** : ${v[k].map((x) => `\`${x}\``).join(", ")}`);
    md.push("");
  }
  writeFileSync(join(RACINE, "docs", "INVENTAIRE.md"), md.join("\n"));
  const n = Object.values(actuel).reduce((s, v) => s + v.liens.length + v.champs.length + v.actions.length + v.boutons.length, 0);
  console.log(`Inventaire écrit : ${Object.keys(actuel).length} pages et mises en page, ${n} éléments.`);
} else {
  const ref = JSON.parse(readFileSync(REF, "utf8"));
  const partout = { liens: new Set(), champs: new Set(), actions: new Set(), boutons: new Set() };
  for (const v of Object.values(actuel)) for (const k of Object.keys(partout)) v[k].forEach((x) => partout[k].add(x));
  // Remplacements explicitement prévus (cahier des charges) : ancien → nouveau
  const remplacements = existsSync(join(RACINE, "docs", "inventaire-remplacements.json"))
    ? JSON.parse(readFileSync(join(RACINE, "docs", "inventaire-remplacements.json"), "utf8")) : {};
  const manquants = [], deplaces = [];
  for (const [p, v] of Object.entries(ref)) {
    for (const k of ["liens", "champs", "actions", "boutons"]) for (const x of v[k]) {
      const ici = actuel[p]?.[k]?.includes(x);
      if (ici) continue;
      const r = remplacements[`${k}:${x}`];
      if (r && [].concat(r.par).some((par) => partout[k].has(par))) { deplaces.push(`${p} · ${k} « ${x} » → « ${[].concat(r.par).join(" | ")} » (${r.raison})`); continue; }
      if (partout[k].has(x)) deplaces.push(`${p} · ${k} « ${x} » (présent ailleurs)`);
      else manquants.push(`${p} · ${k} « ${x} »`);
    }
  }
  if (deplaces.length) console.log(`Déplacés ou remplacés (${deplaces.length}) :\n  ` + deplaces.join("\n  "));
  if (manquants.length) {
    console.error(`\nDISPARUS (${manquants.length}) :\n  ` + manquants.join("\n  "));
    process.exit(1);
  }
  console.log(`\nAucun élément disparu (${Object.keys(ref).length} pages vérifiées).`);
}
