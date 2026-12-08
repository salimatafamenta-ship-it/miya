import { SuiviVente } from "./SuiviVente";
import type { SuiviVente as EtatVente } from "@/lib/vente-suivi";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { etapesSuivies, prochaineEtape } from "@/lib/processus/suivi";
import { avancerProcessus } from "./processus-actions";
import { sansEmoji } from "@/lib/affichage-texte";
import { OngletsDossier } from "./OngletsDossier";
import { SupprimerDossier } from "./SupprimerDossier";
import { ArrowLeft, Copy, CornerDownRight, CornerLeftUp, Download, FileText, FileWarning, MonitorPlay, Play, Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { Tache, type TacheRow } from "@/components/Tache";
import { BoutonEnvoi } from "@/components/BoutonEnvoi";
import { PiecesJointes } from "@/components/PiecesJointes";
import { BoutonAide } from "@/components/BoutonAide";
import { questionDuRobot } from "@/lib/question-robot";
import { AGENTS } from "@/lib/agents/definitions";

const LIBELLE_AGENT = new Map<string, string>([
  ...AGENTS.map((a): [string, string] => [a.id, a.titre]),
  ["suivi_processus", "Suivi du parcours"],
]);

// Miya peut relancer un assistant depuis un commentaire : laisser le temps à Claude
export const maxDuration = 300;
import { CHAMPS, ETAPES, ETAPE_LIBELLE, TYPES_DOSSIER } from "@/lib/dossiers";
import { DirectDossier } from "@/components/DirectDossier";
import { ajouterCommentaire, ajouterDocumentsDossier, ajouterTacheDossier, etatMission, missionActiveDuDossier, changerEtape, creerSousDossier, dupliquerDossier, lancerTacheMiya, majChamps, majPec } from "../../actions";

const PEC_STATUT: Record<string, string> = {
  a_envoyer: "À envoyer", envoyee: "Envoyée", accordee: "Accordée", refusee: "Refusée",
  annulation_demandee: "Annulation demandée", annulee: "Annulée",
};
const FACTURE_STATUT: Record<string, string> = {
  brouillon: "Brouillon", emise: "À payer", envoyee: "Envoyée", payee_partiel: "Payée en partie", payee: "Payée", en_retard: "En retard", annulee: "Annulée",
};
const euro = (v: unknown) => Number.isFinite(Number(v)) ? Number(v).toLocaleString("fr-FR", { style: "currency", currency: "EUR" }) : String(v ?? "—");
const MISSION_STATUT: Record<string, string> = {
  a_valider: "à valider", en_attente: "en attente", en_cours: "en cours", prise_en_main: "prise en main",
  terminee: "terminée", echec: "échec", besoin_humain: "besoin de vous", attente_document: "en attente de document", annulee: "annulée", pause_budget: "en pause (budget)",
};

type Evenement = { t: string; icone: string; qui: string; texte: string; genre: string; lien?: string };

import { pointsDisponibles, type ParcoursPoints, type PlanProcessus } from "@/lib/points-depart";
import { PointsDossier } from "./PointsDossier";
import type { ChoixVente } from "@/lib/vente";

type VenteDossier = ChoixVente & {
  point: { id: string; nom: string; dejaRealise?: string };
  processus: { plan: PlanProcessus; indisponibles: string[] } | null;
};

function ParcoursVente({ plan }: { plan: PlanProcessus }) {
  return <ol>{plan.etapes.map((e, i) => <li key={i}>
    {e.texte}{e.information && <p>À vérifier · {e.information}</p>}{e.exception && <p>Exception · {e.exception}</p>}{e.reussite && <p>Résultat attendu · {e.reussite}</p>}{e.mode === "attente" ? " · Attendre l’opticien" : e.mode === "facultative" ? " · Facultative" : ""}
    {e.attention && <small> · {e.attention}</small>}
    {e.enfant && <ParcoursVente plan={e.enfant} />}
  </li>)}</ol>;
}

/** Fiche dossier façon Asana : résumé, champs, fil chronologique, tâches, commentaires, documents. */
export default async function DossierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await requireUser();

  const { data: d } = await supabase.from("dossiers").select("*").eq("id", id).maybeSingle();
  if (!d) notFound();

  const [{ data: obs }, { data: docs }, { data: taches }, { data: factures }, { data: pecs }, { data: missions }] = await Promise.all([
    supabase.from("observations").select("id, auteur, auteur_nom, agent_id, genre, texte, created_at").eq("dossier_id", id),
    supabase.from("documents").select("id, nom, type, chemin, source, envoye_logiciel, temporaire, expire_le, created_at").eq("dossier_id", id).order("created_at", { ascending: false }),
    supabase.from("taches").select("id, titre, detail, type, lien, created_at, dossier_id").eq("dossier_id", id).eq("statut", "a_faire"),
    supabase.from("factures").select("numero, montant_ttc, montant_paye, statut").eq("dossier_id", id),
    supabase.from("prises_en_charge")
      .select("id, organisme, plateforme, numero_pec, montant_demande, montant_accorde, statut, motif, date_validite, created_at")
      .eq("dossier_id", id).order("created_at", { ascending: false }),
    supabase.from("missions").select("id, titre, statut, created_at, updated_at, journal").eq("dossier_id", id),
  ]);
  const [{ data: sousDossiers }, { data: tachesMiya }, { data: parent }] = await Promise.all([
    supabase.from("dossiers").select("id, type, etape").eq("parent_id", id).order("created_at"),
    // Tâches publiées par le créateur de Miya : les options de l'opticien
    supabase.from("savoir_faire").select("id, titre, site, description").eq("publie", true).order("titre"),
    d.parent_id
      ? supabase.from("dossiers").select("id, titre, type").eq("id", d.parent_id).maybeSingle()
      : Promise.resolve({ data: null as { id: string; titre: string; type: string } | null }),
  ]);

  // Liens de téléchargement temporaires (1 h) vers le stockage privé
  const liens = new Map<string, string>();
  if (docs?.length) {
    const { data } = await supabase.storage.from("documents").createSignedUrls(docs.map((x) => x.chemin), 3600);
    data?.forEach((s, i) => s.signedUrl && liens.set(docs[i].id, s.signedUrl));
  }

  // Fil chronologique : tout ce qui s'est passé sur le dossier, du plus récent au plus ancien
  const fil: Evenement[] = [
    ...(obs ?? []).map((o) => ({
      t: o.created_at, genre: o.genre ?? "note",
      icone: o.genre === "commentaire" ? "MessageCircle" : o.genre === "correction" ? "Pencil" : o.auteur === "ia" ? "Sparkles" : "User",
      qui: o.auteur === "ia"
        ? `Miya${o.agent_id ? ` · ${LIBELLE_AGENT.get(o.agent_id) ?? o.agent_id.replace(/[_-]+/g, " ")}` : ""}`
        : (o.auteur_nom ?? "Opticien"),
      texte: o.texte,
    })),
    ...(missions ?? []).map((m) => ({
      t: m.created_at, genre: "mission", icone: "Workflow", qui: "Miya · robot",
      texte: `${m.titre} — ${MISSION_STATUT[m.statut] ?? m.statut}`, lien: `/espace/missions/${m.id}`,
    })),
    // Le robot attend une réponse : sa question devient un message de Miya dans la conversation
    ...(missions ?? []).filter((m) => ["prise_en_main", "besoin_humain"].includes(m.statut) && questionDuRobot(m.journal)).map((m) => ({
      t: m.updated_at ?? m.created_at, genre: "note", icone: "", qui: "Miya · robot",
      texte: `${questionDuRobot(m.journal)}\n(Répondez ici ou sur la page de la mission.)\n/espace/missions/${m.id}`,
    })),
    ...(docs ?? []).map((doc) => ({
      t: doc.created_at, genre: "document", icone: "", qui: doc.source === "email" ? "Email" : "Scan",
      texte: `Document ajouté : ${doc.nom}`, lien: liens.get(doc.id),
    })),
  ].sort((a, b) => b.t.localeCompare(a.t));

  const champs = (d.champs ?? {}) as Record<string, string>;
  const vente = (d.champs as { vente?: VenteDossier } | null)?.vente;
  const parcours = (d.champs as { parcours_points?: ParcoursPoints } | null)?.parcours_points;
  const processus = parcours?.processus ?? vente?.processus;
  const choixPoints = processus ? [] : await pointsDisponibles(supabase, user.id, "existant");
  const etapesProcessus = processus ? etapesSuivies(id, processus.plan) : [];
  const statutProcessus = new Map((missions ?? []).map((m) => [m.id, m.statut]));
  const confirmees = new Set((obs ?? []).filter((o) => o.agent_id === "suivi_processus").map((o) => o.id));
  const suivante = prochaineEtape(etapesProcessus, statutProcessus, confirmees);
  // Mission du robot en cours : son écran s'affiche en direct en haut de la fiche
  const idDirect = await missionActiveDuDossier(id);
  const etatDirect = idDirect ? await etatMission(idDirect) : null;

  return (
    <div className="page fiche-dossier">
      <div className="actions-ligne">
        <Link href="/espace/dossiers" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Dossiers</Link>
        {parent && <Link href={`/espace/dossiers/${parent.id}`} className="retour"><CornerLeftUp size={18} strokeWidth={1.75} aria-hidden />Dossier principal : {parent.titre} ({parent.type})</Link>}
      </div>
      <header className="page-tete">
        <div>
          <h1>{d.titre}</h1>
          <p className="page-sous actions-ligne">
            <span>{d.type ?? "Lunettes"}</span>
            <span className={`chip ${{ attente_document: "attention", paye: "succes" }[d.etape as string] ?? ""}`}>{ETAPE_LIBELLE[d.etape] ?? d.etape}</span>
            {champs.mutuelle && <span>{champs.mutuelle}</span>}
          </p>
        </div>
        <div className="actions-ligne">
          <form action={changerEtape} className="actions-ligne">
            <input type="hidden" name="dossier_id" value={d.id} />
            <select name="etape" defaultValue={d.etape} aria-label="Étape du dossier">
              {ETAPES.map((e) => <option key={e} value={e}>{ETAPE_LIBELLE[e]}</option>)}
            </select>
            <button className="btn secondaire">Changer d'étape</button>
          </form>
          <form action={dupliquerDossier.bind(null, d.id)}>
            <button className="btn secondaire"><Copy size={18} strokeWidth={1.75} aria-hidden />Dupliquer</button>
          </form>
          <BoutonAide dossierId={d.id} />
          <SupprimerDossier id={d.id} titre={d.titre} />
        </div>
      </header>
      {!!choixPoints.length && <PointsDossier id={id} points={choixPoints.map(({ id, nom, requis, documents }) => ({ id, nom, requis, documents }))} documents={docs ?? []} />}
      {(vente?.point || processus) && <details className="carte depliable">
        <summary>{vente?.point ? "Instructions de la vente" : "Parcours du dossier"}</summary>
        <div className="depliable-corps stack">
          {vente?.point && <>
          <p>{vente.point.nom} · {vente.equipement}{vente.typeOptique && ` · ${vente.typeOptique}`} · {vente.couverture}</p>
          {vente.point.dejaRealise && <p>Déjà réalisé : {vente.point.dejaRealise}</p>}
          {vente.garanties && <p>Garanties à rechercher. {vente.garanties.apres === "validation"
            ? "Attendre la validation de l’opticien après obtention." : "Facturer seulement après obtention et vérification des conditions."}</p>}
          {vente.commande && <div>
            <p>{vente.commande.responsable}</p>
            {vente.commande.paires.length > 0 && <ol>{vente.commande.paires.map((p, i) => <li key={i}>
              {p.source === "ordonnance" ? "Correction de l’ordonnance" : `Autre correction · OD ${Object.values(p.od).filter(Boolean).join(" / ")} · OG ${Object.values(p.og).filter(Boolean).join(" / ")}`}
              { ` · Transition ${p.transition.toLocaleLowerCase("fr")} · ${p.antireflet}` }{p.instructions && ` · ${p.instructions}`}
            </li>)}</ol>}
          </div>}
          </>}
          {processus && <div>
            <strong>{processus.plan.titre}</strong>
            <ParcoursVente plan={processus.plan} />
            {etapesProcessus.length > 0 && <section aria-label="Suivi du processus">
              <h3>Suivi du processus</h3>
              <ol>{etapesProcessus.map((e) => {
                const statut = statutProcessus.get(e.id);
                return <li key={e.id}>
                  {e.libelle} · {confirmees.has(e.id) ? "Confirmée" : statut ? <Link href={`/espace/missions/${e.id}`}>{MISSION_STATUT[statut] ?? statut}</Link>
                    : e.blocage ?? (e.id === suivante?.id ? "Étape suivante" : "À venir")}
                </li>;
              })}</ol>
              {suivante && !suivante.blocage && (!statutProcessus.has(suivante.id)
                || ["echec", "annulee", "besoin_humain"].includes(statutProcessus.get(suivante.id) ?? "")) && <FormulaireActionProtegee
                action={avancerProcessus.bind(null, id, suivante.id)}
                libelle={suivante.methode ? "Lancer le rejeu surveillé" : "Confirmer l’étape"}
                attente="Enregistrement…">
                {statutProcessus.has(suivante.id) && <label><input type="checkbox" name="relire" required /> J’ai vérifié le résultat du précédent essai.</label>}
                {suivante.methode ? <label>Référence à rechercher<input name="reference" required maxLength={200} autoComplete="off" /></label>
                  : <>
                    <label><input type="checkbox" name="confirmer" required /> Je confirme avoir vérifié cette étape.</label>
                    {suivante.mode === "facultative" && <label><input type="checkbox" name="ignorer" /> Marquer cette étape facultative comme passée.</label>}
                  </>}
              </FormulaireActionProtegee>}
            </section>}
            {processus.indisponibles.length > 0 && <p>À former ou à vérifier : {processus.indisponibles.join(", ")}.</p>}
          </div>}
        </div>
      </details>}


      {vente && <SuiviVente id={id} vente={vente} suivi={(d.champs as { vente_suivi?: EtatVente } | null)?.vente_suivi ?? {}} documents={docs ?? []} />}
      <OngletsDossier />

      {d.etape === "attente_document" && d.attente && (
        <p className="notice attention" role="status">
          <FileWarning size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte">Il manque : <strong>{((d.attente as { documents?: string[] }).documents ?? []).join(", ")}</strong>
          {" "}— depuis le {new Date((d.attente as { depuis: string }).depuis).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}.
          {" "}Ajoutez-le dans « Documents » : Miya reprend toute seule. Sans document, classé « Sans suite » à J+15.</span>
        </p>
      )}

      <DirectDossier dossierId={d.id} initial={idDirect && etatDirect ? { id: idDirect, etat: etatDirect } : null} />

      <section className="carte resume-dossier" id="vue-ensemble" data-section-dossier="vue-ensemble">
        <h2>Où en est le dossier</h2>
        <p className="pre">{d.resume || "Miya n'a encore rien fait sur ce dossier."}</p>
      </section>

      <div className="fiche-colonnes">
        <div className="fiche-principale">
          <section className="carte" id="equipements" data-section-dossier="equipements">
            <h2>Équipements</h2>
            <p className="fiche-equipement-actuel"><strong>{d.type ?? "Lunettes"}</strong><span className="chip">Dossier affiché</span></p>
            <h3>Sous-dossiers · {sousDossiers?.length ?? 0}</h3>
            <ul className="sous-dossiers">
              {(sousDossiers ?? []).map((s) => (
                <li key={s.id} className="row between">
                  <Link href={`/espace/dossiers/${s.id}`}><CornerDownRight size={16} strokeWidth={1.75} aria-hidden /><strong>{s.type}</strong></Link>
                  <span className={`chip ${{ attente_document: "attention", paye: "succes" }[s.etape as string] ?? ""}`}>{ETAPE_LIBELLE[s.etape] ?? s.etape}</span>
                </li>
              ))}
            </ul>
            <form action={creerSousDossier} className="actions-ligne">
              <input type="hidden" name="parent_id" value={d.id} />
              <select name="type" defaultValue="Lentilles" aria-label="Type de sous-dossier">
                {TYPES_DOSSIER.filter((t) => t !== "Lunettes").map((t) => <option key={t}>{t}</option>)}
              </select>
              <button className="btn secondaire"><Plus size={18} strokeWidth={1.75} aria-hidden />Sous-dossier</button>
            </form>
          </section>

          <section className="carte conversation" id="conversation" data-section-dossier="conversation">
            <h2>Conversation avec Miya</h2>
            {/* Liste du plus récent au plus ancien, affichée à l'envers : on arrive en bas, sur le dernier message */}
            <ul className="bulles">
              {fil.map((e, i) => {
                const heure = new Date(e.t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
                const mission = e.texte.match(/\/espace\/missions\/[0-9a-f-]{36}/)?.[0];
                const texteBrut = mission ? e.texte.replace(mission, "").trim() : e.texte;
                const texte = e.qui.startsWith("Miya") && e.genre !== "document" ? sansEmoji(texteBrut) : texteBrut;
                const cote = e.genre === "commentaire" ? "moi" : e.qui.startsWith("Miya") && e.genre === "note" ? "miya" : "evenement";
                return (
                  <li key={i} className={`bulle ${cote} fil-${e.genre}`}>
                    <span className="qui">{cote === "miya" ? "Miya" : cote === "moi" ? e.qui : e.qui} · {heure}</span>
                    {e.lien ? <a href={e.lien}>{texte}</a> : <p className="pre">{texte}</p>}
                    {mission && <a href={mission} className="btn secondaire"><MonitorPlay size={18} strokeWidth={1.75} aria-hidden />Suivre Miya en direct</a>}
                  </li>
                );
              })}
              {!fil.length && <li className="bulle evenement">Écrivez à Miya ce qu'il faut faire sur ce dossier.</li>}
            </ul>
            <form action={ajouterCommentaire} className="saisie">
              <input type="hidden" name="dossier_id" value={d.id} />
              <textarea name="texte" rows={2} aria-label="Message ou note pour ce dossier" placeholder="Écrivez à Miya ou ajoutez une note…" required />
              <div className="row between">
                <label className="row muted"><input type="checkbox" name="miya" defaultChecked /> Miya lit et répond</label>
                <BoutonEnvoi attente="Miya réfléchit…">Envoyer</BoutonEnvoi>
              </div>
            </form>
          </section>
        </div>

        <aside className="fiche-panneau" aria-label="Informations administratives">
          <section className="carte" data-section-dossier="vue-ensemble">
            <h2>Informations du dossier</h2>
            <p className="muted">Remplis par Miya. Si vous corrigez une valeur, elle en tire une leçon pour les prochains dossiers.</p>
            <form action={majChamps} className="champs-dossier">
              <input type="hidden" name="dossier_id" value={d.id} />
              {CHAMPS.map((c) => (
                <label key={c.id}>{c.label}
                  {c.type === "choix" ? (
                    <select name={c.id} defaultValue={champs[c.id] ?? ""}>
                      <option value="">—</option>
                      {c.options!.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input name={c.id} defaultValue={champs[c.id] ?? ""} inputMode={c.type === "number" ? "decimal" : undefined} />
                  )}
                </label>
              ))}
              <button className="btn primaire">Enregistrer</button>
            </form>
          </section>

          <section className="carte" data-section-dossier="vue-ensemble">
            <h2>Demander à Miya</h2>
            {tachesMiya?.length ? (
              <form action={lancerTacheMiya} className="stack">
                <input type="hidden" name="dossier_id" value={d.id} />
                <select name="tache_id" aria-label="Tâche à lancer" required defaultValue="">
                  <option value="" disabled>Choisir une tâche…</option>
                  {tachesMiya.map((tm) => <option key={tm.id} value={tm.id}>{tm.titre}{tm.site ? ` — ${tm.site}` : ""}</option>)}
                </select>
                <button className="btn secondaire"><Play size={18} strokeWidth={1.75} aria-hidden />Lancer</button>
                <p className="muted">Miya fait la tâche dans le navigateur ; vous la regardez en direct.</p>
              </form>
            ) : <p className="muted">Aucune tâche disponible pour l'instant.</p>}
          </section>

          <section className="carte" data-section-dossier="vue-ensemble">
            <h2>À faire · {taches?.length ?? 0}</h2>
            {taches?.length ? <ul className="taches">{(taches as TacheRow[]).map((t) => <Tache key={t.id} t={t} />)}</ul>
              : <p className="muted">Aucune tâche en attente.</p>}
            <form action={ajouterTacheDossier} className="actions-ligne">
              <input type="hidden" name="dossier_id" value={d.id} />
              <input name="titre" placeholder="Nouvelle tâche (ex. rappeler le client)" required />
              <button className="btn secondaire"><Plus size={18} strokeWidth={1.75} aria-hidden />Tâche</button>
            </form>
          </section>

          <section className="carte" id="prise-en-charge" data-section-dossier="prise-en-charge">
            <div className="section-tete">
              <h2>Prises en charge</h2>
              <Link href="/espace/agents/prise_en_charge" className="btn secondaire petit"><Plus size={16} strokeWidth={1.75} aria-hidden />Demande ou annulation</Link>
            </div>
            {(pecs ?? []).map((p) => (
              <details key={p.id} className="pec">
                <summary>
                  <span className={`chip ${{ accordee: "succes", refusee: "danger", a_envoyer: "attention" }[p.statut as string] ?? ""}`}>{PEC_STATUT[p.statut] ?? p.statut}</span> · {p.organisme} ({p.plateforme})
                  {p.numero_pec && <> · n° {p.numero_pec}</>} · demandé {p.montant_demande ?? "—"} €
                  {p.montant_accorde != null && <> · accordé {p.montant_accorde} €</>}
                  {p.motif && <span className="muted"> — {p.motif}</span>}
                </summary>
                <form action={majPec} className="stack">
                  <input type="hidden" name="pec_id" value={p.id} />
                  <label>Nouveau statut
                    <select name="statut" defaultValue={p.statut}>
                      {Object.entries(PEC_STATUT).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <div className="row">
                    <label>N° d'accord<input name="numero_pec" defaultValue={p.numero_pec} /></label>
                    <label>Montant accordé (€)<input name="montant_accorde" size={8} /></label>
                    <label>Valable jusqu'au<input name="date_validite" type="date" defaultValue={p.date_validite ?? ""} /></label>
                  </div>
                  <label>Motif (refus ou annulation)<input name="motif" defaultValue={p.motif} /></label>
                  <button className="btn primaire">Mettre à jour</button>
                </form>
              </details>
            ))}
            {!pecs?.length && <p className="muted">Aucune prise en charge pour ce dossier.</p>}
          </section>

          <section className="carte" id="documents" data-section-dossier="documents">
            <h2>Documents · {docs?.length ?? 0}</h2>
            <p className="muted">L'ordonnance est rangée dans les scans de votre logiciel puis supprimée de Miya (5 jours au plus).</p>
            <form action={ajouterDocumentsDossier} className="stack">
              <input type="hidden" name="dossier_id" value={d.id} />
              <PiecesJointes name="fichier" texte="Ajouter des documents (photo ou PDF)" />
              <div className="row between">
                <label className="row muted"><input type="checkbox" name="miya" defaultChecked /> Prévenir Miya</label>
                <BoutonEnvoi className="secondary" attente="Envoi…">Ajouter au dossier</BoutonEnvoi>
              </div>
            </form>
            <ul className="docs">
              {(docs ?? []).map((doc) => {
                const lien = liens.get(doc.id);
                const image = doc.type.startsWith("image/");
                const pdf = doc.type === "application/pdf";
                return (
                  <li key={doc.id}>
                    <a href={lien} target="_blank" rel="noreferrer" className="pieces-vignette" title="Voir">
                      {image && lien ? <img src={lien} alt={doc.nom} /> : <span>{pdf ? "PDF" : <FileText size={20} strokeWidth={1.75} aria-hidden />}</span>}
                    </a>
                    <div className="stack pieces-info">
                      <span className="pieces-nom">{doc.nom}</span>
                      <span className="muted">
                        {{ email: "reçu par e-mail", portail: "récupéré sur la plateforme", genere: "créé par Miya" }[doc.source as string] ?? "ajouté"}
                        {" · "}{new Date(doc.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" })}
                        {doc.envoye_logiciel ? " · dans le logiciel" : ""}
                        {doc.temporaire ? (doc.expire_le
                          ? ` · supprimé le ${new Date(doc.expire_le).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}`
                          : " · temporaire") : ""}
                      </span>
                      {lien && (
                        <span className="row">
                          <a className="btn secondaire petit" href={lien} target="_blank" rel="noreferrer">Voir</a>
                          <a className="btn secondaire petit" href={lien} download={doc.nom}><Download size={16} strokeWidth={1.75} aria-hidden />Télécharger</a>
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="carte" id="facturation" data-section-dossier="facturation">
            <h2>Facturation et paiements</h2>
            {factures?.length ? (
              <ul className="lignes">{factures.map((f) => (
                <li key={f.numero}>
                  <span className="ligne-texte"><strong>{f.numero}</strong><small>{euro(f.montant_ttc)} · payé {euro(f.montant_paye)}</small></span>
                  <span className={`chip ${{ payee: "succes", en_retard: "attention", payee_partiel: "attention" }[f.statut as string] ?? ""}`}>{FACTURE_STATUT[f.statut] ?? f.statut}</span>
                </li>
              ))}</ul>
            ) : <p className="muted">Aucune facture pour ce dossier.</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}
