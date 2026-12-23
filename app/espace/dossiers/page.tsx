import Link from "next/link";
import { Bell, ChevronRight, Clock, CornerDownRight, FolderOpen, Info, MessageCircle, Pause, Plus, Search, Trash2 } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { libellesFactureNonEnvoyee } from "@/lib/facture-logiciel";
import { ETAPES, ETAPE_LIBELLE } from "@/lib/dossiers";
import { sansEmoji } from "@/lib/affichage-texte";
import {
  ETATS_TRAITEMENT, LIBELLE_SANS_DEMANDE, PLATEFORME_NON_RENSEIGNEE, SANS_DEMANDE, clePlateforme, court, etatDuDossier, fileDuDossier,
  lignesDossiers, plateformeDuDossier, positionsDansLaFile, type EtatDossier, type FileDossier,
} from "@/lib/etat-dossier";
import { Tableau, type CarteDossier } from "./Tableau";
import { compterClosCaches, LIMITE_DOSSIERS, lireDossiers, lireFile } from "./lecture";
import { phraseClosCaches } from "@/lib/dossier-clos-garde";
import { prevueLe } from "@/lib/mission-prevue";
import { maintenantParis } from "@/lib/tache-lancement";
import { LIBELLE_EN_PAUSE } from "@/lib/mission-pause";
import "./liste.css";

const LIMITE = LIMITE_DOSSIERS;

/** Date lisible ; une valeur illisible est affichée telle quelle au lieu de faire échouer toute la page. */
const date = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
};
const euros = (v?: string) => {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n) : String(v);
};

/** Étape : libellé sobre ; seule l'attente de document (attention) et le payé (succès) sont colorés. */
const TON: Record<string, string> = { attente_document: "attention", paye: "succes" };
function EtapeChip({ etape, libelle }: { etape: string; libelle?: string }) {
  return <span className={`chip ${TON[etape] ?? ""}`}>{libelle ?? ETAPE_LIBELLE[etape] ?? etape}</span>;
}

type Suivi = { etat: EtatDossier; plateforme: string | null; file: FileDossier };
type Dossier = Omit<CarteDossier, "suivi"> & { type: string; parent_id: string | null; suivi: Suivi | null };

/** Mission à valider ou en pause : les boutons « Valider et lancer » et « Reprendre » sont sur la page des missions. */
const LIEN_MISSION: Record<string, string> = { a_valider: "Valider la mission", pause_budget: "Voir la mission en pause" };
/** Une mission prévue à une date n'attend pas l'opticien : son lien mène à sa page (« Lancer maintenant » y est). */
const LIEN_PREVUE = "Voir la mission prévue";

/** Ce que fait Miya sur le dossier : elle attend l'opticien (motif et lien vers la conversation), travaille, ou attend son tour. */
function Miya({ id, file, dejaDit = "" }: { id: string; file: FileDossier; dejaDit?: string }) {
  if (!file) return null;
  if (file.genre === "en_cours") return <span className="suivi-miya"><span className="point-actif" aria-hidden />Miya y travaille</span>;
  if (file.genre === "file") return <span className="suivi-miya"><Clock size={16} strokeWidth={1.75} aria-hidden />{file.position ? `En attente, position ${file.position}` : "En attente"}</span>;
  // Mission en pause : ni bloquée ni urgente, « Reprendre » est sur sa page
  if (file.genre === "pause") {
    return <span className="suivi-miya">
      <span><Pause size={16} strokeWidth={1.75} aria-hidden />{LIBELLE_EN_PAUSE}</span>
      <Link href={`/espace/missions/${file.missionId}`} className="lien-conversation"><ChevronRight size={16} strokeWidth={1.75} aria-hidden />Reprendre</Link>
    </span>;
  }
  if (file.genre === "prevue") {
    return <span className="suivi-miya">
      {!dejaDit.toLowerCase().includes(file.libelle.toLowerCase()) && <span><Clock size={16} strokeWidth={1.75} aria-hidden />{file.libelle}</span>}
      <Link href={`/espace/missions/${file.missionId}`} className="lien-conversation"><ChevronRight size={16} strokeWidth={1.75} aria-hidden />{LIEN_PREVUE}</Link>
    </span>;
  }
  // Le motif n'est pas répété quand la raison de l'état le donne déjà
  const motif = sansEmoji(file.motif);
  return (
    <span className="suivi-miya attend">
      {!dejaDit.includes(motif.replace(/…$/, "")) && <span>{motif}</span>}
      {LIEN_MISSION[file.statut] && <Link href="/espace/missions?vue=intervention" className="lien-conversation"><ChevronRight size={16} strokeWidth={1.75} aria-hidden />{LIEN_MISSION[file.statut]}</Link>}
      <Link href={`/espace/dossiers/${id}#conversation`} className="lien-conversation"><MessageCircle size={16} strokeWidth={1.75} aria-hidden />Répondre dans la conversation</Link>
    </span>
  );
}

/** O02 — Dossiers clients : liste (cartes sur téléphone) ou Kanban, recherche, filtres, sous-dossiers, état de traitement. */
export default async function DossiersPage({ searchParams }: {
  searchParams: Promise<{ vue?: string; nom?: string; q?: string; etape?: string; clos?: string; corbeille?: string; plateforme?: string; etat?: string }>;
}) {
  const { vue = "liste", nom = "", q = "", etape = "", clos, corbeille, plateforme = "", etat = "" } = await searchParams;
  const { supabase, user } = await requireUser();

  // Une lecture pour la liste, une pour la file de Miya. Si la lecture détaillée échoue, la liste d'avant
  // reste affichée telle quelle, sans état ni file.
  const filtres = { nom, q, etape, clos };
  // Les missions prévues à une date (« à valider » jusqu'à leur jour) : seule leur date de départ est lue
  // Une recherche par nom ou par mot : les dossiers clos ou sans suite qui y répondent sont comptés (la liste les cache)
  const [avecSuivi, enAttente, { data: lancements }, closCaches] = await Promise.all([lireDossiers(supabase, user.id, filtres, true), lireFile(supabase),
    supabase.from("missions").select("id, lancement:donnees->lancement").eq("statut", "a_valider").not("donnees->lancement", "is", null).limit(LIMITE),
    compterClosCaches(supabase, user.id, filtres)]);
  const suiviCharge = !avecSuivi.error;
  const { data, error } = suiviCharge ? avecSuivi : await lireDossiers(supabase, user.id, filtres, false);
  const positions = positionsDansLaFile(enAttente);
  const maintenant = maintenantParis();
  const prevues = new Map(((lancements ?? []) as { id: string; lancement: unknown }[]).flatMap((m) => {
    const libelle = prevueLe({ statut: "a_valider", donnees: { lancement: m.lancement } }, maintenant);
    return libelle ? [[m.id, libelle] as const] : [];
  }));

  const tous: Dossier[] = data.map((d) => {
    const taches = d.taches ?? [];
    const missions = (d.missions ?? []).map((m) => (m.statut === "a_valider" && prevues.has(m.id) ? { ...m, prevue: prevues.get(m.id) } : m));
    const pec = d.prises_en_charge?.[0] ?? null;
    // Question posée par Miya quand elle passe la main : elle est notée dans la tâche créée pour l'opticien
    const motifs = new Map(taches.filter((t) => t.type === "prise_en_main" && t.lien?.mission_id).map((t) => [t.lien!.mission_id!, t.detail ?? ""]));
    return {
      id: d.id, titre: d.titre, type: d.type ?? "Lunettes", parent_id: d.parent_id, etape: d.etape, resume: d.resume ?? "",
      champs: (d.champs ?? {}) as Record<string, string>, updated_at: d.updated_at,
      taches: suiviCharge ? taches.length : taches[0]?.count ?? 0,
      suivi: suiviCharge ? {
        etat: etatDuDossier({ etape: d.etape, champs: d.champs, attente: d.attente, pec, missions }),
        plateforme: plateformeDuDossier(d.champs, pec),
        file: fileDuDossier(missions, positions, { attente: d.attente, motifs }),
      } : null,
    };
  });

  // Un même nom de plateforme écrit de deux façons (« almerys », « Almerys ») : la forme la plus fréquente est affichée
  const ecritures = new Map<string, Map<string, number>>();
  for (const d of tous) {
    if (!d.suivi?.plateforme) continue;
    const formes = ecritures.get(clePlateforme(d.suivi.plateforme)) ?? new Map<string, number>();
    ecritures.set(clePlateforme(d.suivi.plateforme), formes.set(d.suivi.plateforme, (formes.get(d.suivi.plateforme) ?? 0) + 1));
  }
  for (const d of tous) {
    if (!d.suivi?.plateforme) continue;
    const formes = [...ecritures.get(clePlateforme(d.suivi.plateforme))!].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"));
    d.suivi.plateforme = formes[0][0];
  }

  // Filtres par plateforme et par état : appliqués après le calcul, et comptés l'un en tenant compte de l'autre
  const cleDe = (d: Dossier) => (d.suivi?.plateforme ? clePlateforme(d.suivi.plateforme) : PLATEFORME_NON_RENSEIGNEE);
  const etatDe = (d: Dossier) => d.suivi?.etat.etat ?? SANS_DEMANDE;
  const filtrePlateforme = suiviCharge ? plateforme : "";
  const filtreEtat = suiviCharge && (etat === SANS_DEMANDE || ETATS_TRAITEMENT.some((e) => e.id === etat)) ? etat : "";
  const selonEtat = tous.filter((d) => !filtreEtat || etatDe(d) === filtreEtat);
  const selonPlateforme = tous.filter((d) => !filtrePlateforme || cleDe(d) === filtrePlateforme);
  const dossiers = selonEtat.filter((d) => !filtrePlateforme || cleDe(d) === filtrePlateforme);
  const choixPlateformes = new Map<string, { libelle: string; n: number }>();
  for (const d of selonEtat) {
    const cle = cleDe(d);
    const ligne = choixPlateformes.get(cle) ?? { libelle: d.suivi?.plateforme ?? "Non renseignée", n: 0 };
    choixPlateformes.set(cle, { ...ligne, n: ligne.n + 1 });
  }
  if (filtrePlateforme && !choixPlateformes.has(filtrePlateforme)) {
    choixPlateformes.set(filtrePlateforme, { libelle: filtrePlateforme === PLATEFORME_NON_RENSEIGNEE ? "Non renseignée" : plateforme, n: 0 });
  }
  const plateformes = [...choixPlateformes].sort(([a, x], [b, y]) =>
    Number(a === PLATEFORME_NON_RENSEIGNEE) - Number(b === PLATEFORME_NON_RENSEIGNEE) || x.libelle.localeCompare(y.libelle, "fr"));
  const parEtat = (id: string) => selonPlateforme.filter((d) => etatDe(d) === id).length;

  // Une ligne par dossier, chaque dossier une seule fois : le compteur est le nombre de lignes
  const lignes = lignesDossiers(dossiers);
  // « Facturé » ne veut pas dire « envoyé » : les dossiers dont la facture n'est pas encore partie chez la mutuelle,
  // ou pas encore facturée par l'opticien sur la plateforme (« Facturé sur le logiciel · à facturer sur … »)
  const nonEnvoyees = await libellesFactureNonEnvoyee(supabase, user.id, tous.filter((d) => d.etape === "facture").map((d) => d.id));
  const titres = new Map(tous.map((d) => [d.id, d.titre]));
  const sousDossiers = dossiers.filter((d) => d.parent_id).length;

  const filtre = !!(nom || q || etape || clos || filtrePlateforme || filtreEtat);
  const tronque = tous.length >= LIMITE;
  const lien = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries({ vue, nom, q, etape, clos, plateforme, etat, ...p })) if (v) s.set(k, v);
    return `/espace/dossiers?${s}`;
  };
  const pluriel = (n: number) => (n > 1 ? "s" : "");
  const detailSous = sousDossiers ? ` (dont ${sousDossiers} sous-dossier${pluriel(sousDossiers)})` : "";
  const nombre = tronque
    ? (filtrePlateforme || filtreEtat ? `${lignes.length} dossier${pluriel(lignes.length)} parmi les ${LIMITE} plus récents` : `${LIMITE} premiers dossiers affichés`)
    : `${lignes.length} dossier${pluriel(lignes.length)}${filtre ? "" : " en cours"}${detailSous}`;
  const vide = <span className="vide">—</span>;
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const echeance = (s: Suivi) => s.etat.echeance && (
    <small className={`suivi-echeance${s.etat.echeance.date < aujourdhui ? " depassee" : ""}`}>
      {s.etat.echeance.motif} : {date(s.etat.echeance.date)}
    </small>
  );
  const etatChip = (s: Suivi) => <span className={`chip ${s.etat.ton}`}>{s.etat.libelle}</span>;
  const aFaire = (d: Dossier) => d.taches > 0 && <span className="a-faire"><Bell size={16} strokeWidth={1.75} aria-hidden />{d.taches} tâche{pluriel(d.taches)}</span>;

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
      {!error && !suiviCharge && (
        <p className="notice attention" role="status"><Info size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte">L&apos;état de traitement, la plateforme et la file de Miya n&apos;ont pas pu être chargés. La liste des dossiers reste complète.</span></p>
      )}

      {/* La clé reconstruit le formulaire quand l'adresse change (« Réinitialiser », menu) : les listes affichent les filtres réels */}
      <form key={[nom, q, etape, clos ?? "", filtrePlateforme, filtreEtat].join("|")} className="filtres-dossiers" action="/espace/dossiers">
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
          {suiviCharge && <>
            <label className="champ">
              <span className="libelle">Plateforme</span>
              <select name="plateforme" defaultValue={filtrePlateforme}>
                <option value="">Toutes les plateformes</option>
                {plateformes.map(([cle, p]) => <option key={cle} value={cle}>{p.libelle} ({p.n})</option>)}
              </select>
            </label>
            <label className="champ">
              <span className="libelle">État de traitement</span>
              <select name="etat" defaultValue={filtreEtat}>
                <option value="">Tous les états</option>
                {ETATS_TRAITEMENT.map((e) => <option key={e.id} value={e.id}>{e.libelle} ({parEtat(e.id)})</option>)}
                <option value={SANS_DEMANDE}>{LIBELLE_SANS_DEMANDE} ({parEtat(SANS_DEMANDE)})</option>
              </select>
            </label>
          </>}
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
      {!error && lignes.length > 0 && closCaches > 0 && (
        <p className="notice" role="status"><Info size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte">{phraseClosCaches(closCaches, false)} <Link href={lien({ clos: "1" })}>Afficher les clos et sans suite</Link></span></p>
      )}

      {error ? (
        <div className="etat erreur" role="alert">
          <h3>Les dossiers n&apos;ont pas pu être chargés.</h3>
          <p>Ce n&apos;est pas une liste vide. Réessayez dans un instant.</p>
          <Link href={lien({})} className="btn secondaire">Réessayer</Link>
        </div>
      ) : !lignes.length ? (
        <div className="etat">
          <FolderOpen size={28} strokeWidth={1.75} aria-hidden />
          <h3>{closCaches ? "Aucun dossier en cours ne correspond à cette recherche." : filtre ? "Aucun dossier ne correspond à ces filtres." : "Aucun dossier en cours."}</h3>
          {closCaches > 0 && <p>{phraseClosCaches(closCaches, true)}</p>}
          {closCaches > 0 && <Link href={lien({ clos: "1" })} className="btn primaire">Afficher les clos et sans suite</Link>}
          {filtre
            ? <Link href={`/espace/dossiers?vue=${vue}`} className="btn secondaire">Réinitialiser les filtres</Link>
            : <Link href="/espace/vente" className="btn primaire"><Plus size={20} strokeWidth={1.75} aria-hidden />Nouvelle vente</Link>}
        </div>
      ) : vue === "tableau" ? (
        <Tableau dossiers={dossiers.map(({ suivi, ...d }) => ({
          ...d,
          libelleFacture: nonEnvoyees.get(d.id),
          suivi: suivi ? {
            libelle: suivi.etat.libelle, ton: suivi.etat.ton,
            miya: suivi.file?.genre === "opticien" ? "Miya attend votre réponse" : suivi.file?.genre === "en_cours" ? "Miya y travaille"
              : suivi.file?.genre === "file" ? (suivi.file.position ? `En attente, position ${suivi.file.position}` : "En attente")
              : suivi.file?.genre === "prevue" ? suivi.file.libelle : suivi.file?.genre === "pause" ? LIBELLE_EN_PAUSE : undefined,
          } : undefined,
        }))} />
      ) : (
        <>
          {/* Ordinateur : une ligne par dossier, les informations regroupées par colonne */}
          <div className="table-cadre">
            <table className={`table-dossiers liste-suivi${suiviCharge ? "" : " sans-suivi"}`}>
              <thead>
                <tr>
                  <th scope="col">Client</th><th scope="col">Étape</th><th scope="col">Mutuelle{suiviCharge && " et plateforme"}</th>
                  {suiviCharge && <><th scope="col">État de traitement</th><th scope="col">Dernier résultat</th></>}
                  {!suiviCharge && <th scope="col">Où en est-on</th>}
                  <th scope="col">{suiviCharge ? "Prochain geste et Miya" : "À faire"}</th>
                </tr>
              </thead>
              <tbody>
                {lignes.map(({ d, niveau }) => {
                  const s = d.suivi;
                  const resultat = s?.etat.dernierResultat ? sansEmoji(s.etat.dernierResultat) : "";
                  return (
                    <tr key={d.id} className={niveau ? `sous-dossier${niveau > 1 ? " sous-sous-dossier" : ""}` : ""}>
                      <td>
                        <Link href={`/espace/dossiers/${d.id}`} className="lien-ligne">
                          {niveau > 0 && <CornerDownRight size={16} strokeWidth={1.75} aria-label="Sous-dossier de" />}
                          {d.titre}
                        </Link>
                        <small className="suivi-sous">{d.type}{d.parent_id && !niveau ? ` · sous-dossier de ${titres.get(d.parent_id) ?? "un dossier masqué par les filtres"}` : ""}</small>
                        <small className="suivi-sous date">Mis à jour le {date(d.updated_at)}</small>
                      </td>
                      <td><EtapeChip etape={d.etape} libelle={nonEnvoyees.get(d.id)} /></td>
                      <td>
                        {d.champs.mutuelle || vide}
                        {s && <small className="suivi-sous">{s.plateforme ?? "Plateforme non renseignée"}</small>}
                        {(d.champs.offre || d.champs.reste_a_charge) && (
                          <small className="suivi-sous">{[d.champs.offre && `Offre ${d.champs.offre}`, euros(d.champs.reste_a_charge) && `RAC ${euros(d.champs.reste_a_charge)}`].filter(Boolean).join(" · ")}</small>
                        )}
                      </td>
                      {s && <>
                        <td className="suivi-etat">{etatChip(s)}<small className="suivi-sous">{sansEmoji(s.etat.raison)}</small></td>
                        <td className="resume">
                          {resultat || (d.resume ? court(d.resume, 160) : vide)}
                          {resultat && d.resume && <small className="suivi-sous suivi-resume">{court(d.resume, 160)}</small>}
                        </td>
                      </>}
                      {!s && <td className="resume">{d.resume || vide}</td>}
                      <td className="suivi-geste">
                        {s && <span>{s.etat.prochainGeste}</span>}
                        {s && echeance(s)}
                        {s && <Miya id={d.id} file={s.file} dejaDit={s.etat.raison} />}
                        {aFaire(d)}
                        {!s && !d.taches && vide}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Téléphone : une carte courte par dossier, toutes les informations restent lisibles */}
          <ul className="cartes-dossiers">
            {lignes.map(({ d, niveau }) => {
              const s = d.suivi;
              const offre = [d.champs.offre, euros(d.champs.reste_a_charge) && `RAC ${euros(d.champs.reste_a_charge)}`].filter(Boolean).join(" · ");
              return (
                <li key={d.id}>
                  <div className={`carte-dossier carte-suivi${niveau ? " sous-dossier" : ""}`}>
                    <Link href={`/espace/dossiers/${d.id}`} className="carte-titre carte-lien">
                      <span>
                        <strong>{d.titre}</strong>
                        {d.parent_id && <small><CornerDownRight size={14} strokeWidth={1.75} aria-hidden />Sous-dossier de {titres.get(d.parent_id) ?? "un dossier masqué par les filtres"}</small>}
                        <small>{d.type} · mis à jour le {date(d.updated_at)}</small>
                      </span>
                      <ChevronRight size={20} strokeWidth={1.75} aria-hidden />
                    </Link>
                    <p className="carte-pastilles">
                      <span className="sr-only">Étape : </span><EtapeChip etape={d.etape} libelle={nonEnvoyees.get(d.id)} />
                      {s && <><span className="sr-only">État de traitement : </span>{etatChip(s)}</>}
                    </p>
                    {s && <p className="carte-raison">{sansEmoji(s.etat.raison)}</p>}
                    <dl>
                      <div><dt>Mutuelle</dt><dd>{d.champs.mutuelle || "—"}</dd></div>
                      {s && <div><dt>Plateforme</dt><dd>{s.plateforme ?? "Non renseignée"}</dd></div>}
                      <div><dt>Offre et RAC</dt><dd className="montant">{offre || "—"}</dd></div>
                      {s?.etat.dernierResultat && <div className="pleine"><dt>Dernier résultat</dt><dd>{sansEmoji(s.etat.dernierResultat)}</dd></div>}
                      <div className="pleine"><dt>Où en est-on</dt><dd>{d.resume ? (s ? court(d.resume, 220) : d.resume) : "—"}</dd></div>
                      {s && (
                        <div className="pleine"><dt>Prochain geste</dt>
                          <dd>{s.etat.prochainGeste}{echeance(s)}<Miya id={d.id} file={s.file} dejaDit={s.etat.raison} /></dd>
                        </div>
                      )}
                      <div><dt>À faire</dt><dd>{d.taches > 0 ? `${d.taches} tâche${pluriel(d.taches)}` : "—"}</dd></div>
                    </dl>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
