# Effet Libre — prototype

Prototype d'un jeu mobile de coup franc : tracez la trajectoire du ballon d'un seul geste,
puis glissez pendant la course pour lui donner un effet.

Jeu original (nom, personnages, niveaux, graphismes et sons synthétisés) inspiré du genre
« tir au doigt » ; aucun élément du jeu existant n'est repris.

## Lancer le prototype

```bash
cd effet-libre
python3 -m http.server 8000 --bind 0.0.0.0
# puis ouvrir http://localhost:8000 (ou depuis un téléphone sur le même réseau)
```

## Règles

- **Tir** : glissez depuis le ballon. Le tracé devient la trajectoire. Un geste rapide = tir puissant.
- **Effet** : pendant la course (1,3 s), glissez à gauche ou à droite pour faire dévier le ballon.
  La traînée devient orange (à droite) ou cyan (à gauche).
- **Niveaux** : 5 coups francs de difficulté croissante (mur, gardien vif, mur mouvant, lucarne).
- **3 tirs par niveau**. Un but valide le niveau.

## Politique publicitaire (décision de conception)

| Situation | Publicité ? |
|---|---|
| Niveau réussi (but) | Non |
| Recommencer le match (même après de nombreux essais) | Non, gratuit |
| Recommencer le niveau pendant le match | Oui : une courte publicité (`Ads.showRewarded()`) |

Le seul point d'entrée publicitaire est `Ads.showRewarded()` dans `game.js`, appelé uniquement
depuis le bouton « Recommencer le niveau ». Actuellement c'est une simulation (compte à rebours de 5 s) :
il faudra la remplacer par un vrai SDK (AdMob, Google Ad Manager, etc.) pour la version publiée.

## Fichiers

- `index.html` : structure et interface (HUD, menus, publicité factice)
- `style.css` : styles
- `game.js` : physique du ballon, gardien, défenseurs, rendu canvas, sons, logique de niveaux
