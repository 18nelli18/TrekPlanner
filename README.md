# TrekPlanner

Planificateur de randonnées de plusieurs jours, sur fond de carte IGN.

## Lancer

Il faut Node.js 22.12 ou plus récent.

    npm install
    npm start

L'application s'ouvre sur http://localhost:4173. Pour modifier le code avec rechargement automatique : `npm run dev`, puis http://localhost:5173.

Les randos sont enregistrées dans le navigateur, pour cette adresse. Pour garder une rando ailleurs ou la donner, voir « Partager ».

## Première visite

L'application s'ouvre sur « Mes randos ». À la première venue, une fenêtre propose la visite guidée : elle fait tracer une petite rando d'essai, qui n'est jamais enregistrée. Elle ne revient pas ensuite ; « Visite guidée », dans le menu de l'engrenage en haut de « Mes randos », la relance. Ce menu mène aussi au code source, au contact et aux sources des horaires. Les étapes sont dans `src/ui/Tour.tsx`.

## Publier

Chaque envoi sur la branche `main` lance les tests, construit l'application et la met en ligne sur https://18nelli18.github.io/TrekPlanner/ (`.github/workflows/pages.yml`). Dans les réglages du dépôt, Pages doit avoir « GitHub Actions » comme source.

## Partager

L'icône de partage, en haut de la feuille de route, propose deux fichiers :

- « Partager la fiche » crée un fichier `.trek` : toute la rando, avec son tracé calculé, ses nuits, ses repas, ses notes et son allure. Il se rouvre dans « Mes randos », avec l'icône de dossier, ou en le déposant sur la fenêtre. Une copie s'ajoute à la liste, rien n'est remplacé.
- « Exporter en GPX » donne le tracé seul, pour une montre, un GPS ou une autre application.

Les trajets aller et retour ne partent pas dans la fiche, sauf si l'on coche la case : ils contiennent souvent une adresse personnelle. Les notes des nuits, elles, partent toujours. Un `.trek` est un fichier JSON ; à l'ouverture, seuls les champs connus sont gardés et vérifiés (`src/lib/trek.ts`).

## Sans réseau

Dans « Mes randos », la flèche à côté d'une rando la garde dans le navigateur : son tracé, les refuges de la zone et le Plan IGN autour (900 m de chaque côté au plus près, plus large en dézoomant). Compter une trentaine de Mo pour trois jours. Elle devient une coche, qui permet de la retirer. Si le tracé change ensuite, la flèche revient pour mettre à jour.

- La TOP 25 n'est pas enregistrée : la licence des données SCAN de l'IGN l'interdit aux applications gratuites. Sans réseau, le Plan IGN téléchargé prend sa place.
- Hors de France, le Plan IGN téléchargé perd presque tout son détail en zoomant. OpenTopoMap n'est pas enregistré : ses serveurs n'acceptent pas les téléchargements en masse.
- La recherche, les nouveaux tracés, les photos, les fiches complètes des refuges et les horaires demandent toujours du réseau.
- L'application elle-même s'ouvre sans réseau grâce à `dist/sw.js`. Les navigateurs ne l'acceptent que sur `localhost` ou à une adresse en https : pour s'en servir sur un téléphone, il faut donc mettre `dist/` en ligne chez un hébergeur en https.

## Gestes

- Cliquer sur la carte ajoute un point. Le tracé suit les sentiers ; un bout sans chemin connu est en pointillés.
- Cliquer sur un refuge, un arrêt, un résultat de recherche ou un repère ouvre sa fiche.
- Clic droit, ou appui long au doigt : ouvre la fiche d'un endroit quelconque sans y poser de point.
- Un point à plus de 60 m d'un chemin est rejoint tout droit : ce bout est en pointillés sur la carte, et sa longueur est indiquée dans le jour. Rien ne dit que le terrain y passe.
- Tirer sur le tracé le fait passer ailleurs. Tirer un repère le déplace.
- « Dormir ici » sur un refuge, ou « Terminer la journée ici » sur le tracé, coupe l'étape.
- Les deux flèches à côté du départ et de l'arrivée inversent la rando. En plusieurs jours, « Inverser le sens de la rando » est sous l'allure. Les nuits et les notes restent à leur lieu.
- « 3D », au-dessus du zoom, met la carte en relief. Glisser avec le bouton droit (ou à deux doigts) tourne et incline la vue, la boussole remet le nord en haut.
- « Explorer en 3D », sous les totaux, survole toute la rando en suivant le tracé. La caméra s'écarte du côté de la vallée quand le relief cache le chemin. Toucher la carte met en pause pour regarder autour, cliquer ou la barre d'espace relance ; la barre du bas et le profil emmènent à un autre endroit, et l'allure passe de ×1 à ×2 ou ×4. Il faut du réseau.
- « Mes randos » montre le tracé de toutes les randos. Survoler un tracé donne son nom, cliquer l'ouvre ; au doigt, un appui donne le nom, un second ouvre. Refuges et photos s'y effacent ; du calque des gares, il reste celles des trains. La recherche regarde le nom des randos, leurs étapes et leurs nuits ; Entrée ouvre la première.
- Les photos se posent à côté de l'endroit qu'elles montrent, là où elles ne cachent ni gare, ni refuge, ni tracé. Sans place libre, elles attendent un zoom.
- La lune, en haut de la feuille de route, passe en mode sombre. Sans choix, l'application suit le réglage de l'appareil. La carte garde ses couleurs et baisse de lumière : l'inverser retournerait le relief.
- ⌘Z annule, ⇧⌘Z rétablit, Échap ferme.

## Sur téléphone

La carte est en haut, les fiches en bas : la rando, puis une par jour. Les faire glisser, ou toucher un numéro, montre ce jour sur la carte et dans le profil. Le profil attend dans une vignette, dans le coin de la carte : la toucher l'ouvre.

## Repas

Chaque jour a un petit déjeuner et un repas du soir, en texte libre. Ils partent dans la description du fichier GPX. Inverser la rando les laisse à leur étape, avec la nuit ; le premier petit déjeuner et le dernier repas du soir ne bougent pas.

## Durées

Méthode des poteaux alpins (DIN 33466) : le plus long du temps à plat et du temps de dénivelé, plus la moitié de l'autre. Les vitesses se règlent par rando. Les pauses décalent l'heure d'arrivée, pas la durée de marche. Les dénivelés sont lissés pour écarter le bruit du modèle de terrain, un écart avec un topo-guide est donc normal.

## Aller et retour

La feuille de route commence par « Aller » et finit par « Retour », réduits à un résumé. Cliquer dessus ouvre la fenêtre du trajet, à côté : on y cherche un trajet, puis on le lit de haut en bas, chaque tronçon se corrigeant avec « Modifier ». Cliquer sur la carte ou Échap la referme. Le retour reprend le lieu de départ tant qu'un autre n'est pas noté.

- « Train ou bus » cherche les horaires publiés (Transitous). Les horaires ne sont connus que deux à trois mois à l'avance : au-delà, l'application montre ceux du même jour de semaine dans une à deux semaines, et le signale. Avec une ville sans adresse, le trajet commence à la gare.
- « Voiture » calcule la distance et la durée par la route (IGN), sans bouchon ni pause. Si l'arrivée à pied est loin de la voiture, « Rejoindre la voiture » cherche le train ou le bus qui y ramène.
- « À la main » ajoute une étape à remplir à la main : covoiturage, taxi, navette…
- Un avertissement apparaît si l'on arrive après l'heure de départ à pied, ou si le retour part avant l'arrivée à pied.
- Inverser la rando échange les deux trajets et efface leurs horaires.

Le lieu saisi est envoyé à l'IGN pour les propositions. Une fois « Train ou bus » ou « Voiture » choisi, le trajet est demandé à Transitous ou à l'IGN ; pour le train et le bus, la recherche se relance quand le lieu ou la date change. Le calque des gares lui demande aussi les arrêts de la zone affichée (carte dézoomée, les seules gares de train, par grandes zones), gardés un mois, et la fiche d'un arrêt ses prochains passages. Transitous est un service bénévole réservé aux projets non commerciaux dont le code est public, avec une tolérance pour les essais légers : à respecter si l'application est diffusée.

## Bivouac

Il n'existe pas de carte officielle du bivouac en France. L'application croise les contours officiels des zones protégées (parcs nationaux, réserves naturelles, sites classés) avec une table de règles relevées à la main dans les décrets et chez les gestionnaires : `src/lib/bivouac-regles.ts`, avec la date du relevé et un lien par zone.

- Rouge hachuré : interdit, ou interdit hors aires prévues. Orange : autorisé sous conditions. Gris en tirets : règle non vérifiée.
- La règle du lieu s'affiche dans sa fiche (clic droit ou appui long), et dans un jour dont la nuit est notée « Bivouac ».
- Les arrêtés pris par les mairies ne sont pas couverts, et les règles changent souvent au printemps : vérifiez avant de partir.

## Itinéraires balisés

Le calque réunit trois sources, car aucune n'est complète. Waymarked Trails (OpenStreetMap) apporte les GR, les tours et l'étranger. La BD TOPO de l'IGN apporte les réseaux locaux des départements et des parcs, avec leurs noms, à partir du niveau de zoom 10. La carte TOP 25 elle-même apporte le reste, sans nom, à partir du niveau 12,5.

- Un sentier absent des trois sources n'apparaît pas, et la présence d'un tracé ne garantit pas l'état du balisage sur place.
- L'IGN est chargé par tronçons de chemin (`src/lib/sentiers.ts`) : certains départements livrent tout leur réseau en un seul objet.
- La TOP 25 est une image : on y cherche les chemins de la BD TOPO qui passent sous un trait violet (`src/lib/violet.ts`). Un bout peut manquer, surtout en ville ou là où les deux tracés s'écartent, et un symbole violet peut parfois passer pour un sentier.
- Waymarked Trails dessine en rouge les bouts entre deux poteaux. Ils sont repeints en violet, comme les autres sentiers locaux (`src/map/balises.ts`).

## Sources

| Donnée | Service |
| --- | --- |
| Fonds de carte, altitudes, noms, pentes, recherche | IGN Géoplateforme |
| Carte hors de France | OpenTopoMap, CC BY-SA, là où la TOP 25 et le Plan IGN s'arrêtent |
| Itinéraires | BRouter (OpenStreetMap), IGN pour le tracé immédiat et en secours |
| Refuges, cabanes, points d'eau | refuges.info, CC BY-SA |
| Gares et arrêts | BD TOPO, Transitous (horaires publiés) et OpenStreetMap par Overpass, réunis |
| Horaires de train et de bus, lignes d'un arrêt | Transitous (horaires publiés par les transporteurs, OpenStreetMap) |
| Temps de route | IGN Géoplateforme |
| Photos | Wikimedia Commons |
| Vues de rue | Panoramax ; Google Street View dans une fenêtre sur la carte (vues à moins de 50 m du point ; jusqu'à 500 m avec une clé Google) |
| Balisage | Waymarked Trails (OpenStreetMap, CC BY-SA) et BD TOPO de l'IGN |
| Noms sur la vue aérienne | Plan IGN vectoriel |
| Relief 3D | Mapterhorn |
| Zones protégées | IGN Géoplateforme (données INPN) ; commune par geo.api.gouv.fr |

Ces services sont publics et gratuits, donc parfois lents ou saturés. La couche TOP 25 passe par la clé publique de transition de l'IGN (`ign_scan_ws`, dans `src/lib/tiles.ts`) : si l'IGN la retire, il faudra y mettre une clé personnelle, à demander sur cartes.gouv.fr.

## Licence

Le code est sous licence MIT (`LICENSE`). Les cartes et les données gardent la licence de leur source.
