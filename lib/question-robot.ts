/** Dernière question posée par le robot dans le journal d'une mission (null s'il n'en a pas posé). */
export const questionDuRobot = (journal: unknown) =>
  [...((journal ?? []) as { texte?: string }[])].reverse().find((e) => e.texte?.startsWith("🙋"))
    ?.texte?.replace(/^🙋 (Claude|Miya) vous passe la main : /, "") ?? null;
