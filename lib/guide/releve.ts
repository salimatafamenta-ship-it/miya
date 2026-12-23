/** Relève les champs d'un fichier .tsx : sert au contrôle qui garde le guide complet. */
export function releverChamps(source: string): { noms: string[]; sansNom: number } {
  const noms = new Set<string>();
  let sansNom = 0;
  for (const m of source.matchAll(/<(input|select|textarea)(?=[\s/>])/g)) {
    // La balise s'arrête au premier « > » hors accolades et hors guillemets
    let i = m.index + m[0].length, prof = 0, guillemet = "";
    for (; i < source.length; i++) {
      const c = source[i];
      if (guillemet) { if (c === guillemet) guillemet = ""; continue; }
      if (c === "{") prof++;
      else if (c === "}") prof--;
      else if (prof === 0 && (c === '"' || c === "'")) guillemet = c;
      else if (prof === 0 && c === ">") break;
    }
    const balise = source.slice(m.index, i);
    if (/\stype="hidden"/.test(balise)) continue;
    const nom = balise.match(/\sname="([^"]+)"/)?.[1];
    if (nom) noms.add(nom); else sansNom++;
  }
  return { noms: [...noms].sort(), sansNom };
}

/** Un champ relevé est-il expliqué par cette adresse « nom:… » ? */
export const couvre = (adresse: string, nom: string) =>
  adresse.startsWith("nom:") && (adresse.endsWith("*") ? nom.startsWith(adresse.slice(4, -1)) : adresse.slice(4) === nom);
