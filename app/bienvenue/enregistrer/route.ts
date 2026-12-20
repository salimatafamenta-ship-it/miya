import { enregistrerInscription } from "../actions";

/**
 * Enregistrement de secours : quand l'opticien ferme l'onglet ou quitte la page en cours de saisie, le navigateur
 * envoie ici les réponses déjà touchées. Même enregistrement que « Suivant » : le compte connecté, son seul
 * magasin, rien d'autre de remplacé. Aucune proposition n'est validée par ce chemin.
 */
export async function POST(request: Request) {
  // Seulement depuis le formulaire de Miya lui-même
  const origine = request.headers.get("origin");
  const hote = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  let memeSite = false;
  try { memeSite = !!origine && !!hote && new URL(origine).host === hote; } catch { /* origine illisible */ }
  if (!memeSite) return Response.json({ ok: false }, { status: 403 });
  const corps = await request.text();
  if (corps.length > 400_000) return Response.json({ ok: false }, { status: 413 });
  let envoi: Record<string, unknown>;
  try { envoi = JSON.parse(corps) as Record<string, unknown>; } catch { return Response.json({ ok: false }, { status: 400 }); }
  // Ce chemin ne termine jamais l'inscription et ne classe aucune page « pour plus tard »
  const r = await enregistrerInscription(JSON.stringify({ reponses: envoi?.reponses ?? {}, position: envoi?.position ?? "", sortie: null }));
  return Response.json({ ok: r.ok }, { status: r.ok ? 200 : 400 });
}
