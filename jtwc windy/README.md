# Cyclones JTWC sur Windy

Plugin privé. GitHub lit le JTWC toutes les 30 minutes environ (branche `data`).

1. Créer un dépôt **public** sur GitHub et y envoyer tout le contenu de ce dossier, `.github` compris.
2. Actions > donnees-jtwc > Run workflow. Attendre la coche verte.
3. Créer une clé "Windy Plugins API" sur https://api.windy.com/keys
4. Settings > Secrets and variables > Actions > New repository secret : `WINDY_API_KEY`.
5. Actions > publish-plugin > Run workflow. Copier l'adresse en `plugin.min.js` dans le journal.
6. https://www.windy.com/plugins > "Load plugin directly from URL".

Si les données ne bougent plus : GitHub désactive les tâches programmées après 60 jours
sans activité. Actions > donnees-jtwc > Enable workflow.
