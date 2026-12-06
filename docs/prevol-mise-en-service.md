# Prévol de mise en service Miya

Le relevé Supabase en lecture seule du 6 décembre 2026 a donné 31 procédures, 21 associations vers des accès et 62 versions. Look Optique a un compte créateur et fonctionne en mode robot local. La version observée dans les signaux de vie était 396cf7a.

## Base et fenêtre de bascule

Le journal de production utilise des identifiants de migration différents des préfixes locaux. Éviter un déploiement global de l’historique. Après autorisation, appliquer seulement les six fichiers revus, dans cet ordre, et consigner la correspondance avec le journal Supabase.

1. 20261220_points_depart.sql
2. 20261221_robots_postes.sql
3. 20261224_catalogue_miya.sql
4. 20261225_desktop_jumelage.sql
5. 20261226_points_entree.sql
6. 20261227_vente_protections.sql

Tester sur une copie de recette, vérifier une sauvegarde, puis comparer les valeurs avant et après. Ces empreintes incluent les associations et écartent la nouvelle colonne de classement et les champs d’alerte budgétaire qui évoluent en fonctionnement.

```sql
select
  (select count(*) from public.savoir_faire) as procedures,
  (select count(*) from public.savoir_faire where acces_id is not null) as acces_lies,
  (select count(*) from public.savoir_faire_versions) as versions,
  (select sha256(convert_to(coalesce(jsonb_agg(to_jsonb(s) - 'famille_metier' order by id)::text, ''), 'UTF8'))
    from public.savoir_faire s) as empreinte_procedures,
  (select sha256(convert_to(coalesce(jsonb_agg(to_jsonb(v) order by id)::text, ''), 'UTF8'))
    from public.savoir_faire_versions v) as empreinte_versions,
  (select sha256(convert_to((to_jsonb(c) - 'updated_at' - 'alertes_envoyees')::text, 'UTF8'))
    from public.ia_config c where id) as empreinte_budget,
  (select count(*) from public.missions
    where statut in ('en_attente', 'en_cours', 'prise_en_main')) as missions_avant_bascule;
```

1. Relever les versions de GitHub, Vercel, Railway et des postes. Attendre la fin des missions et empêcher de nouvelles prises pendant la fenêtre en coordonnant les postes et les départs. La pause par poste et la récupération par bail concernent les nouveaux robots. Un robot ancien peut encore prendre une mission non assignée pendant la transition.
2. Appliquer le schéma Supabase et vérifier les empreintes et les fonctions exposées. Intégrer ensuite la révision GitHub approuvée. Garder la file au repos jusqu’à disponibilité du relais Vercel et jusqu’au signal de vie du robot Railway à la révision attendue.
3. Mettre à jour un seul poste de recette Windows après vérification du relais. Fermer l’ancien processus avant de lancer Desktop. Vérifier la version, le jumelage, la prise concurrente et la récupération sur données fictives avant d’ouvrir les autres postes.
4. Activer uniquement Look Optique via MIYA_MAGASIN_ENTRAINEMENT côté serveur et dans l’environnement du processus robot pilote. Suivre [le parcours MyEasy](entrainement-look-optique.md) depuis le profil Chrome du magasin sur deux références fictives et sans pièce. Vérifier compte, proposition privée, publication, rejeu, reprise manuelle et absence de consommation par mission. Si l’écran ne correspond pas au parcours GET pris en charge, garder la main et consigner l’écart.

## Catalogue documentaire et installateur

Dans Sites et accès, utiliser la fiche de la plateforme pour ajouter une référence officielle HTTPS avec son titre, sa source, son édition et sa date de vérification. Vérifier le rejet du doublon et l’absence de visibilité depuis un autre magasin. Une référence documentaire ne modifie pas une procédure existante. Faire la première saisie avec un lien fictif dans la base de recette.

L’[automatisation Windows](../.github/workflows/recette-desktop.yml) construit l’installateur x64 et son SHA-256 pour la recette. L’installateur de recette n’est pas signé. Vérifier sur un poste isolé l’installation, le lancement, le jumelage, le signal de vie, la conservation du profil au remplacement puis la désinstallation. Qualifier la signature avant une diffusion en magasin.

## Retour arrière

Si une empreinte diverge, si un robot reste bloqué ou si le relais et le bundle sont incompatibles, arrêter les nouvelles prises et traiter les missions au résultat incertain. Revenir aux révisions coordonnées du serveur et des robots comme décrit dans la [procédure consolidée](recette-miya-consolidee.md). Conserver le schéma additif et l’historique. Retirer les affectations explicites avant de rétablir les robots historiques. Libérer un bail seulement après vérification de l’arrêt de son processus.
