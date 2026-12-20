// Création du compte Miya : contrôles du formulaire et erreurs de Supabase traduites en français simple.
// Pas d'import serveur : partagé entre la page, son action et les tests.

export const MOT_DE_PASSE_MIN = 8;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type DemandeCreation = { email: string; password: string; confirmation: string; conditions: boolean };

/** Ce qui empêche de créer le compte, en français ; null si tout est bon. */
export function verifierCreation(d: DemandeCreation): string | null {
  if (!EMAIL.test(d.email.trim())) return "Cette adresse e-mail n’est pas valide. Vérifiez-la.";
  if (d.password.length < MOT_DE_PASSE_MIN) return `Le mot de passe doit faire au moins ${MOT_DE_PASSE_MIN} caractères.`;
  if (d.password !== d.confirmation) return "Les deux mots de passe sont différents. Retapez-les.";
  if (!d.conditions) return "Pour créer votre compte, acceptez les conditions d’utilisation.";
  return null;
}

/**
 * Erreur renvoyée par Supabase (code, ou à défaut message en anglais) → phrase en français. Un message inconnu
 * n'est jamais montré tel quel : la phrase générale le remplace.
 */
export function messageErreurAuth(e: { code?: string | null; message?: string | null; status?: number | null } | null | undefined): string {
  const code = (e?.code ?? "").toLowerCase();
  const m = (e?.message ?? "").toLowerCase();
  if (code === "user_already_exists" || code === "email_exists" || /already (been )?registered|already exists/.test(m))
    return "Un compte existe déjà avec cette adresse. Connectez-vous, ou utilisez « Mot de passe oublié ».";
  if (code === "weak_password" || /password.*(weak|at least|should contain|characters)/.test(m))
    return `Ce mot de passe est trop simple. Choisissez-en un d’au moins ${MOT_DE_PASSE_MIN} caractères, difficile à deviner.`;
  if (code === "email_address_invalid" || code === "validation_failed" || /invalid.*email|email.*invalid|unable to validate email/.test(m))
    return "Cette adresse e-mail n’est pas valide. Vérifiez-la.";
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || e?.status === 429 || /rate limit|for security purposes|seconds/.test(m))
    return "Trop de demandes en peu de temps. Patientez une minute puis réessayez.";
  if (code === "signup_disabled" || code === "email_provider_disabled" || /signups? not allowed|disabled/.test(m))
    return "La création de compte est momentanément fermée. Écrivez-nous pour ouvrir votre compte.";
  if (code === "email_not_confirmed" || /not confirmed/.test(m))
    return "Votre adresse n’est pas encore confirmée. Ouvrez le lien reçu par e-mail, ou demandez un nouveau lien.";
  return "La création du compte n’a pas abouti. Réessayez dans un instant.";
}
