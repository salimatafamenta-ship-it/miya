import Link from "next/link";
import { Bell, ChevronRight, CornerDownRight, FolderOpen, Plus, Search, Trash2 } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { ETAPES, ETAPE_LIBELLE } from "@/lib/dossiers";
import { Tableau, type CarteDossier } from "./Tableau";

const nettoyer = (s: string) => s.replace(/[%_,()*"\\]/g, "").trim();
const LIMITE = 500;

const date = (iso: string) => new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
const euros = (v?: string) => {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n) : String(v);
};

/** Étape : libellé sobre ; seule l'attente de document (attention) et le payé (succès) sont colorés. */
const TON: Record<string, string> = { attente_document: "attention", paye: "succes" };
function EtapeChip({ etape }: { etape: string }) {
  return <span className={`chip ${TON[etape] ?? ""}`}>{ETAPE_LIBELLE[etape] ?? etape}</span>;
}

/** O02 — Dossiers clients : liste (cartes sur téléphone) ou Kanban, recherche, filtres, sous-dossiers. */
export default async function DossiersPage({ searchParams }: {
  searchParams: Promise<{ vue?: string; nom?: string; q?: string; etape?: string; clos?: string; corbeille?: string }>;
}) {
  const { vue = "liste", nom = "", q = "", etape = "", clos, corbeille } = await searchParams;
  const { supabase } = await requireUser();

  let req = supabase.from("dossiers")
    .select("id, titre, type, parent_id, etape, resume, champs, updated_at, taches(count)")
    .eq("taches.statut", "a_faire")
    .order("updated_at", { ascending: false }).limit(LIMITE);
  if (!clos && !etape) req = req.not("etape", "in", "(clos,sans_suite)");
  if (nettoyer(nom)) req = req.ilike("titre", `%${nettoyer(nom)}%`);
  if (nettoyer(q)) {
    const m = nettoyer(q);
    req = req.or(`titre.ilike.%${m}%,resume.ilike.%${m}%,type.ilike.%${m}%,champs->>mutuelle.ilike.%${m}%,champs->>numero_pec.ilike.%${m}%`);
  }
  if (etape) req = req.eq("etape", etape);
  const { data, error } = await req;

  const dossiers: (CarteDossier & { type: string; parent_id: string | null })[] = (data ?? []).map((d) => ({
    id: d.id, titre: d.titre, type: d.type ?? "Lunettes", parent_id: d.parent_id, etape: d.etape, resume: d.resume ?? "",
    champs: (d.champs ?? {}) as Record<string, string>, updated_at: d.updated_at,
    taches: (d.taches as { count: number }[] | null)?.[0]?.count ?? 0,
  }));

  // Chaque sous-dossier s'affiche sous son dossier principal
  const ids = new Set(dossiers.map((d) => d.id));
  const titres = new Map(dossiers.map((d) => [d.id, d.titre]));
  const enfants = new Map<string, typeof dossiers>();
  for (const d of dossiers) if (d.parent_id && ids.has(d.parent_id)) enfants.set(d.parent_id, [...(enfants.get(d.parent_id) ?? []), d]);
  const lignes = dossiers.filter((d) => !d.parent_id || !ids.has(d.parent_id))
    .flatMap((d) => [{ d, sous: false }, ...(enfants.get(d.id) ?? []).map((e) => ({ d: e, sous: true }))]);

  const filtre = !!(nom || q || etape || clos);
  const tronque = dossiers.length >= LIMITE;
  const lien = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries({ vue, nom, q, etape, clos, ...p })) if (v) s.set(k, v);
    return `/espace/dossiers?${s}`;
  };
  const nombre = tronque ? `${LIMITE} premiers dossiers affichés` : `${dossiers.length} dossier${dossiers.length > 1 ? "s" : ""}${clos || etape ? "" : " en cours"}`;
  const vide = <span className="vide">—</span>;

  return (
    <div className="page dossiers-page">
      <header className="page-tete">
        <div>
          <h1>Dossiers clients</h1>
          <p className="page-sous">{error ? "Chargement impossible" : `${nombre} · Suivez chaque étape, de la PEC au paiement.`}</p>
        </div>
        <div className="actions-ligne">
          <Link href="/espace/dossiers/corbeille" className="btn secondaire"><Trash2 size={18} strokeWidth={1.75} aria-hidden />Corbeille</Link>
          <Link href="/espace/vente" className="btn primaire"><Plus size={20} strokeWidth={1.75} aria-hidden />Nouvelle vente</Link>
        </div>
      </header>
      {corbeille && <p className="notice" role="status">Dossier mis à la corbeille. Vous pouvez le restaurer depuis la <Link href="/espace/dossiers/corbeille">corbeille</Link>.</p>}

      <form className="filtres-dossiers" action="/espace/dossiers">
        <input type="hidden" name="vue" value={vue} />
        <div className="recherches">
          <label className="champ-recherche">
            <Search size={20} strokeWidth={1.75} aria-hidden />
            <input name="nom" defaultValue={nom} placeholder="Nom du client" aria-label="Nom du client" />
          </label>
          <label className="champ-recherche">
            <Search size={20} strokeWidth={1.75} aria-hidden />
            <input name="q" defaultValue={q} placeholder="Mutuelle, n° PEC, type…" aria-label="Recherche libre : mutuelle, n° PEC, type, résumé" />
          </label>
        </div>
        <div className="filtres-ligne2">
          <label className="champ">
            <span className="libelle">Étape</span>
            <select name="etape" defaultValue={etape}>
              <option value="">Toutes les étapes</option>
              {ETAPES.map((e) => <option key={e} value={e}>{ETAPE_LIBELLE[e]}</option>)}
            </select>
          </label>
          <label className="case">
            <input type="checkbox" name="clos" value="1" defaultChecked={!!clos} />
            Afficher les clos et sans suite
          </label>
          <button className="btn secondaire"><Search size={18} strokeWidth={1.75} aria-hidden />Appliquer</button>
          {filtre ? <Link href={`/espace/dossiers?vue=${vue}`} className="btn fantome">Réinitialiser</Link> : <span className="btn fantome filtre-inactif" aria-disabled="true">Réinitialiser</span>}
        </div>
      </form>

      <div className="dossiers-vue"><div className="segment" role="group" aria-label="Affichage">
        <Link href={lien({ vue: "liste" })} aria-current={vue === "liste" ? "true" : undefined}>Liste</Link>
        <Link href={lien({ vue: "tableau" })} aria-current={vue === "tableau" ? "true" : undefined}>Kanban</Link>
      </div><span className="dossiers-compteur">{error ? "Chargement impossible" : nombre}</span></div>

      {error ? (
        <div className="etat erreur" role="alert">
          <h3>Les dossiers n&apos;ont pas pu être chargés.</h3>
          <p>Ce n&apos;est pas une liste vide. Réessayez dans un instant.</p>
          <Link href={lien({})} className="btn secondaire">Réessayer</Link>
        </div>
      ) : !lignes.length ? (
        <div className="etat">
          <FolderOpen size={28} strokeWidth={1.75} aria-hidden />
          <h3>{filtre ? "Aucun dossier ne correspond à ces filtres." : "Aucun dossier en cours."}</h3>
          {filtre
            ? <Link href={`/espace/dossiers?vue=${vue}`} className="btn secondaire">Réinitialiser les filtres</Link>
            : <Link href="/espace/vente" className="btn primaire"><Plus size={20} strokeWidth={1.75} aria-hidden />Nouvelle vente</Link>}
        </div>
      ) : vue === "tableau" ? (
        <Tableau dossiers={dossiers} />
      ) : (
        <>
          {/* Ordinateur : tableau complet, 9 colonnes */}
          <div className="table-cadre">
            <table className="table-dossiers">
              <thead>
                <tr>
                  <th scope="col">Client</th><th scope="col">Type</th><th scope="col">Étape</th><th scope="col">Mutuelle</th>
                  <th scope="col">Offre</th><th scope="col" className="montant">RAC</th><th scope="col">Où en est-on</th>
                  <th scope="col">À faire</th><th scope="col">Mis à jour</th>
                </tr>
              </thead>
              <tbody>
                {lignes.map(({ d, sous }) => (
                  <tr key={d.id} className={sous ? "sous-dossier" : ""}>
                    <td>
                      <Link href={`/espace/dossiers/${d.id}`} className="lien-ligne">
                        {sous && <CornerDownRight size={16} strokeWidth={1.75} aria-label="Sous-dossier de" />}
                        {d.titre}
                      </Link>
                    </td>
                    <td>{d.type}</td>
                    <td><EtapeChip etape={d.etape} /></td>
                    <td>{d.champs.mutuelle || vide}</td>
                    <td>{d.champs.offre || vide}</td>
                    <td className="montant">{euros(d.champs.reste_a_charge) ?? vide}</td>
                    <td className="resume">{d.resume || vide}</td>
                    <td>{d.taches > 0 ? <span className="a-faire"><Bell size={16} strokeWidth={1.75} aria-hidden />{d.taches} tâche{d.taches > 1 ? "s" : ""}</span> : vide}</td>
                    <td className="date">{date(d.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Téléphone : une carte par dossier, toutes les colonnes restent lisibles */}
          <ul className="cartes-dossiers">
            {lignes.map(({ d, sous }) => (
              <li key={d.id}>
                <Link href={`/espace/dossiers/${d.id}`} className={`carte-dossier${sous ? " sous-dossier" : ""}`}>
                  <span className="carte-titre">
                    <span>
                      <strong>{d.titre}</strong>
                      {sous && <small><CornerDownRight size={14} strokeWidth={1.75} aria-hidden />Sous-dossier de {titres.get(d.parent_id ?? "")}</small>}
                    </span>
                    <ChevronRight size={20} strokeWidth={1.75} aria-hidden />
                  </span>
                  <dl>
                    <div><dt>Type</dt><dd>{d.type}</dd></div>
                    <div><dt>Étape</dt><dd><EtapeChip etape={d.etape} /></dd></div>
                    <div><dt>Mutuelle</dt><dd>{d.champs.mutuelle || "—"}</dd></div>
                    <div><dt>Offre</dt><dd>{d.champs.offre || "—"}</dd></div>
                    <div><dt>RAC</dt><dd className="montant">{euros(d.champs.reste_a_charge) ?? "—"}</dd></div>
                    <div className="pleine"><dt>Où en est-on</dt><dd>{d.resume || "—"}</dd></div>
                    <div><dt>À faire</dt><dd>{d.taches > 0 ? `${d.taches} tâche${d.taches > 1 ? "s" : ""}` : "—"}</dd></div>
                    <div><dt>Mis à jour</dt><dd>{date(d.updated_at)}</dd></div>
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
