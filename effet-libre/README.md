# Effet Libre — prototype 3D

Prototype de jeu mobile de coup franc, en 3D (Three.js), vue à la troisième personne
sur le joueur qu'on contrôle.

Jeu original : personnages, ballon, terrain, niveaux et sons créés pour ce projet.

Moteur : [Three.js](https://threejs.org) r169, fichier local dans `vendor/` (licence MIT).

## Lancer le prototype

Le jeu utilise des modules ES : il faut un serveur HTTP.

```bash
cd effet-libre
python3 -m http.server 8000 --bind 0.0.0.0
# puis ouvrir http://localhost:8000
```

## Règles de tir

- **Trajectoire** : glissez depuis le ballon. Le tracé est projeté sur le terrain.
- **Vitesse** : le ballon part à la vitesse réelle de votre doigt sur le terrain
  (constante `SPEED_FACTOR`, réglable). Un geste rapide envoie le ballon très vite.
- **Effet** : la courbe du tracé donne l'effet. Le ballon peut partir à droite puis revenir à gauche.
- **Tir en l'air** : terminez le geste par un coup de poignet vers le haut de l'écran.
  Le ballon monte et peut passer au-dessus du mur (la hauteur dépend de la force du coup de poignet).
- **Gardien** : il anticipe le point de passage prévu sur la ligne, avec un temps de réaction
  et une marge d'erreur. Il peut plonger ou sauter pour un tir en l'air.
- **Mur** : les défenseurs bloquent les tirs bas. Un tir en l'air passe au-dessus.
- **3 tirs par niveau**. Un but valide le niveau. 5 niveaux.

## Politique publicitaire

| Situation | Publicité ? |
|---|---|
| Niveau réussi (but) | Non |
| Recommencer le match (même après de nombreux essais) | Non, gratuit |
| Recommencer le niveau pendant le match | Oui : une courte publicité (`Ads.showRewarded()`) |

Simulation à remplacer par un vrai SDK publicitaire pour une version publiée.

## Réalisme (état actuel)

- Terrain aux dimensions réglementaires (105 x 68 m), surfaces, petite surface, rond central, corners.
- Ballon à pentagones noirs (géométrie sphérique, pas une image plaquée).
- Buts de 7,32 x 2,44 m, poteaux de 12 cm, filet à mailles de 15 cm.
- Stade fermé : gradins en anneaux pleins, mur extérieur et toit, sans trou sur le ciel.
- Joueurs articulés (bassin, genoux, coudes) avec poses : attente, frappe, saut, plongeon.
- Vue à la troisième personne derrière le tireur.

Limites connues : les visages et les maillots sont simples, il n'y a pas encore de course animée
des joueurs d'ambiance, et les réglages (vitesse, réaction du gardien, hauteur du lob)
sont à valider sur téléphone.

## Fichiers

- `index.html` : page, carte d'import Three.js, interface
- `style.css` : styles
- `game.js` : terrain, stade, joueurs articulés, physique du tir, gardien, mur, caméra, sons
- `vendor/three.module.js` : bibliothèque Three.js
