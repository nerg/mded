# mded

Éditeur de notes markdown chiffrées, façon Typora/Obsidian mais minimaliste,
avec stockage MariaDB.

## Architecture de sécurité (zero-knowledge)

Le serveur ne stocke **jamais** vos notes en clair.

- Le mot de passe sert à deux choses indépendantes :
  1. Il est vérifié côté serveur via un hash **Argon2id** (authentification classique).
  2. Il permet de dériver localement, dans le navigateur, une **clé maîtresse**
     (PBKDF2-SHA256, 600 000 itérations) qui ne quitte **jamais** l'appareil.
- À l'inscription, le navigateur génère une **clé de chiffrement des données**
  (DEK, AES-256-GCM) aléatoire, qui chiffre réellement vos notes. Cette DEK est
  elle-même chiffrée ("wrappée") par la clé maîtresse avant d'être envoyée au
  serveur — le serveur ne voit donc qu'un blob inutilisable sans le mot de passe.
- Chaque note est chiffrée côté client (AES-GCM, IV unique) avant l'envoi ;
  son titre et sa catégorie (Privé ou Travail) sont chiffrés avec le texte.
  Le serveur ne stocke que du ciphertext.
- La recherche se fait entièrement côté client, sur les notes déjà déchiffrées
  en mémoire.
- Session : cookies `httpOnly`, `Secure` (en prod), `SameSite=strict`, courte
  durée de vie (15 min) + refresh token rotatif stocké hashé en base.
- Protection CSRF par double-submit cookie, limitation de débit sur les routes
  sensibles (`/auth/*`), verrouillage de compte après 8 échecs de connexion,
  en-têtes de sécurité (Helmet/CSP), validation stricte des entrées (zod).
- **Important** : il n'existe pas de recouvrement de mot de passe oublié — ce
  serait incompatible avec une architecture zero-knowledge. En perdant son mot
  de passe, l'utilisateur perd l'accès à ses notes.

## Structure du projet

```
client/   application React + TypeScript (Vite)
server/   API Node.js + Express + TypeScript
docker-compose.yml   MariaDB pour le développement
```

## Démarrage

### 1. Base de données

```bash
docker compose up -d
```

(Le port hôte par défaut est `3307` pour éviter un conflit avec une instance
MariaDB locale ; adaptez `docker-compose.yml` et `server/.env` si besoin.)

### 2. Backend

```bash
cd server
cp .env.example .env     # puis générez des secrets : openssl rand -hex 64
npm install
npm run migrate          # crée les tables
npm run dev               # http://localhost:4000
```

### 3. Frontend

```bash
cd client
npm install
npm run dev               # http://localhost:5173
```

Ouvrez http://localhost:5173, créez un compte (mot de passe ≥ 12 caractères),
et commencez à écrire.

## Fonctionnalités

- Édition markdown (CodeMirror 6) avec coloration syntaxique des blocs de code,
  vue "Édition / Partagé / Aperçu".
- **Ctrl+Maj+D** insère la date locale en gras (`**jj.mm.aaaa**`) dans l'éditeur.
  Les titres, le gras et l'italique reprennent les couleurs du thème en édition
  et en aperçu.
- En mode Direct, les titres sont plus espacés et les deux premiers niveaux
  de retrait des listes se distinguent par la forme et la couleur des puces.
- Juste sous un paragraphe, commencez une liste avec `- ` puis du texte :
  le premier élément se décale automatiquement de trois espaces. **Entrée**
  ajoute l'élément suivant au même niveau. Vous pouvez aussi utiliser **Tab**
  pour créer le retrait avant de saisir la puce.
- Dans la barre latérale, cliquez sur la punaise à droite du titre, au bord du panneau, pour épingler
  ou désépingler une note. Elle n'apparaît, discrète, qu'au survol de la note
  et reste visible (en couleur) pour les notes épinglées. L'épinglage garde la note en tête sans modifier sa
  date de mise à jour et reste chiffré avec la note.
- L'application rouvre l'onglet et la note ouverts lors de la dernière visite
  (mémorisés dans le navigateur).
- À l'ouverture d'une note, le curseur se place sur la ligne qui suit le titre,
  ou à la fin du titre si la note se termine là.
- Les modes Direct et Source utilisent la correction orthographique native du
  navigateur (`spellcheck`) ; sur smartphone, ils demandent aussi au clavier
  l'autocorrection et la majuscule automatique en début de phrase. mded n'ajoute
  aucun service de correction propre ; le comportement dépend du navigateur
  et des réglages du clavier.
- Rendu markdown standard + GFM (tableaux, listes de tâches, barré) via
  `remark`/`rehype`, sanitization stricte du HTML généré (anti-XSS).
- 5 thèmes : Clair, Sombre, Dracula, Nord, Solarized — changement à chaud,
  mémorisé localement.
- Liste des notes dans la colonne de gauche, titre auto-déduit du premier
  titre `# ...` du document, recherche plein texte côté client.
  Le terme recherché est surligné dans la note ouverte, en mode Direct,
  Source ou Aperçu.
- Onglets Privé et Travail : les notes existantes non classées apparaissent
  dans Privé. La création, l'import et la recherche s'appliquent à l'onglet
  actif. Le bouton « Vers Travail » ou « Vers Privé » déplace la note ouverte.
- Import de fichiers `.md`/`.markdown` (plusieurs à la fois) et export de la
  note courante en `.md`.
- Auto-sauvegarde (debounce 700 ms) avec indicateur d'état.
- Synchronisation à l'ouverture d'une note, au retour dans l'application
  et toutes les 30 secondes tant qu'elle est visible. Un brouillon en cours
  n'est pas remplacé par une mise à jour distante.

## Limitations connues / pistes d'amélioration

- Pas de changement de mot de passe (nécessiterait de re-wrapper la DEK).
- Pas de 2FA (TOTP) — le schéma de base de données prévoit déjà les colonnes
  nécessaires pour l'ajouter.
- Pas de partage de notes entre utilisateurs ni de versionning/historique.
- Le mode "édition" n'est pas un WYSIWYG inline comme Typora (texte source +
  aperçu synchronisé), ce qui est plus simple à auditer côté sécurité et à
  maintenir que le rendu "live" dans la zone d'édition.
