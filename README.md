# Auto Email

Une application simple pour envoyer des emails personnalisés en masse via Gmail, en utilisant un fichier CSV et un template.

## Fonctionnalites

- Import CSV avec detection automatique des variables
- Templates avec variables `{{variable}}`
- Apercu HTML (gras, paragraphes)
- Progression en temps reel
- Rapport d'envoi (envoye / echec)
- Brouillon conserve en local (hors mot de passe)

## Installation

```bash
npm install
```

## Lancer en local

```bash
npm run dev
```

Puis ouvrir http://localhost:3000

## Format CSV

Le CSV doit contenir une colonne `email`. Toute autre colonne devient une variable.

Exemple :

```csv
email,name,company
jane@example.com,Jane,Orbit Labs
max@example.com,Max,Bluefield
```

## Template

Utilise `{{variable}}` pour inserer des donnees du CSV.

Exemple :

```
Bonjour {{name}},

Je vous contacte depuis {{company}}.

Cordialement,
Salomon
```

Le HTML est supporte pour le gras :

```
Bonjour <strong>{{name}}</strong>,
```

## Mot de passe Gmail

Utilise un "App Password" Gmail (pas ton mot de passe principal).

- Google Account > Security > App Passwords
- Genere un mot de passe a 16 caracteres
- Colle-le dans l'app

Le mot de passe n'est pas stocke apres rechargement.

## Notes

- Une pause est ajoutee entre les emails pour limiter le throttling Gmail.
- Les donnees ne sont pas stockees sur le serveur.
