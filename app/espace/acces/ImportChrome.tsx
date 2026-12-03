"use client";

import { useState, useTransition } from "react";
import { importerAccesChrome, type LigneImport } from "../actions";

type Ligne = LigneImport & { cle: string; coche: boolean; aMotDePasse: boolean };
const hoteDe = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

const TYPES: Record<string, string> = {
  logiciel: "💻 Logiciel du magasin", portail_mutuelle: "🏥 Tiers payant / mutuelle", verrier: "🔬 Verrier", autre: "🔗 Autre",
};

// Sites professionnels reconnus : cochés d'office, avec leur type
const PROS: [RegExp, LigneImport["type"]][] = [
  [/myeasyoptic|optimum|ivoir|winoptic|osiris|opti-?soft|cosium|ebp/i, "logiciel"],
  [/almerys|viamedis|korelio|santeclair|kalixia|itelis|isante|sp-?sante|spsante|actil|carte-?blanche|seveane|harmonie|mgen|malakoff|ag2r|axa|swisslife|allianz|generali|ameli|tiers-?payant|ocam|area/i, "portail_mutuelle"],
  [/essilor|zeiss|hoya|bbgr|nikon|novacel|shamir|megaoptic|mega-optic|hephilens|rodenstock|ophtalmic|optic-?2000-?pro/i, "verrier"],
];
const typeDe = (url: string): { type: LigneImport["type"]; pro: boolean } => {
  for (const [re, type] of PROS) if (re.test(url)) return { type, pro: true };
  return { type: "autre", pro: false };
};
const nomDe = (titre: string, url: string) => {
  try { return titre.trim() || new URL(url).hostname.replace(/^www\./, ""); } catch { return titre || url; }
};

/** Découpe un CSV (champs entre guillemets possibles, virgules et retours à la ligne dedans). */
function lireCsv(texte: string): string[][] {
  const lignes: string[][] = [];
  let champ = "", ligne: string[] = [], guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c === '"' && texte[i + 1] === '"') { champ += '"'; i++; }
      else if (c === '"') guillemets = false;
      else champ += c;
    } else if (c === '"') guillemets = true;
    else if (c === ",") { ligne.push(champ); champ = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texte[i + 1] === "\n") i++;
      ligne.push(champ); champ = "";
      if (ligne.some((x) => x !== "")) lignes.push(ligne);
      ligne = [];
    } else champ += c;
  }
  ligne.push(champ);
  if (ligne.some((x) => x !== "")) lignes.push(ligne);
  return lignes;
}

/**
 * Import depuis Chrome : fichier des mots de passe (CSV) et/ou des favoris (HTML). Tout est lu ici,
 * dans le navigateur ; seules les lignes cochées partent au serveur, qui chiffre aussitôt les mots de passe.
 */
export function ImportChrome() {
  const [lignes, setLignes] = useState<Ligne[]>([]);
  const [message, setMessage] = useState("");
  const [enCours, demarrer] = useTransition();

  const ajouter = (nouvelles: Ligne[]) => setLignes((l) => {
    const vues = new Set(l.map((x) => x.cle));
    return [...l, ...nouvelles.filter((x) => !vues.has(x.cle))];
  });

  const lireMotsDePasse = async (f: File) => {
    const [entete, ...rows] = lireCsv(await f.text());
    const col = (n: string) => entete.findIndex((h) => h.trim().toLowerCase() === n);
    const [iNom, iUrl, iId, iMdp] = [col("name"), col("url"), col("username"), col("password")];
    if (iUrl < 0 || iMdp < 0) { setMessage("Ce fichier n'est pas un export des mots de passe de Chrome."); return; }
    ajouter(rows.filter((r) => /^https?:\/\//.test(r[iUrl] ?? "")).map((r) => {
      const url = r[iUrl]; const t = typeDe(url);
      return { cle: `${url}|${r[iId] ?? ""}`, nom: nomDe(r[iNom] ?? "", url), url, identifiant: r[iId] ?? "",
        mot_de_passe: r[iMdp] ?? "", type: t.type, coche: t.pro, aMotDePasse: !!r[iMdp], source: "mdp" as const };
    }));
    setMessage("");
  };

  const lireFavoris = async (f: File) => {
    const doc = new DOMParser().parseFromString(await f.text(), "text/html");
    const liens = [...doc.querySelectorAll("a[href]")].map((a) => ({ titre: a.textContent ?? "", url: a.getAttribute("href") ?? "" }))
      .filter((a) => /^https?:\/\//.test(a.url));
    if (!liens.length) { setMessage("Aucun favori trouvé dans ce fichier."); return; }
    ajouter(liens.map((a) => {
      const t = typeDe(a.url);
      return { cle: `${a.url}|`, nom: nomDe(a.titre, a.url), url: a.url, identifiant: "", mot_de_passe: "", type: t.type, coche: t.pro, aMotDePasse: false, source: "favori" as const };
    }));
    setMessage("");
  };

  const maj = (cle: string, p: Partial<Ligne>) => setLignes((l) => l.map((x) => (x.cle === cle ? { ...x, ...p } : x)));
  // Un favori dont le site a déjà un compte (mot de passe) n'apporte rien : décoché, signalé
  const sitesAvecCompte = new Set(lignes.filter((l) => l.source === "mdp").map((l) => hoteDe(l.url)));
  const couvert = (l: Ligne) => l.source === "favori" && sitesAvecCompte.has(hoteDe(l.url));
  const cochees = lignes.filter((l) => l.coche && !couvert(l));

  const importer = () => demarrer(async () => {
    const r = await importerAccesChrome(cochees.map(({ nom, url, identifiant, mot_de_passe, type, source, interface: i }) => ({ nom, url, identifiant, mot_de_passe, type, source, interface: i })));
    setMessage(r.message);
    if (r.ok) setLignes([]); // les mots de passe ne restent pas affichables dans la page
  });

  return (
    <section className="card stack">
      <h2>Importer depuis Google Chrome</h2>
      <p className="muted">
        Dans Chrome : <strong>Gestionnaire de mots de passe › Paramètres › Exporter</strong> (fichier CSV) et/ou
        <strong> Favoris › Gestionnaire de favoris › ⋮ › Exporter</strong> (fichier HTML). Les fichiers sont lus ici, dans votre
        navigateur : seuls les sites que vous cochez sont envoyés, et les mots de passe sont chiffrés aussitôt.
      </p>
      <div className="row">
        <label className="secondary btn">🔑 Fichier des mots de passe (CSV)
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && lireMotsDePasse(e.target.files[0])} />
        </label>
        <label className="secondary btn">⭐ Fichier des favoris (HTML)
          <input type="file" accept=".html,.htm,text/html" hidden onChange={(e) => e.target.files?.[0] && lireFavoris(e.target.files[0])} />
        </label>
      </div>

      {!!lignes.length && (
        <>
          <p className="muted">Cochez uniquement les sites professionnels ({cochees.length} cochés sur {lignes.length}). Les sites reconnus sont déjà cochés.</p>
          {(["mdp", "favori"] as const).map((src) => {
            const groupe = lignes.filter((l) => l.source === src);
            if (!groupe.length) return null;
            return (
              <div key={src} className="stack">
                <h3>{src === "mdp" ? "🔑 Comptes (identifiant + mot de passe)" : "⭐ Favoris (adresses seules, sans mot de passe)"} — {groupe.length}</h3>
                <div className="import-chrome">
                  {groupe.map((l) => (
                    <label key={l.cle} className={`row ligne-import${l.coche && !couvert(l) ? " cochee" : ""}`}>
                      <input type="checkbox" checked={l.coche && !couvert(l)} disabled={couvert(l)} onChange={(e) => maj(l.cle, { coche: e.target.checked })} />
                      <input value={l.nom} onChange={(e) => maj(l.cle, { nom: e.target.value })} aria-label="Nom du site" />
                      <select value={l.type} onChange={(e) => maj(l.cle, { type: e.target.value as LigneImport["type"] })} aria-label="Type">
                        {Object.entries(TYPES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                      </select>
                      {src === "mdp" && l.type === "logiciel" && (
                        <select value={l.interface ?? ""} aria-label="Catégorie de mot de passe"
                          onChange={(e) => maj(l.cle, { interface: e.target.value ? (Number(e.target.value) as 1 | 2) : null })}>
                          <option value="">Catégorie…</option>
                          <option value="1">Interface 1 · magasin</option>
                          <option value="2">Interface 2 · utilisateur</option>
                        </select>
                      )}
                      <span className="muted">
                        {src === "mdp" ? `${l.identifiant || "—"} · ${l.aMotDePasse ? "🔒 mot de passe" : "pas de mot de passe"} · ` : ""}
                        {hoteDe(l.url)}{couvert(l) ? " · déjà couvert par un compte" : ""}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
          <div className="row">
            <button type="button" onClick={importer} disabled={enCours || !cochees.length}>
              {enCours ? "Import…" : `Importer ${cochees.length} site(s)`}
            </button>
            <button type="button" className="secondary" onClick={() => setLignes([])}>Annuler</button>
          </div>
        </>
      )}
      {message && <p className="info" role="status">{message}</p>}
      <p className="warn">Après l'import, supprimez le fichier CSV de l'ordinateur (et videz la corbeille) : il contient tous les mots de passe en clair.</p>
    </section>
  );
}
