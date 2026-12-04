# Inventaire de non-régression

Généré par `node scripts/inventaire.mjs` à partir du code. Chaque page liste ses liens, champs de formulaire,
actions serveur et boutons (composants importés compris). `npm run inventaire:verifier` échoue si l'un d'eux disparaît.

## /bienvenue (page)

- **Boutons** : `Précédent`

## /confidentialite (page)

- **Liens** : `/`, `/#faq`, `/#fonctionnement`, `/#fonctions`, `/#rappel`, `/#tarif`, `/confidentialite`, `/inscription`, `/login`, `/mentions-legales`

## /desinscription (page)

- **Liens** : `/`, `/#faq`, `/#fonctionnement`, `/#fonctions`, `/#rappel`, `/#tarif`, `/confidentialite`, `/inscription`, `/login`, `/mentions-legales`
- **Champs** : `j`
- **Actions serveur** : `seDesinscrire`
- **Boutons** : `Me désinscrire`

## /espace/acces (page)

- **Liens** : `/espace/acces?ajouter=:var#ajouter`, `/espace/acces?vue=:var&affichage=:var`, `:var)}#site-:var`
- **Champs** : `affichage`, `consignes`, `effacer_mdp`, `etat`, `id`, `identifiant`, `ids`, `interface`, `mot_de_passe`, `nom`, `q`, `retour`, `type`, `url`, `vue`
- **Actions serveur** : `ajouterAcces`, `choisirRobot`, `modifierAcces`, `supprimerAcces`, `supprimerAccesCoches`
- **Boutons** : `Afficher`, `Ajouter de nouveaux sites`, `Annuler`, `Compléter les sites déjà enregistrés`, `Dans Chrome, sur le PC du magasin`, `Enregistrer le site`, `Enregistrer les modifications`, `Filtrer`, `Masquer`, `Supprimer`, `Supprimer les sites cochés`, `Sur le serveur`, `… site(s)`}`

## /espace/admin/assistant (page)

- **Liens** : `/espace/admin/assistant`, `/espace/admin/assistant?c=:var`
- **Actions serveur** : `action`, `supprimerConversation`
- **Boutons** : `Annuler`, `■`, `✕`

## /espace/admin/clients/[id] (page)

- **Liens** : `/espace/admin/clients`, `/espace/admin/facturation/:var`
- **Champs** : `essai_fin`, `note_admin`, `prix_mensuel_ht`
- **Actions serveur** : `basculerDemoMagasin`, `changerStatut`, `creerFactureClient`, `majAbonnement`, `prolongerEssai`, `statuerFacture`
- **Boutons** : `+ Facture du mois`, `+… jours`, `Enregistrer`, `Marquer payée`

## /espace/admin/clients (page)

- **Liens** : `/espace/admin/clients/:var`
- **Champs** : `q`

## /espace/admin/facturation/[id] (page)

- **Liens** : `/espace/admin/facturation`, `/espace/admin/parametres`
- **Actions serveur** : `statuerFacture`
- **Boutons** : `Annuler la facture`, `Imprimer / PDF`

## /espace/admin/facturation (page)

- **Liens** : `/espace/admin/clients/:var`, `/espace/admin/facturation`, `/espace/admin/facturation/:var`, `/espace/admin/facturation?statut=:var`
- **Champs** : `moyen`
- **Actions serveur** : `genererFacturesDuMois`, `marquerRetards`, `statuerFacture`
- **Boutons** : `Envoyée`, `Générer les factures de …`, `Payée`, `Repérer les retards`

## /espace/admin (layout)


## /espace/admin/marketing (page)

- **Liens** : `/`, `/api/admin/prospects`
- **Champs** : `email`, `liste`, `magasin`, `nom`, `nom_liste`, `note`, `q`, `source`, `statut`, `telephone`, `ville`
- **Actions serveur** : `ajouterProspect`, `importerListe`, `statuerProspect`
- **Boutons** : `Ajouter`, `Enregistrer`, `Importer`

## /espace/admin (page)

- **Champs** : `agent_id`, `texte`
- **Actions serveur** : `ajouterLeconAdmin`, `statuerLecon`, `statuerSavoirFaire`
- **Boutons** : `Ajouter la règle`, `Rejeter`, `Retirer`, `Valider`, `Valider pour tous`

## /espace/admin/parametres (page)

- **Champs** : `adresse`, `annonce`, `annonce_active`, `duree_essai_jours`, `email`, `iban`, `prix_mensuel_ht`, `raison_sociale`, `siret`, `tva`
- **Actions serveur** : `enregistrerParametres`
- **Boutons** : `Enregistrer les paramètres`

## /espace/admin/pilotage (page)

- **Liens** : `/espace/admin/clients/:var`, `/espace/admin/clients?statut=essai`, `/espace/admin/facturation/:var`, `/espace/admin/parametres`
- **Actions serveur** : `marquerRetards`
- **Boutons** : `Repérer les retards`

## /espace/admin/taches/[id] (page)

- **Liens** : `/espace/admin/taches`, `/espace/missions/:var`
- **Champs** : `frequence`, `heure`, `jour_mois`, `jour_semaine`, `savoir_faire_id`
- **Actions serveur** : `basculerPlanification`, `montrerTacheMiya`, `planifierSavoirFaire`, `publierTacheMiya`, `supprimerPlanification`, `supprimerTacheMiya`, `testerTacheMiya`
- **Boutons** : `Ajouter`, `Je lui montre`, `Supprimer`, `Supprimer cette tâche`, `Tester dans le navigateur`

## /espace/admin/taches (page)

- **Liens** : `/espace/acces`, `/espace/admin/taches/:var`
- **Champs** : `acces_id`, `declencheur`, `titre`
- **Actions serveur** : `creerTacheMiya`
- **Boutons** : `Créer et écrire les étapes`

## /espace/admin/tickets/[id] (page)

- **Liens** : `/espace/admin/clients/:var`, `/espace/admin/tickets`
- **Champs** : `interne`, `pieces`, `statut`, `texte`, `ticket_id`
- **Actions serveur** : `changerStatutTicketAdmin`, `prendreTicket`, `repondreTicketAdmin`
- **Boutons** : `✕`

## /espace/admin/tickets (page)

- **Liens** : `/espace/admin/tickets/:var`
- **Champs** : `categorie`, `magasin`, `statut`, `urgence`
- **Boutons** : `Filtrer`

## /espace/agents/[id] (page)

- **Liens** : `/espace/dossiers/:var`
- **Champs** : `agent_id`, `commentaire`, `correct`, `correction`, `fichier`, `run_id`
- **Actions serveur** : `action`, `donnerRetour`
- **Boutons** : `Copier`, `Correct`, `Corriger`, `Envoyer la correction`

## /espace/apprendre (page)

- **Liens** : `/espace/acces`, `/espace/admin/taches`
- **Champs** : `acces_id`, `frequence`, `heure`, `id`, `jour_mois`, `jour_semaine`, `procedure`, `savoir_faire_id`, `titre`
- **Actions serveur** : `basculerPlanification`, `ecrireSavoirFaire`, `lancerApprentissage`, `lancerSavoirFaire`, `majSavoirFaire`, `mettreAuPropre`, `planifierSavoirFaire`, `supprimerPlanification`, `supprimerSavoirFaire`
- **Boutons** : `Ajouter`, `Commencer la démonstration`, `Enregistrer`, `Enregistrer les modifications`, `Lancer maintenant`, `Mettre au propre avec Miya`, `Supprimer`

## /espace/connaissances (page)

- **Boutons** : `Je ne sais pas`, `Plus tard`, `Précédent`

## /espace/dossiers/[id] (page)

- **Liens** : `/espace/agents/prise_en_charge`, `/espace/dossiers`, `/espace/dossiers/:var`, `/espace/emails`, `/espace/missions/:var`, `/espace/robot`
- **Champs** : `categorie`, `date_validite`, `description`, `dossier_id`, `etape`, `fichier`, `mission_id`, `miya`, `montant_accorde`, `motif`, `numero_pec`, `page`, `parent_id`, `pec_id`, `pieces`, `statut`, `subject`, `tache_id`, `text`, `texte`, `titre`, `to`, `type`, `urgence`
- **Actions serveur** : `action`, `ajouterCommentaire`, `ajouterDocumentsDossier`, `ajouterTacheDossier`, `changerEtape`, `creerSousDossier`, `dupliquerDossier`, `envoyerBrouillon`, `lancerTacheMiya`, `majChamps`, `majPec`
- **Boutons** : `+ Sous-dossier`, `+ Tâche`, `? Aide`, `Ajouter au stock`, `Arrêter`, `Changer d'étape`, `Descendre`, `Enregistrer`, `Envoyer l'email`, `Envoyer à Miya`, `Lancer`, `Mettre à jour`, `Monter`, `Rendre la main à Miya`, `Reprendre la main`, `Signaler un problème`, `Taper`, `✓ Marquer comme fait`, `✕`, `⧉ Dupliquer`

## /espace/dossiers (page)

- **Liens** : `/espace/dossiers/:var`, `/espace/dossiers?vue=:var`, `/espace/vente`
- **Champs** : `clos`, `etape`, `nom`, `q`, `vue`
- **Boutons** : `Appliquer`

## /espace/emails (page)

- **Liens** : `/espace/reglages`, `?vue=:var`
- **Champs** : `email_id`, `subject`, `text`
- **Actions serveur** : `classerEmail`, `releverMaintenant`, `repondreEmail`
- **Boutons** : `Classer sans répondre`, `Envoyer la réponse`, `Relever maintenant`

## /espace/factures (page)

- **Liens** : `/espace/agents/facturation`, `/espace/agents/paiements`, `/espace/agents/relance`
- **Champs** : `facture_id`, `mode`, `montant`, `payeur`
- **Actions serveur** : `ajouterPaiement`
- **Boutons** : `+`

## /espace/historique (page)

- **Liens** : `/espace/dossiers/:var`
- **Actions serveur** : `supprimerHistorique`, `viderHistorique`

## /espace (layout)

- **Liens** : `/espace/acces`, `/espace/admin`, `/espace/admin/assistant`, `/espace/admin/clients`, `/espace/admin/facturation`, `/espace/admin/marketing`, `/espace/admin/parametres`, `/espace/admin/pilotage`, `/espace/admin/taches`, `/espace/admin/tickets`, `/espace/connaissances`, `/espace/dossiers`, `/espace/emails`, `/espace/factures`, `/espace/historique`, `/espace/missions`, `/espace/reglages`, `/espace/robot`, `/espace/stock`, `/espace/support`, `/espace/tableau`, `/espace/vente`
- **Champs** : `categorie`, `description`, `dossier_id`, `mission_id`, `page`, `pieces`, `titre`, `urgence`
- **Actions serveur** : `action`, `seDeconnecter`
- **Boutons** : `? Aide`, `Déconnexion`, `Je ne sais pas`, `Plus tard`, `Précédent`, `Signaler un problème`, `✕`

## /espace/magasin (page)

- **Champs** : `mentions_facture`
- **Actions serveur** : `majMagasin`
- **Boutons** : `Enregistrer`

## /espace/missions/[id] (page)

- **Liens** : `/espace/dossiers/:var`, `/espace/missions/:var`, `/espace/robot`
- **Champs** : `categorie`, `description`, `dossier_id`, `mission_id`, `page`, `pieces`, `titre`, `urgence`
- **Actions serveur** : `action`
- **Boutons** : `? Aide`, `Arrêter`, `Descendre`, `Envoyer à Miya`, `Monter`, `Rendre la main à Miya`, `Reprendre la main`, `Signaler un problème`, `Taper`, `✕`

## /espace/missions (page)

- **Liens** : `/espace/dossiers/:var`, `/espace/missions/:var`
- **Actions serveur** : `annulerMission`, `relancerMission`

## /espace (page)


## /espace/reglages (page)

- **Liens** : `/bienvenue`, `/espace/acces`, `/espace/magasin`
- **Champs** : `email`, `imap_host`, `imap_port`, `mot_de_passe`, `smtp_host`, `smtp_port`
- **Actions serveur** : `action`, `basculerModeDemo`, `basculerPlanif`

## /espace/robot (page)

- **Liens** : `/robot/Installer-Robot-Miya.cmd`
- **Actions serveur** : `action`, `reconnecterGoogle`, `revoquerRobot`
- **Boutons** : `Déconnecter ce PC`, `Reconnecter le compte Google`

## /espace/stock (page)

- **Liens** : `/espace/agents/stock`
- **Champs** : `q`
- **Actions serveur** : `majQuantite`
- **Boutons** : `+`, `Rechercher`, `−`

## /espace/support/[id] (page)

- **Liens** : `/espace/dossiers/:var`, `/espace/missions/:var`, `/espace/support`
- **Champs** : `action`, `pieces`, `texte`, `ticket_id`
- **Actions serveur** : `changerStatutTicketOpticien`, `repondreTicket`
- **Boutons** : `✕`

## /espace/support (page)

- **Liens** : `/espace/support/:var`
- **Champs** : `categorie`, `description`, `dossier_id`, `mission_id`, `page`, `pieces`, `titre`, `urgence`
- **Actions serveur** : `action`
- **Boutons** : `? Aide`, `Signaler un problème`, `✕`

## /espace/tableau (page)

- **Liens** : `/espace/acces`, `/espace/agents/:var`, `/espace/dossiers/:var`, `/espace/emails`, `/espace/factures`, `/espace/missions/:var`, `/espace/reglages`, `/espace/stock`, `/espace/tableau`, `/espace/vente`
- **Champs** : `agent_id`, `commentaire`, `correct`, `correction`, `fichier`, `run_id`, `subject`, `tache_id`, `text`, `texte`, `to`
- **Actions serveur** : `action`, `donnerRetour`, `envoyerBrouillon`, `lancerTacheMiya`, `releverMaintenant`, `supprimerDoublons`
- **Boutons** : `Ajouter au stock`, `Copier`, `Correct`, `Corriger`, `Envoyer l'email`, `Envoyer la correction`, `Lancer`, `Relever les emails`, `Supprimer les doublons`, `✓ Marquer comme fait`

## /espace/vente (page)

- **Liens** : `/espace/dossiers`
- **Champs** : `avec_lentilles`, `couleur`, `depart`, `lancer`, `mutuelle`, `notes`, `od`, `og`, `pieces`, `plateforme`, `telephone`, `titre`, `transition`, `type`
- **Actions serveur** : `action`
- **Boutons** : `✕`

## /inscription (page)

- **Liens** : `/`
- **Champs** : `email`, `password`
- **Actions serveur** : `action`
- **Boutons** : `Mot de passe oublié ?`

## / (layout)

- **Liens** : `/confidentialite`
- **Boutons** : `Accepter`, `Refuser`

## /login (page)

- **Liens** : `/`
- **Champs** : `email`, `password`
- **Actions serveur** : `action`
- **Boutons** : `Mot de passe oublié ?`

## /mentions-legales (page)

- **Liens** : `/`, `/#faq`, `/#fonctionnement`, `/#fonctions`, `/#rappel`, `/#tarif`, `/confidentialite`, `/inscription`, `/login`, `/mentions-legales`

## / (page)

- **Liens** : `#rappel`, `/`, `/#faq`, `/#fonctionnement`, `/#fonctions`, `/#rappel`, `/#tarif`, `/confidentialite`, `/inscription`, `/login`, `/mentions-legales`
- **Champs** : `consentement`, `email`, `logiciel`, `magasin`, `message`, `nom`, `site_web`, `telephone`, `utm`, `ville`
- **Actions serveur** : `action`

## /reinitialiser (page)

- **Champs** : `confirmation`, `password`
- **Actions serveur** : `action`
- **Boutons** : `Enregistrer et me connecter`
