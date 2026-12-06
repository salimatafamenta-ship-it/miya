"use client";
import { useState } from "react";

type Mini = { id: string; titre: string; site: string | null };

export function ChoixMiniTaches({ minis }: { minis: Mini[] }) {
  const [filtre, setFiltre] = useState("");
  const [choisies, setChoisies] = useState<string[]>([]);
  const disponibles = minis.filter((m) =>
    [m.titre, m.site].some((v) => v?.toLocaleLowerCase("fr").includes(filtre.trim().toLocaleLowerCase("fr"))));
  return <div className="stack">
    <label>Rechercher une mini-tâche<input type="search" value={filtre} onChange={(e) => setFiltre(e.target.value)} /></label>
    {disponibles.map((m) => <label key={m.id}><input type="checkbox" checked={choisies.includes(m.id)}
      onChange={(e) => setChoisies((prev) => e.target.checked ? [...prev, m.id] : prev.filter((id) => id !== m.id))} />
      {m.titre}{m.site && ` · ${m.site}`}</label>)}
    {choisies.length > 0 && <ol>{choisies.map((id) => <li key={id}>
      <input type="hidden" name="mini" value={id} />{minis.find((m) => m.id === id)?.titre ?? "Mini-tâche indisponible"}
    </li>)}</ol>}
  </div>;
}
