// npx tsx scripts/guide-releve.ts app/espace/acces/page.tsx … : les champs que le guide doit expliquer
import { readFileSync } from "node:fs";
import { releverChamps } from "../lib/guide/releve";
for (const f of process.argv.slice(2)) { const r = releverChamps(readFileSync(f, "utf8")); console.log(`${f}\n  noms: ${r.noms.join(", ") || "aucun"}\n  sansNom: ${r.sansNom}`); }
