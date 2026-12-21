import Link from "next/link";
import { adminDb } from "@/lib/pilotage";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { catalogueInscription } from "@/lib/inscription-serveur";
import { ONGLETS } from "@/lib/inscription";
import { LIBELLE_ETAT, ordreSuivi, suiviInscription, type MagasinSuivi, type SignalRobot, type SuiviInscription } from "@/lib/suivi-inscriptions";
import "./inscriptions.css";

export const metadata = { title: "Inscriptions" };

const quand = (iso: string | null) => iso
  ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(iso)) : "—";
const jour = (iso: string | null) => iso ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeZone: "Europe/Paris" }).format(new Date(iso)) : "—";
const pl = (n: number, s: string, p = `${s}s`) => `${n} ${n > 1 ? p : s}`;
const TON_ETAT = { terminee: "succes", commencee: "attention", pas_commencee: "attention", ancien: "" } as const;
const ACCES = { compte: { texte: "Accès configuré", ton: "succes" }, favori: { texte: "Adresse seule", ton: "attention" }, aucun: { texte: "Accès à renseigner", ton: "attention" } } as const;
const METHODE = { essayee: { texte: "Méthode essayée", ton: "succes" }, ecrite: { texte: "Écrite, jamais essayée", ton: "" }, a_montrer: { texte: "À montrer", ton: "" } } as const;

/**
 * Suivi des inscriptions (créatrice, lecture seule) : chaque magasin, où en est son inscription, son mode, son
 * robot, le nombre de ses accès (jamais leur contenu), ce qui lui manque et ce qu'il reste à faire à la main
 * avant son premier lancement. Rien ne s'enregistre depuis cette page.
 */
export default async function SuiviInscriptions() {
  const db = await adminDb();
  const [{ data: magasins, error }, utilisateurs, { data: actifs }, { data: robots }, catalogue] = await Promise.all([
    db.from("magasins").select("owner_id, nom, email, created_at, mode_demo, onboarding_termine, robot, parametres, adresse, siret, numero_adeli, finess, telephone")
      .order("created_at", { ascending: false }),
    db.auth.admin.listUsers({ perPage: 1000 }),
    db.from("robots_actifs").select("cle, mode, owner_id, vu_le").order("vu_le", { ascending: false }).limit(200),
    db.from("robots_magasin").select("id, revoque_le"),
    catalogueInscription(null),
  ]);
  if (error) return <p className="error" role="alert">Impossible de lire la liste des magasins.</p>;

  // Les comptes créateurs (rôle admin) ne sont pas des magasins inscrits
  const admins = new Set((utilisateurs.data?.users ?? []).filter((u) => u.app_metadata?.role === "admin").map((u) => u.id));
  const emails = new Map((utilisateurs.data?.users ?? []).map((u) => [u.id, u.email ?? ""]));
  const clients = ((magasins ?? []) as MagasinSuivi[]).filter((m) => !admins.has(m.owner_id));
  const revoques = new Set((robots ?? []).filter((r) => r.revoque_le).map((r) => `robot:${r.id}`));
  const signaux = ((actifs ?? []) as SignalRobot[]).filter((s) => !revoques.has(s.cle));
  const maintenant = Date.now();
  // Les accès de chaque magasin, lus un magasin à la fois : leur nombre et leur fiche, jamais identifiant ni mot de passe
  const suivis = (await Promise.all(clients.map(async (m) => suiviInscription(
    catalogue, { ...m, email: m.email || emails.get(m.owner_id) || "" }, await accesDuMagasin(m.owner_id), signaux, maintenant,
  )))).sort(ordreSuivi);

  const enCours = suivis.filter((s) => s.etat === "commencee").length;
  const terminees = suivis.filter((s) => s.etat === "terminee").length;
  const prets = suivis.filter((s) => !s.etapes.length).length;

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Suivi des inscriptions</h1>
          <p className="page-sous">Où en est chaque magasin, ce qui lui manque et ce qu’il reste à faire à la main avant son premier lancement.
            Lecture seule : rien ne se modifie ici, et aucun accès n’est montré, seulement leur nombre.</p>
        </div>
      </header>

      <div className="kpis quatre">
        <div className="kpi"><span>Magasins</span><strong>{suivis.length}</strong><span className="muted">hors comptes créateurs</span></div>
        <div className={`kpi${enCours ? " alerte" : ""}`}><span>Inscriptions en cours</span><strong>{enCours}</strong><span className="muted">commencées, pas terminées</span></div>
        <div className="kpi"><span>Inscriptions terminées</span><strong>{terminees}</strong><span className="muted">avec le formulaire en trois onglets</span></div>
        <div className="kpi"><span>Prêts à lancer</span><strong>{prets}</strong><span className="muted">aucune étape manuelle restante</span></div>
      </div>

      {suivis.length ? (
        <div className="suivi-liste">{suivis.map((s) => <CarteMagasin key={s.ownerId} s={s} />)}</div>
      ) : <p className="muted">Aucun magasin inscrit pour le moment.</p>}
    </div>
  );
}

function CarteMagasin({ s }: { s: SuiviInscription }) {
  const etat = s.etat === "commencee" && s.onglet ? `${LIBELLE_ETAT.commencee} · onglet ${s.onglet} sur 3` : LIBELLE_ETAT[s.etat];
  const parOnglet = ONGLETS.map((o) => ({ titre: o.titre, pages: [...new Set(s.rubriques.filter((r) => r.onglet === o.n).map((r) => r.titre))] })).filter((g) => g.pages.length);
  return (
    <section className="carte suivi-carte" aria-label={s.nom}>
      <header className="suivi-tete">
        <div className="suivi-nom">
          <h2>{s.nom}</h2>
          <span className="muted">{s.email || "sans email"} · compte créé le {jour(s.creeLe)}</span>
        </div>
        <div className="suivi-puces">
          <span className={`chip ${TON_ETAT[s.etat]}`}>{etat}</span>
          <span className={`chip ${s.modeDemo ? "attention" : "succes"}`}>{s.modeDemo ? "Démonstration" : "Réel"}</span>
          <Link className="link" href={`/espace/admin/clients/${s.ownerId}`}>Fiche client</Link>
        </div>
      </header>

      <div className="suivi-corps">
        <dl className="suivi-faits">
          <div><dt>Inscription</dt><dd>
            {s.etat === "pas_commencee" ? "Le magasin n’a pas encore ouvert le formulaire."
              : s.etat === "ancien" && !s.commenceLe ? "Compte inscrit avant le formulaire en trois onglets : ses réglages restent ceux d’avant."
              : <>
                  {s.commenceLe ? `Commencée le ${quand(s.commenceLe)}` : "Date de début inconnue"}
                  {s.onglet && !s.termineLe ? `, en est à l’onglet « ${ONGLETS[s.onglet - 1].titre} »` : ""}.
                  {s.termineLe ? ` Terminée le ${quand(s.termineLe)}.` : s.majLe ? ` Dernière réponse le ${quand(s.majLe)}.` : ""}
                </>}
          </dd></div>
          <div><dt>Robot</dt><dd>
            {s.robot.mode === "local" ? "Robot sur l’ordinateur du magasin" : "Robot de Miya"}{" "}
            <span className={`chip ${s.robot.enLigne ? "succes" : "attention"}`}>{s.robot.enLigne ? "En ligne" : "Pas de signal"}</span>
            <small className="muted">{s.robot.dernierSignal ? `Dernier signal le ${quand(s.robot.dernierSignal)}` : "Jamais vu"}</small>
          </dd></div>
          <div><dt>Accès</dt><dd>
            {s.acces.total ? `${pl(s.acces.total, "accès enregistré", "accès enregistrés")}, dont ${pl(s.acces.comptes, "avec identifiant", "avec identifiant")}` : "Aucun accès enregistré"}
          </dd></div>
          <div><dt>Logiciel</dt><dd>
            {s.logiciel ? <>{s.logiciel.nom} <span className={`chip ${ACCES[s.logiciel.acces].ton}`}>{ACCES[s.logiciel.acces].texte}</span></> : <span className="muted">Pas encore indiqué</span>}
          </dd></div>
          {s.organismes.length > 0 && (
            <div><dt>Organismes</dt><dd>
              <details className="suivi-organismes">
                <summary>{pl(s.organismes.length, "organisme choisi", "organismes choisis")} · {pl(s.organismes.filter((o) => o.acces === "compte").length, "avec accès", "avec accès")}</summary>
                <ul>
                  {s.organismes.map((o) => (
                    <li key={`${o.genre}-${o.nom}`}>
                      <strong>{o.nom}</strong>
                      <span className="suivi-etats">
                        {!o.fiche && <span className="chip attention">Fiche à créer</span>}
                        <span className={`chip ${ACCES[o.acces].ton}`}>{ACCES[o.acces].texte}</span>
                        {o.genre !== "verrier" && <span className={`chip ${METHODE[o.methode].ton}`}>{METHODE[o.methode].texte}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </dd></div>
          )}
        </dl>

        <div className="suivi-a-faire">
          <h3>Rubriques incomplètes</h3>
          {s.etat === "pas_commencee" ? <p className="muted">Toutes : l’inscription n’est pas commencée.</p>
            : parOnglet.length ? (
              <>
                <p className="muted">{pl(s.questionsSansReponse, "question sans réponse", "questions sans réponse")}
                  {s.etat === "ancien" ? " dans le formulaire en trois onglets. Le magasin peut les compléter depuis « Mon magasin », sans rien perdre de ses réglages." : "."}</p>
                <ul className="suivi-rubriques">{parOnglet.map((g) => <li key={g.titre}><strong>{g.titre} :</strong> {g.pages.join(", ")}</li>)}</ul>
              </>
            ) : <p className="muted">Aucune : toutes les questions obligatoires ont une réponse.</p>}

          <h3>Avant le premier lancement</h3>
          {s.etapes.length ? (
            <ul className="suivi-etapes">
              {s.etapes.map((e) => (
                <li key={e.texte}><span className={`chip ${e.qui === "equipe" ? "" : "attention"}`}>{e.qui === "equipe" ? "Équipe Miya" : "Opticien"}</span><span>{e.texte}</span></li>
              ))}
            </ul>
          ) : <p className="muted">Aucune étape manuelle restante.</p>}
        </div>
      </div>
    </section>
  );
}
