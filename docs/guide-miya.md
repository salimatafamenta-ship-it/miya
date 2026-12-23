# Le guide de Miya : le tenir à jour

Le guide vit dans `lib/guide/ecrans/`. Il alimente la page **Guide**, le bouton **Guide** de chaque écran et le **mode guidé**,
qui passe d'un réglage à l'autre sur le vrai écran, à la création comme à la modification.

**Règle : toute nouvelle fonctionnalité arrive avec sa partie du guide, dans le même envoi.**
`npm test` échoue (`tests/guide.test.ts`) quand un écran ou un champ n'est pas expliqué.

1. Relever les champs : `npx tsx scripts/guide-releve.ts app/espace/…/page.tsx`
2. Ajouter ou corriger la partie dans `lib/guide/ecrans/` (format : `lib/guide/types.ts`).
3. Un champ sans `name` fixe s'explique aussi : le retrouver par `libelle:`, `bouton:` ou `css:`, puis mettre à jour `sansNom`.
4. Captures : `guide-captures/`, en WebP, avec des données inventées. Jamais de vrai client, d'identifiant ni de mot de passe.
   Le dossier n'est pas public : les captures passent par une adresse qui vérifie le compte.
5. Ne pas décrire ce qui n'est pas encore en ligne.

Un fichier laissé hors du guide se déclare dans `lib/guide/hors-guide.ts`, avec la raison.

Écriture : français simple, phrases courtes, « vous » pour la personne et « elle » pour Miya, noms des boutons au mot près.
Dire la portée exacte de chaque bouton : tout de suite ou non, pour un magasin ou pour tous.
