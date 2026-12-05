import { adminDb } from "@/lib/pilotage";
import { MODELES, estModeleConnu, tauxCache, type Compteurs } from "@/lib/ia/modeles";
import { enregistrerBudgetIA } from "./actions";

const usd = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 })} $`;
const entier = (n: number) => n.toLocaleString("fr-FR");
const pct = (n: number) => `${Math.round(n * 100)} %`;
const LIBELLE_CAT: Record<string, string> = { simple: "Mission simple", standard: "Mission standard", complexe: "Mission complexe", decouverte: "Découverte d'une plateforme" };
const LIBELLE_CLE: Record<string, string> = {
  "mission:annuler_pec": "Robot : annuler une PEC", "mission:archiver_document": "Robot : archiver un document",
  "mission:envoyer_pec": "Robot : envoyer une PEC", "mission:commander_verres": "Robot : commander des verres",
  "mission:facturer_logiciel": "Robot : facturer dans le logiciel", "mission:adaptation_ordonnance": "Robot : renouvellement adapté",
  "mission:executer_savoir_faire": "Robot : tâche apprise", "mission:dossier_pec_complet": "Robot : dossier PEC complet",
  "mission:apprentissage": "Robot : démonstration", agent: "Assistants (routeur, assistant, superviseur)",
  commentaire: "Réponse aux commentaires", ticket: "Brouillon de ticket", job: "Tâches de nuit (leçons)",
  assistant_createur: "Assistant créateur (une demande)", banc: "Banc de tests",
};

type Ligne = {
  created_at: string; route: string; modele: string; operation_id: string | null; mission_id: string | null;
  tokens_entree: number; tokens_cache_ecriture: number; tokens_cache_lecture: number; tokens_sortie: number;
  cout_usd: number; estimation_usd: number | null; duree_ms: number | null; succes: boolean; arret: string | null; erreur: string | null; banc: string | null;
};
type Groupe = Compteurs & { appels: number; cout: number; reussis: number; duree: number };
const vide = (): Groupe => ({ appels: 0, cout: 0, reussis: 0, duree: 0, entree: 0, cacheEcriture: 0, cacheLecture: 0, sortie: 0 });
const ajouter = (g: Groupe, l: Ligne) => {
  g.appels++; g.cout += Number(l.cout_usd); g.reussis += l.succes ? 1 : 0; g.duree += l.duree_ms ?? 0;
  g.entree += l.tokens_entree; g.cacheEcriture += l.tokens_cache_ecriture; g.cacheLecture += l.tokens_cache_lecture; g.sortie += l.tokens_sortie;
};

/** Consommation IA : budget de la campagne, coût par nature d'appel, taux de cache, réglages des plafonds. */
export default async function Consommation({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const { ok, erreur } = await searchParams;
  const db = await adminDb();
  const { data: c, error } = await db.from("ia_config").select("*").eq("id", true).maybeSingle();

  if (error || !c) {
    return (
      <div className="page">
        <header className="page-tete"><div><h1>Consommation IA</h1>
          <p className="page-sous">Suivi des dépenses d'intelligence artificielle et budget de la campagne.</p></div></header>
        <p className="notice attention" role="status"><span className="notice-texte">
          Le suivi n'est pas encore installé : la migration « 20261217_ia_budget.sql » doit être appliquée à la base (avec votre accord).
          En attendant, les appels fonctionnent comme avant, sans plafond.
        </span></p>
      </div>
    );
  }

  const [{ data: brut }, { data: reservations }] = await Promise.all([
    db.from("ia_consommation").select("created_at, route, modele, operation_id, mission_id, tokens_entree, tokens_cache_ecriture, tokens_cache_lecture, tokens_sortie, cout_usd, estimation_usd, duree_ms, succes, arret, erreur, banc")
      .gte("created_at", c.campagne_debut).order("created_at", { ascending: false }).limit(5000),
    db.from("ia_reservations").select("montant_usd").gt("expire_le", new Date().toISOString()),
  ]);
  const lignes = (brut ?? []) as Ligne[];
  const budget = Number(c.campagne_budget_usd);
  const total = vide(); lignes.forEach((l) => ajouter(total, l));
  const reserve = (reservations ?? []).reduce((s, r) => s + Number(r.montant_usd), 0);
  const part = budget > 0 ? Math.min(1, total.cout / budget) : 1;

  const parRoute = new Map<string, Groupe>();
  const parOperation = new Map<string, Groupe & { route: string; mission: string | null }>();
  for (const l of lignes) {
    const cle = `${l.route.split(":")[0] === "robot" ? l.route : l.route.split(":")[0]} · ${estModeleConnu(l.modele) ? MODELES[l.modele].nom : l.modele}`;
    if (!parRoute.has(cle)) parRoute.set(cle, vide());
    ajouter(parRoute.get(cle)!, l);
    if (l.operation_id) {
      if (!parOperation.has(l.operation_id)) parOperation.set(l.operation_id, { ...vide(), route: l.route, mission: l.mission_id });
      ajouter(parOperation.get(l.operation_id)!, l);
    }
  }
  const routes = [...parRoute.entries()].sort((a, b) => b[1].cout - a[1].cout);
  const operations = [...parOperation.entries()].sort((a, b) => b[1].cout - a[1].cout).slice(0, 10);
  const plafonds = c.plafonds as Record<string, number>;
  const categories = c.categories as Record<string, string>;

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Consommation IA</h1>
          <p className="page-sous">Campagne « {c.campagne_nom} » depuis le {new Date(c.campagne_debut).toLocaleDateString("fr-FR")}. Compteurs uniquement : aucun contenu de demande, document ni identifiant n'est enregistré.</p>
        </div>
      </header>
      {ok && <p className="notice succes" role="status"><span className="notice-texte">Réglages du budget enregistrés.</span></p>}
      {erreur && <p className="notice erreur" role="alert"><span className="notice-texte">Réglages introuvables : la migration n'est pas appliquée.</span></p>}

      <div className="kpis">
        <div className={`kpi${part >= 1 ? " alerte" : ""}`}><span>Dépensé</span><strong>{usd(total.cout)}</strong><span className="muted">sur {usd(budget)} ({pct(part)})</span></div>
        <div className="kpi"><span>Réservé en ce moment</span><strong>{usd(reserve)}</strong><span className="muted">appels en cours</span></div>
        <div className="kpi"><span>Appels</span><strong>{entier(total.appels)}</strong><span className="muted">{total.appels ? pct(total.reussis / total.appels) : "—"} réussis</span></div>
        <div className="kpi"><span>Lu depuis le cache</span><strong>{pct(tauxCache(total))}</strong><span className="muted">de l'entrée (tarif réduit à 5 %)</span></div>
      </div>
      <div className="progression" aria-hidden><span className={part > 0 ? "fait" : ""} style={{ flex: Math.max(part, 0.001) }} /><span style={{ flex: Math.max(1 - part, 0.001) }} /></div>
      {part >= 1 && <p className="notice erreur" role="alert"><span className="notice-texte">Budget atteint : les appels à l'IA sont bloqués. Augmentez le budget ou démarrez une nouvelle campagne ci-dessous pour les autoriser.</span></p>}

      <section className="section">
        <div className="section-tete"><div><h2>Par nature d'appel</h2>
          <p className="page-sous">Entrée neuve, écriture et lecture du cache, sortie (réflexion comprise), en tokens.</p></div></div>
        {routes.length ? (
          <div className="cadre-tableau"><table className="cartes-mobile">
            <thead><tr><th>Appel · modèle</th><th>Appels</th><th>Entrée</th><th>Cache écrit</th><th>Cache lu</th><th>Sortie</th><th>Cache</th><th>Réussite</th><th>Durée moy.</th><th>Coût</th></tr></thead>
            <tbody>{routes.map(([cle, g]) => (
              <tr key={cle}>
                <td data-label="">{cle}</td><td data-label="Appels">{entier(g.appels)}</td>
                <td data-label="Entrée">{entier(g.entree)}</td><td data-label="Cache écrit">{entier(g.cacheEcriture)}</td>
                <td data-label="Cache lu">{entier(g.cacheLecture)}</td><td data-label="Sortie">{entier(g.sortie)}</td>
                <td data-label="Cache">{pct(tauxCache(g))}</td><td data-label="Réussite">{pct(g.reussis / g.appels)}</td>
                <td data-label="Durée moy.">{(g.duree / g.appels / 1000).toFixed(1)} s</td><td data-label="Coût">{usd(g.cout)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="muted">Aucun appel depuis le début de la campagne.</p>}
      </section>

      <section className="section">
        <div className="section-tete"><div><h2>Opérations les plus coûteuses</h2>
          <p className="page-sous">Une opération = une mission du robot, un passage d'assistant ou une demande à l'assistant créateur.</p></div></div>
        {operations.length ? (
          <div className="cadre-tableau"><table className="cartes-mobile">
            <thead><tr><th>Opération</th><th>Appels</th><th>Cache</th><th>Coût</th><th></th></tr></thead>
            <tbody>{operations.map(([id, g]) => (
              <tr key={id}>
                <td data-label="">{g.route}</td><td data-label="Appels">{entier(g.appels)}</td>
                <td data-label="Cache">{pct(tauxCache(g))}</td><td data-label="Coût">{usd(g.cout)}</td>
                <td data-label="">{g.mission ? <a href={`/espace/missions/${g.mission}`}>Voir la mission</a> : ""}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="muted">Aucune opération enregistrée.</p>}
      </section>

      <section className="section">
        <div className="section-tete"><div><h2>Derniers appels</h2></div></div>
        {lignes.length ? (
          <div className="cadre-tableau"><table className="cartes-mobile">
            <thead><tr><th>Quand</th><th>Appel</th><th>Modèle</th><th>Estimé</th><th>Coût</th><th>Fin</th></tr></thead>
            <tbody>{lignes.slice(0, 30).map((l, i) => (
              <tr key={i}>
                <td data-label="Quand">{new Date(l.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</td>
                <td data-label="Appel">{l.route}{l.banc ? ` (banc : ${l.banc})` : ""}</td>
                <td data-label="Modèle">{estModeleConnu(l.modele) ? MODELES[l.modele].nom : l.modele}</td>
                <td data-label="Estimé">{l.estimation_usd != null ? usd(Number(l.estimation_usd)) : "—"}</td>
                <td data-label="Coût">{usd(Number(l.cout_usd))}</td>
                <td data-label="Fin">{l.succes ? (l.arret ?? "ok") : `échec${l.erreur ? ` (${l.erreur})` : ""}`}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="muted">Aucun appel.</p>}
      </section>

      <form action={enregistrerBudgetIA} className="page-formulaire stack">
        <section className="section">
          <div className="section-tete"><div><h2>Budget de la campagne</h2>
            <p className="page-sous">Aucun dépassement ni rechargement automatique : au plafond, les appels sont bloqués et les missions se mettent en pause, reprises possibles sans perte. Alertes à {(c.alertes as number[]).join(", ")} %.</p></div></div>
          <div className="carte stack">
            <div className="champs-2">
              <label>Nom de la campagne<input name="campagne_nom" defaultValue={c.campagne_nom} maxLength={120} /></label>
              <label>Budget de la campagne ($)<input name="campagne_budget_usd" inputMode="decimal" defaultValue={Number(c.campagne_budget_usd)} /></label>
              <label>Marge de sécurité sur l'estimation<input name="marge" inputMode="decimal" defaultValue={Number(c.marge)} /></label>
            </div>
            <label className="case"><input type="checkbox" name="nouvelle_campagne" /> Démarrer une nouvelle campagne (compteur et alertes remis à zéro, l'historique est conservé)</label>
          </div>
        </section>

        <section className="section">
          <div className="section-tete"><div><h2>Plafonds par opération ($)</h2>
            <p className="page-sous">Au plafond, l'opération s'arrête proprement. Une mission relancée repart avec une nouvelle enveloppe.</p></div></div>
          <div className="carte champs-2">
            {(["simple", "standard", "complexe", "decouverte"] as const).map((k) => (
              <label key={k}>{LIBELLE_CAT[k]}<input name={`plafond_${k}`} inputMode="decimal" defaultValue={plafonds[k] ?? ""} /></label>
            ))}
          </div>
        </section>

        <section className="section">
          <div className="section-tete"><div><h2>Catégorie de chaque opération</h2>
            <p className="page-sous">Une mission sur une plateforme encore inconnue (sans procédure ni consigne) passe automatiquement en « Découverte ».</p></div></div>
          <div className="carte champs-2">
            {Object.keys(categories).sort().map((cle) => (
              <label key={cle}>{LIBELLE_CLE[cle] ?? cle}
                <select name={`cat_${cle}`} defaultValue={categories[cle]}>
                  {Object.entries(LIBELLE_CAT).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </label>
            ))}
          </div>
        </section>
        <div className="barre-envoi"><button className="btn primaire">Enregistrer les réglages du budget</button></div>
      </form>
    </div>
  );
}
