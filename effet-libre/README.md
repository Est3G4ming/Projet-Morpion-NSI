# Effet Libre — prototype 3D

Prototype 3D d'un jeu mobile de coup franc : tracez la trajectoire du ballon d'un seul geste
sur le terrain, glissez pendant la course pour donner un effet, ou activez le **lob** pour passer
au-dessus du mur.

Jeu original : nom, personnages, niveaux, modèles 3D et sons (synthétisés) créés pour ce projet.
Aucun élément d'un jeu existant n'est repris.

Moteur : [Three.js](https://threejs.org) r169, fichier local dans `vendor/` (licence MIT, voir `vendor/THREE-LICENSE.txt`).

## Lancer le prototype

Le jeu utilise des modules ES : il faut un serveur HTTP (l'ouverture directe du fichier ne suffit pas).

```bash
cd effet-libre
python3 -m http.server 8000 --bind 0.0.0.0
# puis ouvrir http://localhost:8000 (ou l'adresse IP de la machine depuis un téléphone)
```

## Règles

- **Tir** : glissez depuis le ballon. Le tracé est projeté sur le terrain et devient la trajectoire.
  Un geste rapide donne un tir plus puissant.
- **Effet** : pendant la course (1,3 s), glissez à gauche ou à droite. La traînée devient orange
  (à droite) ou cyan (à gauche), et le ballon dévie.
- **Lob** : bouton en bas à droite. Le ballon monte très haut : il passe au-dessus du mur,
  mais retombe moins vite et peut être arrêté si le gardien est proche.
- **5 niveaux** : coup franc, mur, gardien vif, mur mouvant, lucarne.
- **3 tirs par niveau**. Un but valide le niveau.

## Politique publicitaire

| Situation | Publicité ? |
|---|---|
| Niveau réussi (but) | Non |
| Recommencer le match (même après de nombreux essais) | Non, gratuit |
| Recommencer le niveau pendant le match | Oui : une courte publicité (`Ads.showRewarded()`) |

`Ads.showRewarded()` (dans `game.js`) est la seule entrée publicitaire. C'est une simulation
(compte à rebours de 5 s) à remplacer par un vrai SDK (AdMob, Google Ad Manager…) pour une version publiée.

## Fichiers

- `index.html` : page, carte d'import Three.js, interface (HUD, menus, publicité factice)
- `style.css` : styles de l'interface
- `game.js` : scène 3D (terrain, buts avec filet, tribunes, projecteurs, joueurs et gardien modélisés),
  physique du ballon (trajectoire, effet, lob), IA du gardien, niveaux, sons
- `vendor/three.module.js` : bibliothèque Three.js

## Limites actuelles

- Modèles de joueurs en primitives (capsules, sphères) : pas encore d'animation de course.
- Physique simplifiée (pas de frottement réaliste du gazon, pas de rebonds complexes sur les poteaux).
- Équilibrage des niveaux à régler par tests sur téléphone.
