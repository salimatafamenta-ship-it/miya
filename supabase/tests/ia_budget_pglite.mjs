// Test local GRATUIT de la migration 20261217_ia_budget.sql sur une base Postgres en mémoire (PGlite) :
// aucune connexion à Supabase. Lancer depuis un dossier où @electric-sql/pglite est installé :
//   node ia_budget_pglite.mjs <chemin>/20261217_ia_budget.sql <chemin>/20261217_ia_budget_down.sql
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const db = new PGlite();
let echecs = 0;
const ok = (c, m) => { console.log((c ? "OK   " : "ECHEC") + " " + m); if (!c) { echecs++; process.exitCode = 1; } };
await db.exec(`
create role service_role; create role anon; create role authenticated;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), raw_app_meta_data jsonb default '{}');
create table public.taches (id uuid primary key default gen_random_uuid(), owner_id uuid not null, titre text not null,
  detail text not null default '', type text not null default 'autre', statut text not null default 'a_faire',
  source text not null default 'agent', created_at timestamptz default now());
create table public.missions (id uuid primary key default gen_random_uuid(), statut text not null default 'en_attente');
alter table public.missions add constraint missions_statut_check check (statut in ('en_attente','terminee'));
insert into auth.users (raw_app_meta_data) values ('{"role":"admin"}'), ('{}');
insert into public.missions (statut) values ('terminee');
`);
await db.exec(readFileSync(process.argv[2], "utf8"));
await db.exec(readFileSync(process.argv[2], "utf8")); // rejouable
const q = async (s, p) => (await db.query(s, p)).rows;
const res = async (owner, op, cat, montant, mission = null) =>
  (await q("select public.ia_reserver($1, $2, 'test', $3, $4, null, $5) r", [owner, op, cat, montant, mission]))[0].r;
const fin = async (id, l) => (await q("select public.ia_finaliser($1, $2) r", [id, l]))[0].r;
const dispo = async (owner, op) => (await q("select public.ia_disponible($1, $2) r", [owner, op]))[0].r;
const ligne = (cout) => ({ route: "test", modele: "claude-opus-5-5", cout_usd: cout, tokens_entree: 100 });
const nb = async (t, w = "true") => (await q(`select count(*)::int n from public.${t} where ${w}`))[0].n;
const MAG_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", MAG_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const uuid = (c) => `${c.repeat(8)}-${c.repeat(4)}-${c.repeat(4)}-${c.repeat(4)}-${c.repeat(12)}`;

console.log("— Installation");
ok(await nb("ia_config") === 1, "une seule ligne de réglages après deux passages");
const cfg = (await q("select marge, plafond_magasin_usd from public.ia_config"))[0];
ok(Number(cfg.marge) === 1 && Number(cfg.plafond_magasin_usd) === 2, "marge 1 (borne haute seule), plafond magasin 2 $ (provisoire)");
ok((await q("select statut from public.missions"))[0].statut === "terminee", "missions existantes conservées");
await q("update public.missions set statut = 'pause_budget'"); ok(true, "statut pause_budget accepté");
await q("update public.missions set statut = 'terminee'");
let echec = false; try { await q("update public.ia_config set marge = 0.5"); } catch { echec = true; }
ok(echec, "marge < 1 refusée (on ne peut pas réserver moins que la borne haute)");

console.log("— Point 4 : plafond cumulé par opération, catégorie figée au premier appel");
const op = uuid("1");
let r1 = await res(MAG_A, op, "mission:annuler_pec", 0.2, op); ok(r1.ok, "mission simple (0,25 $) : 0,20 réservé");
let r2 = await res(MAG_A, op, "mission:annuler_pec", 0.1, op); ok(!r2.ok && r2.raison === "operation", "réservations simultanées au-delà du plafond refusées");
await fin(r1.id, { ...ligne(0.05), operation_id: op });
ok(await nb("ia_reservations") === 0, "réservation retirée après finalisation");
r2 = await res(MAG_A, op, "mission:annuler_pec", 0.1, op); ok(r2.ok, "après coût réel (0,05) la place se libère");
await fin(r2.id, ligne(0.1));
// Le robot ne peut pas changer de catégorie en cours de route (ex. se déclarer « découverte » pour avoir 3 $)
let r3 = await res(MAG_A, op, "decouverte", 0.2, op);
ok(!r3.ok && r3.raison === "operation" && r3.categorie === "simple", "catégorie figée au premier appel : « découverte » ignorée ensuite");
// Changement de campagne (« reprise » après nouvelle campagne) : la dépense de l'opération est toujours comptée
await q("update public.ia_config set campagne_debut = now() + interval '1 second'");
await new Promise((r) => setTimeout(r, 1100));
r3 = await res(MAG_A, op, "mission:annuler_pec", 0.2, op);
ok(!r3.ok && r3.raison === "operation", "nouvelle campagne : le plafond de l'opération n'est PAS remis à zéro");
let d = await dispo(MAG_A, op);
ok(d.installe && Math.abs(d.operation - 0.1) < 1e-9, "ia_disponible : reste 0,10 $ sur l'opération (" + d.operation + ")");
// Seule la créatrice augmente le plafond : supplément
await q("insert into public.ia_supplements (operation_id, montant_usd, accorde_par, motif) values ($1, 0.5, $2, 'test')", [op, MAG_B]);
r3 = await res(MAG_A, op, "mission:annuler_pec", 0.2, op); ok(r3.ok, "après supplément de 0,50 $ accordé : reprise autorisée");
await fin(r3.id, ligne(0.2));
echec = false; try { await q("insert into public.ia_supplements (operation_id, montant_usd, accorde_par) values ($1, 500, $2)", [op, MAG_B]); } catch { echec = true; }
ok(echec, "supplément > 100 $ refusé");
echec = false; try { await q("insert into public.ia_supplements (operation_id, montant_usd, accorde_par) values ($1, 1, $2)", [uuid("9"), MAG_B]); } catch { echec = true; }
ok(echec, "supplément pour une opération inconnue refusé");
const op2 = uuid("2");
const a = await res(null, op2, "mission:inconnue", 0.6); const b = await res(null, op2, "mission:inconnue", 0.5);
ok(a.ok && !b.ok && b.categorie === "standard", "clé inconnue → plafond standard (1 $)");
await fin(a.id, ligne(0.6));
const op3 = uuid("3");
const c3 = await res(null, op3, "mission:dossier_pec_complet", 1.2); ok(c3.ok, "mission complexe : plafond 2 $");
await fin(c3.id, ligne(0.3));

console.log("— Point 5 : plafond par magasin");
await q("update public.ia_config set campagne_budget_usd = 100, campagne_debut = now() - interval '1 hour'");
const dep = (await q("select coalesce(sum(cout_usd),0)::float8 s from public.ia_consommation where owner_id = $1", [MAG_A]))[0].s;
let m1 = await res(MAG_A, uuid("4"), "complexe", 2 - dep - 0.01); ok(m1.ok, `magasin A : réservé jusqu'à 2 $ (déjà ${dep.toFixed(2)} dépensés)`);
let m2 = await res(MAG_A, uuid("5"), "complexe", 0.05); ok(!m2.ok && m2.raison === "magasin", "magasin A : au-delà de 2 $ → refus « magasin »");
let m3 = await res(MAG_B, uuid("6"), "complexe", 0.05); ok(m3.ok, "magasin B : non concerné par le plafond de A");
await q(`update public.ia_config set plafonds_magasins = jsonb_build_object('${MAG_A}', 3)`);
m2 = await res(MAG_A, uuid("5"), "complexe", 0.05); ok(m2.ok, "exception par magasin (3 $) appliquée");
d = await dispo(MAG_A, null); ok(d.magasin !== null && d.magasin < 1.01, "ia_disponible : reste du magasin calculé");
for (const r of [m1, m2, m3]) await fin(r.id, ligne(0));

console.log("— Point 3 : régularisation des dépenses non enregistrées");
const op7 = uuid("7");
const perdue = await res(MAG_B, op7, "standard", 0.4, op7);
await q("update public.ia_reservations set expire_le = now() - interval '1 minute' where id = $1", [perdue.id]);
const n = (await q("select public.ia_regulariser() n"))[0].n;
ok(n === 1, "réservation expirée régularisée");
const reg = (await q("select cout_usd::float8 c, erreur, succes from public.ia_consommation where reservation_id = $1", [perdue.id]))[0];
ok(reg && reg.c === 0.4 && reg.erreur === "non_regularise", "comptée à son montant MAXIMAL (0,40 $), jamais rendue");
d = await dispo(MAG_B, op7); ok(Math.abs(d.operation - 0.6) < 1e-9, "le plafond de l'opération reste entamé (0,60 $ restants)");
const tard = await fin(perdue.id, { ...ligne(0.07), tokens_sortie: 300 });
const remp = (await q("select cout_usd::float8 c, erreur from public.ia_consommation where reservation_id = $1", [perdue.id]))[0];
ok(tard.deja && remp.c === 0.07 && remp.erreur === null, "coût réel arrivé en retard : il remplace le montant maximal");
await fin(perdue.id, ligne(5));
ok((await q("select cout_usd::float8 c from public.ia_consommation where reservation_id = $1", [perdue.id]))[0].c === 0.07, "finalisation idempotente : un second envoi ne compte rien en plus");
ok(await nb("ia_consommation", `reservation_id = '${perdue.id}'`) === 1, "une seule ligne par réservation");
// régularisation automatique au moment de réserver
const op8 = uuid("8");
const p8 = await res(MAG_B, op8, "standard", 0.9, op8);
await q("update public.ia_reservations set expire_le = now() - interval '1 minute' where id = $1", [p8.id]);
const p8b = await res(MAG_B, op8, "standard", 0.2, op8);
ok(!p8b.ok && p8b.raison === "operation", "réservation expirée : régularisée à la réservation suivante, budget non rendu");

console.log("— Budget de campagne et alertes");
await q("update public.ia_config set campagne_budget_usd = 5, campagne_debut = now(), alertes_envoyees = '{}'");
let f = await fin(null, ligne(2.6)); ok(JSON.stringify(f.alertes) === "[50]", "alerte 50 %");
f = await fin(null, ligne(0.1)); ok(JSON.stringify(f.alertes) === "[]", "pas de doublon d'alerte");
f = await fin(null, ligne(1.5)); ok(JSON.stringify(f.alertes) === "[80]", "alerte 80 %");
let rc = await res(null, null, null, 0.9); ok(!rc.ok && rc.raison === "campagne", "budget de campagne : appel refusé avant dépassement");
const t = await q("select titre from public.taches order by created_at");
ok(t.every((x) => x.titre.startsWith("Budget IA")), "alertes au créateur seulement : " + t.map((x) => x.titre).join(" | "));
await q("update public.ia_config set marge = 2");
rc = await res(null, null, null, 0.45); ok(!rc.ok && Number(rc.montant) === 0.9, "multiplicateur appliqué à la borne (0,45 × 2 = 0,90)");
await q("update public.ia_config set marge = 1");

console.log("— Confidentialité et droits");
const cols = (await q("select column_name from information_schema.columns where table_name in ('ia_consommation','ia_reservations','ia_operations','ia_supplements')")).map((c) => c.column_name);
ok(!cols.some((c) => /texte|contenu|prompt|message|patient|email|mot_de_passe/.test(c)), "aucune colonne de contenu");
await fin(null, { route: "x", modele: "m", erreur: "e".repeat(500) });
ok((await q("select max(length(erreur))::int n from public.ia_consommation"))[0].n === 80, "code d'erreur tronqué à 80");
for (const fn of ["ia_reserver(uuid,uuid,text,text,numeric,numeric,uuid)", "ia_finaliser(uuid,jsonb)", "ia_disponible(uuid,uuid)", "ia_regulariser()"]) {
  const g = await q(`select has_function_privilege('authenticated','public.${fn}','execute') a, has_function_privilege('anon','public.${fn}','execute') n, has_function_privilege('service_role','public.${fn}','execute') s`);
  ok(!g[0].a && !g[0].n && g[0].s, `${fn.split("(")[0]} réservée au serveur`);
}
const rls = await q("select relname, relrowsecurity from pg_class where relname like 'ia\\_%' and relkind = 'r'");
ok(rls.length === 5 && rls.every((r) => r.relrowsecurity), "sécurité par ligne activée sur les 5 tables");

console.log("— Retour arrière");
await q("update public.missions set statut = 'pause_budget'");
await db.exec(readFileSync(process.argv[3], "utf8"));
ok((await q("select statut from public.missions"))[0].statut === "besoin_humain", "mission en pause → « besoin de vous », sans perte");
const restantes = await q("select proname from pg_proc where proname like 'ia\\_%'");
ok(restantes.length === 0, "fonctions retirées : le code refuse alors les appels (contrôle obligatoire)");
ok(await nb("ia_consommation") > 0, "historique de consommation conservé");
console.log(echecs ? `${echecs} échec(s)` : "Tous les tests SQL passent.");
