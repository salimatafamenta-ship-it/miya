// Les textes système déjà enregistrés (journal du robot, anciennes tâches) peuvent commencer par un emoji :
// on les affiche sans, sans jamais modifier la donnée (design system §3). Les textes saisis par
// l'utilisateur ne passent pas ici.
const EMOJI = /^(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B55}\u{23E9}-\u{23FA}\u{25B6}\u{2B06}\u{2B07}\u{21A9}\u{21BB}]\u{FE0F}?\u{200D}?)+\s*/u;
export const sansEmoji = (t: string | null | undefined) => (t ?? "").replace(EMOJI, "");
