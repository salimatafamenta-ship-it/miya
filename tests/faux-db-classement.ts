// Une petite base en mémoire qui répond comme le client Supabase aux requêtes du classement « À facturer sur les
// plateformes » et des fiches de « La norme » (select avec chemins JSON et alias, eq, is, in, not, order, limit,
// maybeSingle, single, insert, update). Aucune base réelle. Utilisée par tests/classement-portail-passage.test.ts et
// tests/reponses-fiche.test.ts.
import type { SupabaseClient } from "@supabase/supabase-js";

type Ligne = Record<string, unknown>;
type Filtre = (l: Ligne) => boolean;

/** Lit « details->classement->>raison » : objet JSON, puis texte au dernier « ->> ». */
function lire(l: Ligne, chemin: string): unknown {
  const morceaux = chemin.split(/->>?/);
  const texteFinal = /->>[^>]*$/.test(chemin);
  let v: unknown = l[morceaux[0].trim()];
  for (const m of morceaux.slice(1)) v = v && typeof v === "object" ? (v as Ligne)[m.trim()] : undefined;
  if (texteFinal && v != null && typeof v !== "string") return typeof v === "object" ? JSON.stringify(v) : String(v);
  return v;
}

function colonnes(sel: string, l: Ligne): Ligne {
  if (sel.trim() === "*") return { ...l };
  const sortie: Ligne = {};
  for (const brut of sel.split(",").map((x) => x.trim()).filter(Boolean)) {
    const [alias, chemin] = brut.includes(":") ? brut.split(":") : [brut.split(/->>?/).pop() as string, brut];
    sortie[alias.trim()] = lire(l, chemin.trim()) ?? null;
  }
  return sortie;
}

export class FausseBase {
  /** La base, vue comme un client Supabase par les fonctions testées. */
  get client(): SupabaseClient { return this as unknown as SupabaseClient; }
  tables: Record<string, Ligne[]> = {};
  ecritures: { table: string; quoi: "insert" | "update"; valeur: unknown }[] = [];
  /** Une table dont la lecture échoue (erreur de la base). */
  enPanne = new Set<string>();
  /** Appelée avant chaque mise à jour : sert à simuler un enregistrement concurrent. */
  avantUpdate: ((table: string) => void) | null = null;
  /** Une mise à jour qui répond « faite » sans rien changer (écriture perdue) : sert à vérifier la relecture de la liste. */
  perdreUpdate: ((table: string, maj: Ligne) => boolean) | null = null;
  /** Une ligne qu'une lecture ne rend pas (colonnes lues `sel`) : sert à simuler une facture absente de la liste. */
  masquerLecture: ((table: string, ligne: Ligne, sel: string) => boolean) | null = null;
  /** L'erreur rendue par une lecture (colonnes lues `sel`), ou null : sert à simuler une colonne pas encore créée. */
  erreurLecture: ((table: string, sel: string) => unknown) | null = null;
  /** Les valeurs par défaut des colonnes, comme la base les pose (supabase/schema.sql). */
  defauts: Record<string, Ligne> = { taches: { statut: "a_faire", detail: "", lien: {} }, observations: {} };
  private n = 0;

  constructor(tables: Record<string, Ligne[]> = {}) {
    for (const [t, l] of Object.entries(tables)) this.tables[t] = l.map((x) => structuredClone(x));
  }
  lignes(t: string) { return (this.tables[t] ??= []); }

  from(table: string) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const base = this;
    const filtres: Filtre[] = [];
    let mode: "select" | "update" | "insert" = "select";
    let sel = "*", retour: string | null = null, limite = Infinity, unique: "maybe" | "single" | null = null;
    let maj: Ligne | null = null, ajout: Ligne[] = [];
    const b = {
      select(s = "*") { if (mode === "select") sel = s; else retour = s; return b; },
      eq(c: string, v: unknown) { filtres.push((l) => { const x = lire(l, c); return x != null && String(x) === String(v); }); return b; },
      neq(c: string, v: unknown) { filtres.push((l) => String(lire(l, c)) !== String(v)); return b; },
      is(c: string, v: null) { filtres.push((l) => (v === null ? lire(l, c) == null : lire(l, c) === v)); return b; },
      in(c: string, vs: unknown[]) { filtres.push((l) => vs.map(String).includes(String(lire(l, c)))); return b; },
      not(c: string, op: string, v: unknown) {
        if (op === "is") filtres.push((l) => lire(l, c) != null);
        else if (op === "in") { const vs = String(v).replace(/[()]/g, "").split(","); filtres.push((l) => !vs.includes(String(lire(l, c)))); }
        else filtres.push((l) => String(lire(l, c)) !== String(v));
        return b;
      },
      gt(c: string, v: number) { filtres.push((l) => Number(lire(l, c)) > v); return b; },
      // « like » de la base : % pour n'importe quelle suite de caractères, _ pour un caractère
      like(c: string, motif: string) {
        const re = new RegExp(`^${motif.split("").map((x) => (x === "%" ? ".*" : x === "_" ? "." : x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("")}$`, "s");
        filtres.push((l) => re.test(String(lire(l, c) ?? "")));
        return b;
      },
      // Dates ISO (comparées comme du texte) ou nombres
      gte(c: string, v: unknown) {
        filtres.push((l) => { const x = lire(l, c); return x != null && (typeof v === "number" ? Number(x) >= v : String(x) >= String(v)); });
        return b;
      },
      contains() { return b; },
      or() { return b; },
      order() { return b; },
      limit(n: number) { limite = n; return b; },
      range() { return b; },
      maybeSingle() { unique = "maybe"; return b; },
      single() { unique = "single"; return b; },
      update(v: Ligne) { mode = "update"; maj = v; return b; },
      insert(v: Ligne | Ligne[]) { mode = "insert"; ajout = Array.isArray(v) ? v : [v]; return b; },
      then(ok: (r: { data: unknown; error: unknown }) => unknown, ko?: (e: unknown) => unknown) {
        return Promise.resolve().then(() => b.executer()).then(ok, ko);
      },
      executer(): { data: unknown; error: unknown } {
        if (base.enPanne.has(table)) return { data: null, error: { message: "panne" } };
        const lignes = base.lignes(table);
        if (mode === "insert") {
          const faites = ajout.map((x) => ({ id: `${table}-${++base.n}`, created_at: new Date(Date.now() + base.n).toISOString(), ...base.defauts[table], ...structuredClone(x) }));
          lignes.push(...faites);
          base.ecritures.push({ table, quoi: "insert", valeur: ajout });
          const data = retour ? faites.map((x) => colonnes(retour as string, x)) : null;
          return { data: unique && data ? data[0] : data, error: null };
        }
        if (mode === "update") {
          base.avantUpdate?.(table);
          const cibles = lignes.filter((l) => filtres.every((f) => f(l)));
          if (!base.perdreUpdate?.(table, maj as Ligne)) for (const l of cibles) Object.assign(l, structuredClone(maj));
          if (cibles.length) base.ecritures.push({ table, quoi: "update", valeur: maj });
          return { data: retour ? cibles.map((x) => colonnes(retour as string, x)) : null, error: null };
        }
        const erreur = base.erreurLecture?.(table, sel);
        if (erreur) return { data: null, error: erreur };
        const trouvees = lignes.filter((l) => filtres.every((f) => f(l)) && !base.masquerLecture?.(table, l, sel)).slice(0, limite).map((l) => colonnes(sel, l));
        if (unique) return { data: trouvees[0] ?? null, error: unique === "single" && !trouvees.length ? { message: "aucune" } : null };
        return { data: trouvees, error: null };
      },
    };
    return b;
  }
}
