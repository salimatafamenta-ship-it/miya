import { MESSAGE_SESSION_EXPIREE } from "@/lib/envoi-formulaire";

/**
 * Sous un message d'envoi : quand la connexion à Miya a expiré, le lien pour se reconnecter dans un nouvel onglet
 * (la page en cours garde la saisie). Rien pour les autres messages.
 */
export function LienReconnexion({ texte }: { texte?: string | null }) {
  if (texte !== MESSAGE_SESSION_EXPIREE) return null;
  return <><br /><a className="link" href="/login" target="_blank" rel="noopener">Se reconnecter</a></>;
}
