import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { OngletsParametres } from "@/components/OngletsParametres";
import { adminDb } from "@/lib/pilotage";
import { etatVersion, versionAttendue } from "@/lib/robots-version";
import { commitEnLigne, versionMoteurEnLigne } from "@/lib/robots-version-serveur";

const EN_LIGNE_MS = 2 * 60_000;
const quand = (iso: string | null) => iso
  ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(iso)) : "—";
const LIBELLE = { a_jour: "À jour", en_retard: "À mettre à jour", inconnue: "Version inconnue" } as const;
const TON = { a_jour: "succes", en_retard: "attention", inconnue: "attention" } as const;

/** Robots et versions : vérifier à distance que chaque robot (PC des magasins, cloud) tourne sur la dernière version. */
export default async function RobotsVersions() {
  const db = await adminDb();
  const [{ data: actifs, error }, { data: robots }, { data: magasins }] = await Promise.all([
    db.from("robots_actifs").select("*").order("vu_le", { ascending: false }).limit(100),
    db.from("robots_magasin").select("id, nom, revoque_le"),
    db.from("magasins").select("owner_id, nom, robot"),
  ]);
  const nomMagasin = new Map((magasins ?? []).map((m) => [m.owner_id as string, m.nom as string]));
  const robot = new Map((robots ?? []).map((r) => [`robot:${r.id}`, r]));
  // Robot de magasin : comparé au moteur en ligne (empreinte) ; robot cloud et ancien robot local : au commit déployé
  const versionMoteur = versionMoteurEnLigne();
  const commit = commitEnLigne();
  const lignes = (actifs ?? [])
    .filter((a) => !robot.get(a.cle as string)?.revoque_le)
    .map((a) => {
      const r = robot.get(a.cle as string);
      const enLigne = Date.now() - new Date(a.vu_le as string).getTime() < EN_LIGNE_MS;
      const nom = r ? (r.nom as string) || "PC du magasin" : a.cle === "cloud" ? "Robot cloud (Railway)" : "Robot local (ancien mode)";
      const magasin = a.owner_id ? nomMagasin.get(a.owner_id as string) ?? "—"
        : a.cle === "cloud" ? (magasins ?? []).filter((m) => (m.robot ?? "cloud") === "cloud").map((m) => m.nom).join(", ") || "—" : "—";
      return { cle: a.cle as string, nom, magasin, enLigne, vu: a.vu_le as string, version: (a.version as string | null) ?? null,
        demarre: (a.demarre_le as string | null) ?? null, etat: etatVersion((a.version as string | null) ?? null, versionAttendue(a.cle as string, { moteur: versionMoteur, commit })) };
    });
  const aJour = lignes.filter((l) => l.enLigne && l.etat === "a_jour").length;
  const enLigne = lignes.filter((l) => l.enLigne).length;

  return (
    <div className="page">
      <Link href="/espace/robot" className="retour"><ArrowLeft size={18} aria-hidden /> Retour à mes robots</Link>
      <header className="page-tete">
        <div>
          <h1>Versions et santé technique des robots</h1>
          <p className="page-sous">Version de chaque robot : un robot de magasin est comparé au moteur du robot en ligne (il ne change que si le robot change)
            et se met à jour seul entre deux missions (vérification toutes les 10 minutes) ; le robot cloud est comparé au commit déployé et se met à jour
            à chaque déploiement de main sur Railway.</p>
        </div>
      </header>
      <OngletsParametres actif="robots" admin />
      {error && <p className="notice attention" role="status"><span className="notice-texte">Liste des robots illisible.</span></p>}
      <div className="kpis">
        <div className="kpi"><span>Version en ligne</span><strong>{versionMoteur === "inconnue" ? "inconnue" : versionMoteur.slice(0, 7)}</strong><span className="muted">moteur du robot en ligne{commit === "inconnue" ? "" : ` · commit ${commit.slice(0, 7)}`}</span></div>
        <div className="kpi"><span>Robots en ligne</span><strong>{enLigne}</strong><span className="muted">signal depuis moins de 2 minutes</span></div>
        <div className={`kpi${aJour < enLigne ? " alerte" : ""}`}><span>À jour</span><strong>{aJour} / {enLigne}</strong><span className="muted">parmi les robots en ligne</span></div>
      </div>
      {lignes.length ? (
        <div className="cadre-tableau"><table className="cartes-mobile">
          <thead><tr><th>Robot</th><th>Magasin</th><th>État</th><th>Version</th><th>Démarré le</th><th>Dernier signal</th></tr></thead>
          <tbody>{lignes.map((l) => (
            <tr key={l.cle}>
              <td data-label="">{l.nom}</td>
              <td data-label="Magasin">{l.magasin}</td>
              <td data-label="État">
                <span className={`chip ${l.enLigne ? "succes" : ""}`}>{l.enLigne ? "En ligne" : "Hors ligne"}</span>{" "}
                <span className={`chip ${TON[l.etat]}`}>{LIBELLE[l.etat]}</span>
              </td>
              <td data-label="Version">{l.version ? <code>{l.version.slice(0, 7)}</code> : <span className="muted">non transmise (robot d&apos;avant l&apos;indicateur)</span>}</td>
              <td data-label="Démarré le">{quand(l.demarre)}</td>
              <td data-label="Dernier signal">{quand(l.vu)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <p className="muted">Aucun robot ne s&apos;est encore signalé.</p>}
    </div>
  );
}
