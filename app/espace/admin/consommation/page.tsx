import Link from "next/link";
import { OngletsParametres } from "@/components/OngletsParametres";
import { adminDb } from "@/lib/pilotage";
import { MODELES, estModeleConnu, tauxCache, type Compteurs } from "@/lib/ia/modeles";
import { NOM_NIVEAU, NIVEAUX, ROUTES_ROUTABLES, VERROUILLEES, chaine, type Niveau } from "@/lib/ia/routeur";
import { accorderSupplementIA, enregistrerBudgetIA, enregistrerRoutage } from "./actions";

const usd = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 })} $`;
const entier = (n: number) => n.toLocaleString("fr-FR");
const pct = (n: number) => `${Math.round(n * 100)} %`;
const LIBELLE_CAT: Record<string, string> = { simple: "Mission simple", standard: "Mission standard", complexe: "Mission complexe", decouverte: "Découverte d'une plateforme" };
const NIVEAU_CLAIR: Record<Niveau, string> = {
  haiku: "Économique (Haiku)",
  sonnet: "Équilibré (Sonnet)",
  opus: "Référence (Opus)",
};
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
  created_at: string; route: string; modele: string; owner_id: string | null; operation_id: string | null; mission_id: string | null;
  tokens_entree: number; tokens_cache_ecriture: number; tokens_cache_lecture: number; tokens_sortie: number;
  cout_usd: number; estimation_usd: number | null; duree_ms: number | null; succes: boolean; arret: string | null; erreur: string | null; banc: string | null;
};
type Groupe = Compteurs & { appels: number; cout: number; reussis: number; duree: number };
const lignes0 = (brut: unknown) => (brut ?? []) as Ligne[];
const vide = (): Groupe => ({ appels: 0, cout: 0, reussis: 0, duree: 0, entree: 0, cacheEcriture: 0, cacheLecture: 0, sortie: 0 });
const ajouter = (g: Groupe, l: Ligne) => {
  g.appels++; g.cout += Number(l.cout_usd); g.reussis += l.succes ? 1 : 0; g.duree += l.duree_ms ?? 0;
  g.entree += l.tokens_entree; g.cacheEcriture += l.tokens_cache_ecriture; g.cacheLecture += l.tokens_cache_lecture; g.sortie += l.tokens_sortie;
};

/** Consommation IA : budget de la campagne, coût par nature d'appel, taux de cache, réglages des plafonds. */
export default async function Consommation({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string; vue?: string }> }) {
  // Sans les réglages, aucun appel payant n'est autorisé (contrôle obligatoire) : la page le dit clairement
  const { ok, erreur, vue: vueBrute } = await searchParams;
  const vue = vueBrute === "budgets" || vueBrute === "modeles" ? vueBrute : "suivi";
  const db = await adminDb();
  const { data: c, error } = await db.from("ia_config").select("*").eq("id", true).maybeSingle();

  if (error || !c) {
    return (
      <div className="page">
        <header className="page-tete"><div><h1>Consommation IA</h1>
          <p className="page-sous">Suivi des dépenses d'intelligence artificielle et budget de la campagne.</p></div></header>
        <p className="notice attention" role="status"><span className="notice-texte">
          Le suivi n'est pas encore installé : la migration « 20261217_ia_budget.sql » doit être appliquée à la base (avec votre accord).
          En attendant, aucun appel à l'IA n'est autorisé (sauf si le contrôle a été volontairement désactivé par la variable IA_BUDGET=desactive).
        </span></p>
      </div>
    );
  }

  const [{ data: brut }, { data: reservations }, { data: ops }, { data: pauses }, { data: magasins }] = await Promise.all([
    db.from("ia_consommation").select("created_at, route, modele, owner_id, operation_id, mission_id, tokens_entree, tokens_cache_ecriture, tokens_cache_lecture, tokens_sortie, cout_usd, estimation_usd, duree_ms, succes, arret, erreur, banc")
      .gte("created_at", c.campagne_debut).order("created_at", { ascending: false }).limit(5000),
    db.from("ia_reservations").select("montant_usd").gt("expire_le", new Date().toISOString()),
    db.from("ia_operations").select("operation_id, owner_id, mission_id, categorie, plafond_base_usd, created_at").order("created_at", { ascending: false }).limit(200),
    db.from("missions").select("id, titre, owner_id").eq("statut", "pause_budget").limit(100),
    db.from("magasins").select("owner_id, nom").order("nom").limit(500),
  ]);
  // Plafond cumulé de chaque opération récente : base + suppléments, dépense toutes campagnes confondues
  const idsOps = (ops ?? []).map((o) => o.operation_id as string);
  const [{ data: supp }, { data: depOps }] = idsOps.length ? await Promise.all([
    db.from("ia_supplements").select("operation_id, montant_usd").in("operation_id", idsOps),
    db.from("ia_consommation").select("operation_id, cout_usd").in("operation_id", idsOps).limit(100_000),
  ]) : [{ data: [] }, { data: [] }];
  const somme = (rows: { operation_id: string; v: number }[]) => rows.reduce((m, r) => m.set(r.operation_id, (m.get(r.operation_id) ?? 0) + r.v), new Map<string, number>());
  const suppParOp = somme((supp ?? []).map((r) => ({ operation_id: r.operation_id as string, v: Number(r.montant_usd) })));
  const depParOp = somme((depOps ?? []).map((r) => ({ operation_id: r.operation_id as string, v: Number(r.cout_usd) })));
  const enPause = new Map((pauses ?? []).map((p) => [p.id as string, p.titre as string]));
  const nomMagasin = new Map((magasins ?? []).map((x) => [x.owner_id as string, x.nom as string]));
  const plafondsOps = (ops ?? []).map((o) => {
    const plafond = Number(o.plafond_base_usd) + (suppParOp.get(o.operation_id) ?? 0);
    const depense = depParOp.get(o.operation_id) ?? 0;
    return { ...o, plafond, depense, supplements: suppParOp.get(o.operation_id) ?? 0, pause: o.mission_id ? enPause.get(o.mission_id) : undefined };
  }).filter((o) => o.pause || (o.plafond > 0 && o.depense / o.plafond >= 0.8));
  const nonRegularises = lignes0(brut).filter((l) => l.erreur === "non_regularise");
  const depMagasin = new Map<string, number>();
  for (const l of lignes0(brut)) if (l.owner_id) depMagasin.set(l.owner_id, (depMagasin.get(l.owner_id) ?? 0) + Number(l.cout_usd));
  const exceptions = (c.plafonds_magasins ?? {}) as Record<string, number>;
  const lignes = lignes0(brut);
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

  // Routeur multi-modèles : installé quand la migration 20261219 a ajouté ia_config.routage et ia_consommation.escalade
  const routeurInstalle = c.routage !== undefined;
  const routage = (c.routage ?? {}) as Record<string, unknown>;
  const { data: brutEsc } = routeurInstalle
    ? await db.from("ia_consommation").select("route, categorie, modele, escalade, cout_usd").gte("created_at", c.campagne_debut).limit(20_000)
    : { data: [] };
  const statsRoute = new Map<string, { appels: number; escalades: number; cout: number; modeles: Map<string, number> }>();
  for (const l of (brutEsc ?? []) as { route: string; categorie: string | null; modele: string; escalade: number; cout_usd: number }[]) {
    // Boucle du robot : ventilée par catégorie de mission (simple, standard, complexe, découverte)
    const cle = l.route === "robot:tour" ? `robot:tour:${l.categorie ?? "standard"}` : l.route;
    const g = statsRoute.get(cle) ?? { appels: 0, escalades: 0, cout: 0, modeles: new Map() };
    g.appels++; g.cout += Number(l.cout_usd); if (l.escalade > 0) g.escalades++;
    const nom = estModeleConnu(l.modele) ? MODELES[l.modele].nom : l.modele;
    g.modeles.set(nom, (g.modeles.get(nom) ?? 0) + 1);
    statsRoute.set(cle, g);
  }

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Consommation IA</h1>
          <p className="page-sous">Campagne « {c.campagne_nom} » (depuis le {new Date(c.campagne_debut).toLocaleDateString("fr-FR")}). Aucun dépassement possible : au plafond, l’IA s’arrête proprement.</p>
        </div>
      </header>
      <OngletsParametres actif="budgets" admin />
      <nav className="portail-filtres" aria-label="Vues consommation IA">
        <Link href="/espace/admin/consommation" className={`btn ${vue === "suivi" ? "primaire" : "secondaire"}`} aria-current={vue === "suivi" ? "page" : undefined}>
          Suivi & alertes{plafondsOps.length ? ` · ${plafondsOps.length}` : ""}
        </Link>
        <Link href="/espace/admin/consommation?vue=budgets" className={`btn ${vue === "budgets" ? "primaire" : "secondaire"}`} aria-current={vue === "budgets" ? "page" : undefined}>
          Budgets & plafonds
        </Link>
        <Link href="/espace/admin/consommation?vue=modeles" className={`btn ${vue === "modeles" ? "primaire" : "secondaire"}`} aria-current={vue === "modeles" ? "page" : undefined}>
          Modèles IA & journal technique
        </Link>
      </nav>
      {ok && <p className="notice succes" role="status"><span className="notice-texte">{ok === "supplement" ? "Supplément accordé : la mission peut être reprise." : ok === "routeur" ? "Choix des modèles enregistrés (appliqués d'ici une minute)." : "Réglages du budget enregistrés."}</span></p>}
      {erreur && <p className="notice erreur" role="alert"><span className="notice-texte">{erreur === "supplement" ? "Supplément non accordé : montant invalide (0,01 à 100 $) ou opération inconnue." : erreur === "routeur" ? "Choix des modèles non enregistré : la migration « 20261219_routeur.sql » n'est pas appliquée." : "Réglages introuvables : la migration n'est pas appliquée."}</span></p>}
      {nonRegularises.length > 0 && (
        <p className="notice attention" role="status"><span className="notice-texte">
          {nonRegularises.length} appel{nonRegularises.length > 1 ? "s" : ""} dont le coût réel n&apos;a pas pu être enregistré : compté{nonRegularises.length > 1 ? "s" : ""} au montant maximal réservé ({usd(nonRegularises.reduce((x, l) => x + Number(l.cout_usd), 0))}). Le coût réel le remplacera s&apos;il arrive plus tard.
        </span></p>
      )}

      <div className="kpis">
        <div className={`kpi${part >= 1 ? " alerte" : ""}`}><span>Dépensé</span><strong>{usd(total.cout)}</strong><span className="muted">sur {usd(budget)} ({pct(part)})</span></div>
        <div className="kpi"><span>Réservé en ce moment</span><strong>{usd(reserve)}</strong><span className="muted">appels en cours</span></div>
        <div className="kpi"><span>Appels</span><strong>{entier(total.appels)}</strong><span className="muted">{total.appels ? pct(total.reussis / total.appels) : "—"} réussis</span></div>
        <div className="kpi"><span>Lu depuis le cache</span><strong>{pct(tauxCache(total))}</strong><span className="muted">de l'entrée (tarif réduit à 5 %)</span></div>
      </div>
      <div className="progression" aria-hidden><span className={part > 0 ? "fait" : ""} style={{ flex: Math.max(part, 0.001) }} /><span style={{ flex: Math.max(1 - part, 0.001) }} /></div>
      {part >= 1 && <p className="notice erreur" role="alert"><span className="notice-texte">Budget atteint : les appels à l'IA sont bloqués. Augmentez le budget ou démarrez une nouvelle campagne ci-dessous pour les autoriser.</span></p>}

      {vue === "suivi" && <>
      <section className="section">
        <div className="section-tete"><div><h2>Missions au plafond</h2>
          <p className="page-sous">Plafond cumulé de chaque mission, reprises comprises. Seul un supplément accordé ici l&apos;augmente ; une reprise ne remet jamais le compteur à zéro.</p></div></div>
        {plafondsOps.length ? (
          <div className="cadre-tableau"><table className="cartes-mobile">
            <thead><tr><th>Opération</th><th>Magasin</th><th>Catégorie</th><th>Dépensé</th><th>Plafond</th><th>Accorder un supplément</th></tr></thead>
            <tbody>{plafondsOps.map((o) => (
              <tr key={o.operation_id as string}>
                <td data-label="">{o.pause ? `${o.pause} (en pause)` : o.mission_id ? "Mission" : "Opération"}{o.mission_id && <> · <a href={`/espace/missions/${o.mission_id}`}>voir</a></>}</td>
                <td data-label="Magasin">{nomMagasin.get(o.owner_id as string) ?? "—"}</td>
                <td data-label="Catégorie">{LIBELLE_CAT[o.categorie as string] ?? o.categorie}</td>
                <td data-label="Dépensé">{usd(o.depense)}</td>
                <td data-label="Plafond">{usd(o.plafond)}{o.supplements > 0 && <span className="muted"> (dont {usd(o.supplements)} accordés)</span>}</td>
                <td data-label="Supplément">
                  <form action={accorderSupplementIA} className="actions-ligne">
                    <input type="hidden" name="operation_id" value={o.operation_id as string} />
                    <input name="montant_usd" inputMode="decimal" placeholder="Montant ($)" aria-label="Montant du supplément en dollars" required style={{ maxWidth: "8rem" }} />
                    <input name="motif" placeholder="Motif (facultatif)" aria-label="Motif" maxLength={200} style={{ maxWidth: "12rem" }} />
                    <button className="btn secondaire">Accorder</button>
                  </form>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="muted">Aucune mission en pause ni proche de son plafond.</p>}
      </section>

      <section className="section">
        <div className="section-tete"><div><h2>Dépenses par magasin</h2>
          <p className="page-sous">Plafond commun : {usd(Number(c.plafond_magasin_usd ?? 2))} par magasin sur la campagne. Modifiable dans « Budgets & plafonds ».</p></div></div>
        {(magasins ?? []).length ? (
          <div className="cadre-tableau"><table className="cartes-mobile">
            <thead><tr><th>Magasin</th><th>Dépensé</th><th>Plafond actif</th></tr></thead>
            <tbody>{(magasins ?? []).map((x) => {
              const dep = depMagasin.get(x.owner_id as string) ?? 0;
              const plaf = exceptions[x.owner_id as string] ?? Number(c.plafond_magasin_usd ?? 2);
              return (
                <tr key={x.owner_id as string}>
                  <td data-label="">{(x.nom as string) || "Magasin sans nom"}</td>
                  <td data-label="Dépensé">{usd(dep)}</td>
                  <td data-label="Plafond">{usd(plaf)}{exceptions[x.owner_id as string] != null ? " (personnalisé)" : " (commun)"}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ) : <p className="muted">Aucun magasin enregistré.</p>}
      </section>
      </>}

      {vue === "modeles" && <>
      <form action={enregistrerRoutage} className="page-formulaire stack">
        <section className="section">
          <div className="section-tete"><div><h2>Choix des modèles IA (routeur multi-modèles)</h2>
            <p className="page-sous">Choisissez un niveau simple par type d’action : Économique (Haiku), Équilibré (Sonnet) ou Référence (Opus). Si une réponse économique ne suffit pas, Miya passe automatiquement au niveau supérieur, sans jamais contourner les règles de sécurité.</p></div></div>
          {!routeurInstalle ? (
            <p className="notice attention" role="status"><span className="notice-texte">
              Le routeur n&apos;est pas encore installé : la migration « 20261219_routeur.sql » doit être appliquée à la base (avec votre accord). En attendant, tout reste sur Opus.
            </span></p>
          ) : (
            <div className="carte stack">
              <p className="muted">Conseil : privilégiez <strong>Économique (Haiku)</strong> pour les tâches répétitives simples. Les opérations sensibles restent verrouillées sur Référence (Opus).</p>
              <div className="cadre-tableau"><table className="cartes-mobile">
                <thead><tr><th>Type d’action</th><th>Modèle choisi</th><th>Recommandé</th><th>Appels</th><th>Passages sup.</th><th>Coût</th></tr></thead>
                <tbody>{ROUTES_ROUTABLES.map((r) => {
                  const actuel = chaine(r.cle, routage)[0] as Niveau;
                  const g = statsRoute.get(r.cle);
                  return (
                    <tr key={r.cle}>
                      <td data-label="">{r.libelle}{r.note ? <span className="muted"> ({r.note})</span> : null}</td>
                      <td data-label="Modèle">
                        <select name={`route_${r.cle}`} defaultValue={actuel} aria-label={`Modèle pour : ${r.libelle}`}>
                          {NIVEAUX.map((n) => <option key={n} value={n}>{NIVEAU_CLAIR[n] ?? NOM_NIVEAU[n]}</option>)}
                        </select>
                      </td>
                      <td data-label="Recommandé">{NIVEAU_CLAIR[r.proposition] ?? NOM_NIVEAU[r.proposition]}</td>
                      <td data-label="Appels">{g ? `${entier(g.appels)} (${[...g.modeles].map(([m, n]) => `${m} : ${n}`).join(", ")})` : "0"}</td>
                      <td data-label="Escalades">{g ? `${entier(g.escalades)}${g.appels ? ` (${pct(g.escalades / g.appels)})` : ""}` : "0"}</td>
                      <td data-label="Coût">{usd(g?.cout ?? 0)}</td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
              <p className="muted">Toujours protégé sur Référence (Opus, non modifiable) : {VERROUILLEES.map((v) => v.libelle).join(", ")}.</p>
            </div>
          )}
        </section>
        {routeurInstalle && <div className="barre-envoi"><button className="btn primaire">Enregistrer le choix des modèles</button></div>}
      </form>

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
      </>}

      {vue === "budgets" && (
      <form action={enregistrerBudgetIA} className="page-formulaire stack">
        <section className="section">
          <div className="section-tete"><div><h2>Budget de la campagne</h2>
            <p className="page-sous">Aucun dépassement ni rechargement automatique : au plafond, les appels sont bloqués et les missions se mettent en pause, reprises possibles sans perte. Alertes à {(c.alertes as number[]).join(", ")} %.</p></div></div>
          <div className="carte stack">
            <div className="champs-2">
              <label>Nom de la campagne<input name="campagne_nom" defaultValue={c.campagne_nom} maxLength={120} /></label>
              <label>Budget de la campagne ($)<input name="campagne_budget_usd" inputMode="decimal" defaultValue={Number(c.campagne_budget_usd)} /></label>
            </div>
            <label className="case"><input type="checkbox" name="nouvelle_campagne" /> Démarrer une nouvelle campagne (compteur et alertes remis à zéro, l'historique est conservé)</label>
          </div>
        </section>

        <section className="section">
          <div className="section-tete"><div><h2>Plafonds par opération ($)</h2>
            <p className="page-sous">Au plafond, l&apos;opération s&apos;arrête proprement. Le plafond d&apos;une mission est cumulé sur toutes ses reprises ; seul un supplément accordé dans « Missions au plafond » l&apos;augmente.
              Chaque appel réserve d&apos;abord son coût maximal possible (sortie maximale, entrée au tarif d&apos;écriture du cache) : un plafond trop bas met une mission en pause plus tôt.</p></div></div>
          <div className="carte champs-2">
            {(["simple", "standard", "complexe", "decouverte"] as const).map((k) => (
              <label key={k}>{LIBELLE_CAT[k]}<input name={`plafond_${k}`} inputMode="decimal" defaultValue={plafonds[k] ?? ""} /></label>
            ))}
          </div>
        </section>

        <section className="section">
          <div className="section-tete"><div><h2>Plafond par magasin ($ par campagne)</h2>
            <p className="page-sous">En plus du budget global et des plafonds par opération. Laissez un magasin vide pour lui appliquer la valeur commune.</p></div></div>
          <div className="carte stack">
            <label>Valeur commune<input name="plafond_magasin_usd" inputMode="decimal" defaultValue={Number(c.plafond_magasin_usd ?? 2)} /></label>
            {(magasins ?? []).length > 0 && (
              <div className="champs-2">
                {(magasins ?? []).map((x) => (
                  <label key={x.owner_id as string}>{(x.nom as string) || "Magasin sans nom"} <span className="muted">(dépensé : {usd(depMagasin.get(x.owner_id as string) ?? 0)})</span>
                    <input name={`magasin_${x.owner_id}`} inputMode="decimal" placeholder={`commune (${Number(c.plafond_magasin_usd ?? 2)})`} defaultValue={exceptions[x.owner_id as string] ?? ""} />
                  </label>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="section">
          <details className="depliable">
            <summary>Réglages avancés des plafonds (marge technique &amp; classement des 14 opérations)</summary>
            <div className="depliable-corps stack">
              <label>Multiplicateur de sécurité sur la borne haute (1 = borne seule)
                <input name="marge" inputMode="decimal" defaultValue={Number(c.marge)} />
              </label>
              <p className="muted">Catégorie de chaque opération (une plateforme encore inconnue passe automatiquement en « Découverte ») :</p>
              <div className="champs-2">
                {Object.keys(categories).sort().map((cle) => (
                  <label key={cle}>{LIBELLE_CLE[cle] ?? cle}
                    <select name={`cat_${cle}`} defaultValue={categories[cle]}>
                      {Object.entries(LIBELLE_CAT).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          </details>
        </section>
        <div className="barre-envoi"><button className="btn primaire">Enregistrer les réglages du budget</button></div>
      </form>
      )}
    </div>
  );
}
