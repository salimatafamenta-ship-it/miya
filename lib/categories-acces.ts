// Catégories des sites du magasin (cartes de la page « Sites et accès »), partagées par l'import,
// les formulaires et l'affichage. L'ordre est celui des cartes.

export const CATEGORIES = [
  { id: "logiciel", titre: "Logiciel magasin", icone: "Monitor", aide: "MyEasy, Optimum, Winoptic…" },
  { id: "verrier", titre: "Fournisseurs verres", icone: "Microscope", aide: "Essilor, Zeiss, Hoya, BBGR, Mega Optic…" },
  { id: "monture", titre: "Fournisseurs montures", icone: "Glasses", aide: "Marques et grossistes de montures" },
  { id: "portail_mutuelle", titre: "Mutuelles et tiers payant", icone: "ShieldPlus", aide: "Almerys, Viamedis, Korelio, Santéclair…" },
  { id: "administratif", titre: "Démarches administratives", icone: "Landmark", aide: "Ameli pro, URSSAF, impôts, banque…" },
  { id: "email", titre: "Gmail et messagerie", icone: "Mail", aide: "Boîte mail du magasin" },
  { id: "autre", titre: "Autres", icone: "Link", aide: "Tout le reste" },
] as const;

export type TypeAcces = (typeof CATEGORIES)[number]["id"];
export const TYPES_ACCES = CATEGORIES.map((c) => c.id) as TypeAcces[];
export const LIBELLE_TYPE: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.titre]));
export const estTypeAcces = (t: string): t is TypeAcces => (TYPES_ACCES as string[]).includes(t);

// Reconnaissance automatique d'après l'adresse (import Chrome) : null = pas un site pro connu
const RECONNUS: [RegExp, TypeAcces][] = [
  [/myeasyoptic|optimum|ivoir|winoptic|osiris|opti-?soft|cosium|ebp/i, "logiciel"],
  [/essilor|zeiss|hoya|bbgr|nikon|novacel|shamir|megaoptic|mega-optic|hephilens|rodenstock|ophtalmic|optiswiss|indo/i, "verrier"],
  [/safilo|luxottica|marcolin|kering|etnia|lafont|lunor|silhouette|morel|lindberg|ray-?ban|oakley|monture|eyewear|frames?/i, "monture"],
  [/almerys|viamedis|korelio|santeclair|kalixia|itelis|isante|sp-?sante|spsante|actil|carte-?blanche|seveane|harmonie|mgen|malakoff|ag2r|axa|swisslife|allianz|generali|tiers-?payant|ocam|areasante|area-?sante/i, "portail_mutuelle"],
  [/ameli|urssaf|impots|net-?entreprises|infogreffe|service-?public|cnil|ants|banque|credit|bnp|societegenerale|lcl|qonto|shine|caisse-?epargne/i, "administratif"],
  [/gmail|mail\.google|outlook|hotmail|live\.com|orange\.fr\/.*mail|webmail|yahoo|proton/i, "email"],
];
export function typeDepuisAdresse(url: string): { type: TypeAcces; pro: boolean } {
  for (const [re, type] of RECONNUS) if (re.test(url)) return { type, pro: type !== "email" || /gmail/i.test(url) };
  return { type: "autre", pro: false };
}
