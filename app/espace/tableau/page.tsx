import { IconeMetier } from "@/components/IconeMetier";
import { AlarmClock, ChevronDown, ChevronRight, Clock, Euro, FolderSearch, Glasses, Hand, ListChecks, ListTodo, Mail, Play, Plus, RefreshCw, Search, Store, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { AGENTS } from "@/lib/agents/definitions";
import { Depot } from "@/components/Depot";
import { ListePaginee } from "@/components/ListePaginee";
import { Tache, type TacheRow } from "@/components/Tache";
import { lancerTacheMiya, releverMaintenant, supprimerDoublons } from "../actions";
import { ETAPE_LIBELLE } from "@/lib/dossiers";
import { libellesFactureNonEnvoyee } from "@/lib/facture-logiciel";
import { confirmerFacturesEmises } from "@/lib/facture-emission";
import { facturesDuTableau, texteADeposer, texteNonEnvoyees } from "@/lib/tableau-factures";
import { CONDITION_LISTE } from "@/lib/classement-portail-passage";
import { LIMITE_A_FACTURER } from "@/lib/liste-facturer-plateformes-serveur";
import { messageTacheSansAcces } from "@/lib/acces-tableau";
import { chercherDossiers, RESULTATS_RECHERCHE } from "../confier/recherche";
import "./tableau.css";
import "./a-deposer.css";

const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

/**
 * Rubrique de la fiche dossier où l'on demande la suite à Miya : la conversation du dossier (« Écrivez à Miya ce qu'il faut
 * faire sur ce dossier »), à l'écran dès l'arrivée. La carte « Demander à Miya » de la vue d'ensemble n'a pas d'ancre.
 */
const RUBRIQUE_DEMANDER = "conversation";
const RESULTATS = RESULTATS_RECHERCHE;
const jour = (iso: string) => new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));

export default async function TableauDeBord({ searchParams }: { searchParams: Promise<{ manque?: string; motif?: string; tache?: string; dossier?: string }> }) {
  const { manque, motif, tache, dossier } = await searchParams;
  const { supabase, user } = await requireUser();
  // « En attente de paiement » compte les factures faites par Miya : celles « Montant à compléter » sont d'abord
  // complétées si leurs montants sont connus (même passage que la page Factures) ; une erreur n'empêche pas l'affichage
  await confirmerFacturesEmises(supabase, user.id).catch(() => 0);
  // « Dossier existant » : recherche parmi les dossiers du magasin (nom du client ou n° de PEC), les plus récents d'abord
  const { recherche, trouves, erreur: erreurRecherche } = await chercherDossiers(supabase, dossier ?? "");
  // « Facturé » pas encore parti : « Facturé · pas encore envoyé » ou « Facturé sur le logiciel · à facturer sur … »
  const etapesFacture = await libellesFactureNonEnvoyee(supabase, user.id, (trouves ?? []).filter((d) => d.etape === "facture").map((d) => d.id));
  // Les tâches de Miya publiées « à la demande » : ce que l'opticien peut lancer d'ici
  const { data: tachesMiya } = await supabase.from("savoir_faire").select("id, titre, site, description")
    .eq("publie", true).eq("declencheur", "manuel").order("titre");

  const [{ data: taches, count: totalTaches, error: erreurTaches }, { data: impayes }, { data: stock }, { count: emailsATraiter }, { data: boite }, { data: enCours }, { data: aDeposerLues }] = await Promise.all([
    supabase.from("taches").select("id, titre, detail, type, lien, created_at, dossier_id", { count: "exact" }).eq("statut", "a_faire").order("created_at", { ascending: false }).limit(30),
    supabase.from("factures").select("montant_ttc, montant_paye, statut, part_mutuelle, details").in("statut", ["emise", "payee_partiel", "en_retard"]),
    supabase.from("montures").select("quantite"),
    supabase.from("emails").select("id", { count: "exact", head: true }).eq("statut", "a_traiter"),
    supabase.from("boites_mail").select("email").maybeSingle(),
    supabase.from("missions").select("id, titre, statut").in("statut", ["prise_en_main", "en_cours", "en_attente"]).order("created_at").limit(5),
    // « À déposer sur les plateformes » : la même lecture que la liste (lireAFacturer), pour le même nombre
    supabase.from("factures").select("statut, part_mutuelle, details").eq("owner_id", user.id)
      .eq("details->>transmission", CONDITION_LISTE.transmission).eq("details->>envoi_mutuelle", CONDITION_LISTE.envoi)
      .not("statut", "in", CONDITION_LISTE.statutsExclus).limit(LIMITE_A_FACTURER),
  ]);

  // Accès absent ou non utilisé : le message exact, si l'adresse donne le motif et la tâche (sinon le message d'avant)
  const messageManque = manque ? messageTacheSansAcces(motif, tachesMiya?.find((t) => t.id === tache)) : null;
  // Pas de paiement attendu avant le dépôt : une facture pas encore déposée sur la plateforme (ou pas encore envoyée)
  // n'est ni « en attente de paiement » ni « en retard » ; celles à déposer par vous et les autres pas encore envoyées
  // sont montrées à part, sur la même carte
  const { attente, aDeposer, nonEnvoyees } = facturesDuTableau(impayes ?? [], aDeposerLues);
  const du = attente.reduce((s, f) => s + Number(f.montant_ttc) - Number(f.montant_paye), 0);
  const retard = attente.filter((f) => f.statut === "en_retard");
  const pieces = (stock ?? []).reduce((s, m) => s + m.quantite, 0);

  const I = { size: 20, strokeWidth: 1.75, "aria-hidden": true } as const;
  return (
    <div className="page tableau-travail">
      <header className="page-tete">
        <div>
          <h1>Tableau de bord</h1>
          <p className="page-sous">Ce qui demande votre attention aujourd&apos;hui, et ce que Miya peut faire pour vous.</p>
        </div>
      </header>

      {(enCours ?? []).map((m) => (
        <Link key={m.id} href={`/espace/missions/${m.id}`} className={`notice${m.statut === "prise_en_main" ? " attention" : ""}`}>
          {m.statut === "en_cours" ? <span className="point-actif" aria-hidden /> : m.statut === "prise_en_main" ? <Hand {...I} /> : <Clock {...I} />}
          <span className="notice-texte">
            <strong>{m.statut === "prise_en_main" ? "Miya a besoin de vous" : m.statut === "en_cours" ? "Miya travaille en ce moment" : "Bientôt"}</strong> · {m.titre}
          </span>
          <span className="muted">Regarder en direct</span>
          <ChevronRight {...I} />
        </Link>
      ))}

      <section className="section tableau-confier" id="confier" aria-labelledby="titre-confier">
        <div className="section-tete">
          <div>
            <h2 id="titre-confier">Confier une tâche à Miya</h2>
            <p className="page-sous">Pour un nouveau client, un dossier déjà ouvert ou une tâche du magasin.</p>
          </div>
        </div>
        <div className="confier-entrees">
          <Link href="/espace/vente" className="carte-action">
            <span className="tuile-icone"><Plus {...I} /></span>
            <strong>Nouvelle vente</strong>
            <span className="muted">Un nouveau client : ses pièces, sa mutuelle et où en est son dossier.</span>
          </Link>
          <div className="carte-action" id="dossier-existant">
            <span className="tuile-icone"><FolderSearch {...I} /></span>
            <strong>Dossier existant</strong>
            <span className="muted">Retrouvez un dossier du magasin, puis confiez-lui une tâche : Miya reprend ce qu’il contient déjà.</span>
            <form action="/espace/tableau#dossier-existant" className="confier-recherche" role="search">
              <label className="champ-recherche">
                <Search size={20} strokeWidth={1.75} aria-hidden />
                <input name="dossier" defaultValue={dossier ?? ""} placeholder="Nom ou n° de PEC" aria-label="Chercher un dossier : nom du client ou n° de PEC" required minLength={2} />
              </label>
              <button className="secondary">Chercher</button>
            </form>
          </div>
          <Link href="/espace/confier/magasin" className="carte-action">
            <span className="tuile-icone"><Store {...I} /></span>
            <strong>Tâche du magasin</strong>
            <span className="muted">Une tâche sans client, par exemple contrôler les prises en charge en attente. Aucune vente n&apos;est créée.</span>
          </Link>
        </div>
        {dossier !== undefined && (
          <div className="carte confier-resultats" role="status">
            {erreurRecherche ? <p className="error" role="alert">La recherche n&apos;a pas abouti. Réessayez dans un instant.</p>
              : recherche.length < 2 ? <p className="muted">Écrivez au moins deux lettres du nom du client.</p>
              : !trouves?.length ? (
                <p className="muted">Aucun dossier ne correspond à « {recherche} ». Pour un nouveau client, passez par <Link href="/espace/vente">Nouvelle vente</Link>.</p>
              ) : (
                <>
                  <h3>{trouves.length > RESULTATS
                    ? `Les ${RESULTATS} dossiers les plus récents pour « ${recherche} »`
                    : `${trouves.length} dossier${trouves.length > 1 ? "s" : ""} pour « ${recherche} »`}</h3>
                  <ul className="lignes">
                    {trouves.slice(0, RESULTATS).map((d) => (
                      <li key={d.id}>
                        <span className="ligne-texte">
                          <strong>{d.titre}</strong>
                          <small>{d.type ?? "Lunettes"}{d.parent_id ? " (sous-dossier)" : ""} · {etapesFacture.get(d.id) ?? ETAPE_LIBELLE[d.etape] ?? d.etape} · mis à jour le {jour(d.updated_at)}</small>
                        </span>
                        <span className="confier-liens">
                          <Link href={`/espace/confier/dossier?dossier=${d.id}`} className="btn primaire petit">Confier une tâche <ChevronRight size={16} strokeWidth={1.75} aria-hidden /></Link>
                          <Link href={`/espace/dossiers/${d.id}#${RUBRIQUE_DEMANDER}`} className="btn secondaire petit">Demander à Miya <ChevronRight size={16} strokeWidth={1.75} aria-hidden /></Link>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="muted"><Link href={`/espace/dossiers?q=${encodeURIComponent(recherche)}&clos=1`}>{trouves.length > RESULTATS ? "Voir tous ces dossiers dans la liste" : "Voir ces dossiers dans la liste"}</Link></p>
                </>
              )}
          </div>
        )}
      </section>

      <section className="stats" aria-label="Chiffres du jour">
        <Link href="/espace/a-traiter" className="stat"><span className="stat-libelle"><ListTodo size={16} strokeWidth={1.75} aria-hidden />Tâches à faire</span><span className="stat-valeur">{erreurTaches ? "—" : totalTaches ?? taches?.length ?? 0}</span></Link>
        <div className="stat stat-double">
          <Link href="/espace/factures" className="stat-lien"><span className="stat-libelle"><Euro size={16} strokeWidth={1.75} aria-hidden />En attente de paiement</span><span className="stat-valeur">{euros(du)}</span></Link>
          {aDeposer.nombre > 0 && <Link href="/espace/facturer-plateformes" className="stat-sous">{texteADeposer(aDeposer)}</Link>}
          {nonEnvoyees.nombre > 0 && <Link href="/espace/factures" className="stat-sous">{texteNonEnvoyees(nonEnvoyees)}</Link>}
        </div>
        <Link href="/espace/factures" className={`stat${retard.length ? " attention" : ""}`}><span className="stat-libelle"><AlarmClock size={16} strokeWidth={1.75} aria-hidden />Factures en retard</span><span className="stat-valeur">{retard.length}</span></Link>
        <Link href="/espace/emails" className="stat"><span className="stat-libelle"><Mail size={16} strokeWidth={1.75} aria-hidden />E-mails à traiter</span><span className="stat-valeur">{emailsATraiter ?? 0}</span></Link>
        <Link href="/espace/stock" className="stat"><span className="stat-libelle"><Glasses size={16} strokeWidth={1.75} aria-hidden />Montures en stock</span><span className="stat-valeur">{pieces}</span></Link>
      </section>

      <div className="tableau-priorites">
        <section className="carte tableau-demande" aria-labelledby="titre-depot">
          <h2 id="titre-depot">Que puis-je faire pour vous ?</h2>
          <p className="page-sous">Décrivez votre demande ou joignez un document.</p>
          <Depot compact />
        </section>

        <section className="carte tableau-a-faire" id="a-faire" aria-labelledby="titre-a-faire">
          <div className="section-tete">
            <div><h2 id="titre-a-faire">À faire</h2><p className="page-sous">{erreurTaches ? "Chargement impossible" : `${totalTaches ?? taches?.length ?? 0} tâche(s) à traiter`}</p></div>
            <span className="actions-ligne">
              {boite && (
                <form action={releverMaintenant}><button className="secondary petit"><RefreshCw size={16} strokeWidth={1.75} aria-hidden />Relever les emails</button></form>
              )}
              {!!taches?.length && (
                <form action={supprimerDoublons}><button className="secondary petit">Supprimer les doublons</button></form>
              )}
            </span>
          </div>
          {!boite && (
            <p className="notice"><Mail {...I} /><span className="notice-texte"><Link href="/espace/reglages">Connectez votre boîte mail</Link> pour que j&apos;en assure le suivi automatiquement.</span></p>
          )}
          {erreurTaches ? <p className="error" role="alert">Impossible de charger les tâches.</p> : taches?.length ? (
            <ListePaginee taille={5} className="taches" libelle="Tâches à faire">{(taches as TacheRow[]).map((t) => <Tache key={t.id} t={t} />)}</ListePaginee>
          ) : (
            <p className="muted">Rien à faire pour l&apos;instant.</p>
          )}
          {totalTaches !== null && totalTaches > (taches?.length ?? 0) && <p className="muted">Les {taches?.length ?? 0} tâches les plus récentes sont affichées ici.</p>}
          <Link href="/espace/a-traiter" className="btn secondaire tableau-tout">Voir l’espace À traiter <ChevronRight {...I}/></Link>
        </section>
      </div>

      <section className="section tableau-taches-miya" id="taches-magasin" aria-labelledby="titre-taches-miya">
        <div className="section-tete">
          <div>
            <h2 id="titre-taches-miya">Demander une tâche à Miya</h2>
            <p className="page-sous">Les tâches prêtes à lancer pour votre magasin. Pour choisir la période, le périmètre ou une date, ouvrez « Tâche du magasin ».</p>
          </div>
          <Link href="/espace/confier/magasin" className="btn secondaire">Tâche du magasin <ChevronRight {...I} /></Link>
        </div>
        {manque && (messageManque
          ? <p className="notice attention" role="alert"><TriangleAlert {...I} /><span className="notice-texte">{messageManque} <Link href="/espace/acces">Ouvrir Sites et accès</Link></span></p>
          : <p className="notice attention" role="alert"><TriangleAlert {...I} /><span className="notice-texte">Ajoutez d&apos;abord votre accès « {manque} » dans <Link href="/espace/acces">Sites et accès</Link>, puis relancez la tâche.</span></p>)}
        {tachesMiya?.length ? (
          <div className="cartes-action">
            {tachesMiya.map((t) => (
              <form key={t.id} action={lancerTacheMiya} className="carte-action">
                <input type="hidden" name="tache_id" value={t.id} />
                <span className="tuile-icone"><ListChecks {...I} /></span>
                <strong>{t.titre}</strong>
                <span className="muted">{t.description || (t.site ? `Sur ${t.site}` : "")}</span>
                <button className="secondary"><Play size={18} strokeWidth={1.75} aria-hidden />Lancer</button>
              </form>
            ))}
          </div>
        ) : <p className="muted">Aucune tâche du magasin n&apos;est encore prête à lancer pour votre magasin. Les tâches sans client, comme le contrôle des prises en charge en attente, apparaîtront ici dès qu&apos;elles seront disponibles. Pour un client, passez par <Link href="/espace/vente">Nouvelle vente</Link> ou sa fiche dossier.</p>}
      </section>

      <details className="depliable">
        <summary>Autres assistants : ordonnance, devis, dérogation, stock, courrier… <ChevronDown {...I} /></summary>
        <div className="depliable-corps">
          <div className="section-tete"><h3>Compétences de Miya</h3><Link href="/espace/competences" className="btn secondaire">Voir par famille <ChevronRight {...I} /></Link></div>
          <div className="cartes-action">
            {AGENTS.map((a) => (
              <Link key={a.id} href={`/espace/agents/${a.id}`} className="carte-action">
                <span className="tuile-icone"><IconeMetier nom={a.icone} /></span>
                <strong>{a.titre}</strong>
                <span className="muted">{a.description}</span>
              </Link>
            ))}
          </div>
        </div>
      </details>
    </div>
  );
}
