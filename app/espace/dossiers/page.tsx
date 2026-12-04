import Link from "next/link";
import { Bell, CornerDownRight, FolderOpen, Kanban, List, Plus, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { ETAPES, ETAPE_LIBELLE } from "@/lib/dossiers";
import { Tableau, type CarteDossier } from "./Tableau";

const nettoyer = (s: string) => s.replace(/[%_,()*"\\]/g, "").trim();
const LIMITE = 500;

const dateCourte = (iso: string) => {
  const d = new Date(iso);
  const jours = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (jours <= 0) return "Aujourd'hui";
  if (jours === 1) return "Hier";
  if (jours < 7) return `Il y a ${jours} j`;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
};
const euros = (v?: string) => {
  if (!v) return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }) : `${v} €`;
};

/** Étape : point de couleur sémantique + libellé (aucune couleur décorative). */
function Etape({ etape }: { etape: string }) {
  return <span className={`etape etape-${etape}`}><span className="etape-point" aria-hidden />{ETAPE_LIBELLE[etape] ?? etape}</span>;
}

/** O02 — Dossiers clients : liste (cartes sur téléphone) ou Kanban, recherche, filtres, sous-dossiers. */
export default async function DossiersPage({ searchParams }: {
  searchParams: Promise<{ vue?: string; nom?: string; q?: string; etape?: string; clos?: string }>;
}) {
  const { vue = "liste", nom = "", q = "", etape = "", clos } = await searchParams;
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
  const compteur = error ? "Impossible de charger les dossiers"
    : `${tronque ? `${LIMITE} premiers dossiers affichés` : `${dossiers.length} dossier${dossiers.length > 1 ? "s" : ""}`}${clos || etape ? "" : " en cours"}${filtre ? " · filtrés" : ""}`;

  return (
    <div className="page-dossiers">
      <header className="entete-page">
        <div>
          <h1>Dossiers clients</h1>
          <p className="entete-sous">{compteur}</p>
        </div>
        <Link href="/espace/vente" className="btn btn-principal"><Plus size={18} strokeWidth={1.8} aria-hidden />Nouvelle vente</Link>
      </header>

      <form className="barre-filtres" action="/espace/dossiers">
        <input type="hidden" name="vue" value={vue} />
        <div className="recherche">
          <label className="champ-icone">
            <Search size={17} strokeWidth={1.6} aria-hidden />
            <input name="nom" defaultValue={nom} placeholder="Nom du client" aria-label="Nom du client" />
          </label>
          <label className="champ-icone">
            <SlidersHorizontal size={17} strokeWidth={1.6} aria-hidden />
            <input name="q" defaultValue={q} placeholder="Mutuelle, n° PEC, type, résumé" aria-label="Recherche libre" />
          </label>
        </div>
        <div className="filtres-actions">
          <select name="etape" defaultValue={etape} aria-label="Étape">
            <option value="">Toutes les étapes</option>
            {ETAPES.map((e) => <option key={e} value={e}>{ETAPE_LIBELLE[e]}</option>)}
          </select>
          <label className="interrupteur">
            <input type="checkbox" name="clos" value="1" defaultChecked={!!clos} />
            <span className="interrupteur-piste" aria-hidden />
            Clos et sans suite
          </label>
          <button className="btn secondary">Appliquer</button>
          {filtre && (
            <Link href={`/espace/dossiers?vue=${vue}`} className="btn btn-texte"><RotateCcw size={15} strokeWidth={1.8} aria-hidden />Réinitialiser</Link>
          )}
          <span className="segmente" role="group" aria-label="Affichage">
            <Link href={lien({ vue: "liste" })} className={vue === "liste" ? "actif" : ""} aria-current={vue === "liste" ? "true" : undefined}>
              <List size={16} strokeWidth={1.8} aria-hidden />Liste
            </Link>
            <Link href={lien({ vue: "tableau" })} className={vue === "tableau" ? "actif" : ""} aria-current={vue === "tableau" ? "true" : undefined}>
              <Kanban size={16} strokeWidth={1.8} aria-hidden />Kanban
            </Link>
          </span>
        </div>
      </form>

      {error ? (
        <div className="etat-vide erreur" role="alert">
          <p><strong>Les dossiers n&apos;ont pas pu être chargés.</strong></p>
          <p>Ce n&apos;est pas une liste vide : réessayez dans un instant.</p>
          <Link href={lien({})} className="btn secondary">Réessayer</Link>
        </div>
      ) : !lignes.length ? (
        <div className="etat-vide">
          <FolderOpen size={28} strokeWidth={1.4} aria-hidden />
          <p><strong>{filtre ? "Aucun dossier ne correspond à ces filtres." : "Aucun dossier en cours."}</strong></p>
          {filtre
            ? <Link href={`/espace/dossiers?vue=${vue}`} className="btn secondary">Réinitialiser les filtres</Link>
            : <Link href="/espace/vente" className="btn btn-principal"><Plus size={18} strokeWidth={1.8} aria-hidden />Nouvelle vente</Link>}
        </div>
      ) : vue === "tableau" ? (
        <Tableau dossiers={dossiers} />
      ) : (
        <>
          {/* Ordinateur : tableau aéré, toute la ligne est cliquable */}
          <div className="tableau-dossiers">
            <table className="liste-dossiers">
              <thead>
                <tr><th>Client</th><th>Étape</th><th>Mutuelle</th><th>Offre</th><th className="nombre">Reste à charge</th><th>Où en est-on</th><th>À faire</th><th>Mis à jour</th></tr>
              </thead>
              <tbody>
                {lignes.map(({ d, sous }) => (
                  <tr key={d.id} className={sous ? "sous-dossier" : ""}>
                    <td>
                      <Link href={`/espace/dossiers/${d.id}`} className="lien-ligne">
                        {sous && <CornerDownRight size={15} strokeWidth={1.6} aria-label="Sous-dossier" />}
                        <span className="client">
                          <strong>{d.titre}</strong>
                          <small>{d.type}</small>
                        </span>
                      </Link>
                    </td>
                    <td><Etape etape={d.etape} /></td>
                    <td>{d.champs.mutuelle || <span className="vide">—</span>}</td>
                    <td>{d.champs.offre || <span className="vide">—</span>}</td>
                    <td className="nombre">{euros(d.champs.reste_a_charge) ?? <span className="vide">—</span>}</td>
                    <td className="resume">{d.resume || <span className="vide">—</span>}</td>
                    <td>{d.taches > 0 ? <span className="a-faire"><Bell size={14} strokeWidth={1.8} aria-hidden />{d.taches}</span> : <span className="vide">—</span>}</td>
                    <td className="date">{dateCourte(d.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Téléphone : une carte par dossier, toutes les informations restent visibles */}
          <ul className="cartes-dossiers">
            {lignes.map(({ d, sous }) => (
              <li key={d.id} className={sous ? "sous-dossier" : ""}>
                <Link href={`/espace/dossiers/${d.id}`} className="carte-dossier">
                  <span className="carte-tete">
                    <span className="client">
                      <strong>{d.titre}</strong>
                      <small>{sous && <><CornerDownRight size={13} strokeWidth={1.6} aria-hidden /> Sous-dossier de {titres.get(d.parent_id ?? "")} · </>}{d.type}</small>
                    </span>
                    <Etape etape={d.etape} />
                  </span>
                  {d.resume && <span className="resume">{d.resume}</span>}
                  <span className="carte-infos">
                    <span><small>Mutuelle</small>{d.champs.mutuelle || "—"}</span>
                    <span><small>Offre</small>{d.champs.offre || "—"}</span>
                    <span><small>Reste à charge</small>{euros(d.champs.reste_a_charge) ?? "—"}</span>
                  </span>
                  <span className="carte-pied">
                    <span>{dateCourte(d.updated_at)}</span>
                    {d.taches > 0 && <span className="a-faire"><Bell size={14} strokeWidth={1.8} aria-hidden />{d.taches} à faire</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
