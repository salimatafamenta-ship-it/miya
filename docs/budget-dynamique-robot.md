# Réservation dynamique des tours simples

Après un refus de plafond de mission, le robot cloud et le relais calculent la plus grande sortie qui tient dans le solde SQL (plafond, dépense et réservations), en appliquant la marge de la demande refusée. Le minimum de 1 024 tokens limite les réponses trop courtes. Le modèle sélectionné et les paramètres d’entrée sont conservés. Une seconde réservation atomique est obligatoire avant l’appel. Un changement concurrent, un refus global, un budget de réflexion fixe ou une réponse SQL incomplète peut bloquer le tour. Un tour réduit tronqué conserve le comportement de reprise sûre.

Les journaux techniques de Vercel et Railway indiquent, par mission, le motif, le modèle, la sortie, la borne demandée et les montants numériques renvoyés par SQL. « Sortie minimale hors budget » signifie que le minimum ne tient pas dans le solde du constat SQL. « Réservation adaptée » signifie que la seconde réservation a été acceptée. La durée de conservation dépend de l’hébergeur. Aucune migration ni donnée de requête dans ces journaux.

Le robot élague plus tôt les anciennes captures d’une mission simple, garde les trois dernières ainsi que le texte associé, et conserve les seuils habituels pour les autres missions. Une prise en main ne déclenche plus d’escalade par elle-même. Une consigne seule n’est plus envoyée en apprentissage payé. Les démonstrations explicites et l’apprentissage de manipulations réelles restent disponibles.

## Retour arrière

Sur une branche de recette, annuler le commit « Distinguer le budget insuffisant dans la reprise du robot », puis le commit « Ajuster les réservations au solde et limiter les dépenses annexes » avec `git revert`, puis exécuter les tests et la compilation. Le retour rétablit les deux limites précédentes. Après validation séparée, publier ensemble le relais et le bundle Windows, et aligner le robot cloud. Conserver les missions, l’historique, les plafonds et les paramètres du magasin.
