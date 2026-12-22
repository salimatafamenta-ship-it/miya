-- Retour arrière de 20270118_champs_dossier.sql (rejouable).
-- ATTENTION : efface les réglages des champs de la fiche du dossier (noms, consignes, ordre, champs ajoutés).
-- Les valeurs des dossiers (dossiers.champs) ne sont pas touchées ; Miya revient aux 12 champs d'origine.
drop table if exists public.champs_dossier;
