# EVACTIS 3DWORKFLOW Studio — user guide / guide d’utilisation

*For Evactis staff who build facility environments. / Pour le personnel d’Evactis qui
produit les environnements.*

[English](#english) · [Français](#français)

## English

Studio turns a site's captures into a finished environment and delivers it. Everything
stays on your computer: projects are folders you own, media is never uploaded, and
Studio makes no network requests.

### The workflow

1. **New project** (or open an existing `.evxproj`). A project is a folder holding the
   `.evxproj` file and `media/`; keep it on encrypted storage, as it contains facility
   photos.
2. **Media**: import panoramas (equirectangular, up to 12K and beyond), 360° videos,
   floor plans (PNG/JPG/TIFF), photos, sounds, PDFs, GLB models and splats, by **Import media…**
   or drag and drop. Studio tiles and checks each file; progress and errors show in the
   library. Insta360 X5 photos (`.insp`) can be imported as they come off the camera:
   Studio stitches the two lenses using the camera's own calibration. Check close
   objects at the sides of the camera, where the lenses meet. Insta360 videos (`.insv`)
   still need an export to an equirectangular MP4 from Insta360 Studio first.
3. **Tour**: add scenes from the library, set each scene's start view and north, and add
   **link** and **information** hotspots by clicking the preview, or with the keyboard:
   turn the view with the arrow keys, then **Place at the centre of the view**. Drag a
   hotspot to move it (or **Move to the centre of the view**). Link suggestions (from
   plan positions, GPS or capture order) are offered; you accept each one. Links are
   **floor arrows**: place them on the floor where the next scene is (in front of the
   door), and they light up one chevron after another towards it; following one is a
   walk-through (the view turns to the arrow and moves on into the next scene). An
   arrow points away from the reader; for a side door, set its **Arrow direction**
   (slider) or press **Point at the next scene** (from the floor plan, when both scenes
   are placed on it) and check it in the preview. Each
   link's **Appearance** can be an arrow button instead; **Use floor arrows for all
   links** (scene panel, **Link style**) converts links made before. **Hotspot sizes**
   (scene panel) makes links, information and equipment signs smaller or larger for the
   whole tour (50 % to 200 %); a hotspot's own **Size**, and an equipment item's **Sign
   size** (Safety tab), adjust one on top of that. Codes and labels keep readable text
   at every size. Sizes never change a confirmation.
4. **Floors**: add buildings and floors, import each plan, **Set scale** with two points
   and a known distance, set plan north, and **Place scene** on the plan (click, or Tab to
   the plan and use the arrow keys and Enter).
5. **Safety**: add equipment from the list, place it in the scene and on the plan (then
   **Also seen from** lists the nearby scenes it would appear in: **Show** draws it there
   in the preview, **Add** places it; Studio cannot see walls, so add it only where it
   is really in sight), draw
   routes (primary and alternative) to the assembly point, then, for each scene along a
   route, its **Trail** on the floor: click where people walk in the preview (or turn
   the view and **Add a point at the centre of the view**), or **Suggest from the plan
   line** and **Undo last point** until no chevron reaches past a wall or door, then
   **Apply trail** (with no trail, the Viewer draws a short straight one in the walking
   direction). Define postings, and
   **confirm** each item by name. Only confirmed items appear on printed plans and
   routes; moving an item clears its confirmation. Choose which audiences see which
   layers. Print evacuation plans (letter/tabloid, bilingual, "You are here", verify-on-
   site note and date) and the equipment register.
6. **Content**: live layers (smoke conditions), animated regions, sounds, albums,
   documents and timed hotspots in 360° videos.
7. **Training**: modules made of steps (navigate, find an item, reach the nearest exit,
   hazard hunt, questions), points, hints, checklist and audiences; **Test the module**
   and export SCORM.
8. **Skin**: the Evactis default, or a client's colours and logo, checked for contrast,
   at phone, tablet, desktop and kiosk sizes.
9. **Package…** (top bar): choose the delivery form (installer, `.evx`, portable,
   intranet, browser folder, single file, SCORM), an optional passphrase (typed twice;
   it cannot be recovered), kiosk mode and the folder. Every package is signed: choose
   Evactis's package key file and type its passphrase (asked each time, never saved;
   ADR 0030). The dialog warns about unconfirmed safety items and large single files.
   **Create a signing key…** (once, at the offline signing station) makes that key file:
   a name, a passphrase typed twice (12 characters or more; it cannot be recovered) and
   where to save it, ideally a USB drive. Studio saves `<name>.public.json` beside it;
   give that file (nothing secret) to whoever builds the programs so they trust the key
   (`node tools/package-key.mjs trust <file>`).

**Undo/redo**: Ctrl+Z / Ctrl+Y. Studio saves automatically; **Versions** keeps snapshots
(on open and every 10 minutes) you can restore.

**Fitting the window**: Studio opens maximized. The full-screen button at the top right
(or F11) fills the whole screen; press it again, or F11, to return. With a project open,
one slim bar holds the project, Undo/Redo, **Package…**, the language, light/dark and
interface-size controls and **Close project**, above the section tabs. Each tab fits
the window, and only a long list or inspector scrolls inside its own panel. Drag the
divider beside a side panel (or focus it and use the arrow keys; double-click resets) to
make it wider or narrower. **A− / A+** in the top bar (or Ctrl − / Ctrl + / Ctrl 0)
make the whole interface smaller or larger. Studio remembers both on this computer.

**Splitting the work with a colleague** (Versions tab):

1. **Copy for a colleague…**: pick a folder (a USB drive or a shared folder). Studio
   saves a version named "Copy for a colleague" and copies the whole project there.
   Give that folder to your colleague; they open it in their own Studio.
2. Each of you works on your own part (for example, one floor each).
3. **Merge a colleague's copy…**: open their copy. Studio lists their changes, which
   merge on their own, and the items you both changed: choose **Keep mine** or **Take
   theirs** for each. Items are taken whole, so a confirmation stays with the item it
   confirmed; something still in use is not removed. **Merge** saves a version "Before
   merging" first, brings in their media and is one step you can undo.
4. For another round, make a fresh copy: merging the same copy twice shows the first
   round's edits again as conflicts. Only copies made with **Copy for a colleague** can
   be merged.

### Before delivering

- Every safety item confirmed by a named person, plans printed and checked on site.
- Package tested on a clean PC (see the IT deployment guide), passphrase sent through a
  different channel than the package.
- Per-facility setups signed at the offline signing station
  ([release-procedure.md](release-procedure.md#5-client-deliveries-per-facility)).

## Français

Studio transforme les captures d’un site en environnement fini et le livre. Tout reste
sur votre ordinateur : les projets sont des dossiers qui vous appartiennent, les médias
ne sont jamais téléversés et Studio ne fait aucune requête réseau.

### La démarche

1. **Nouveau projet** (ou ouvrez un `.evxproj` existant). Un projet est un dossier qui
   contient le fichier `.evxproj` et `media/`; gardez-le sur un support chiffré, car il
   contient des photos de l’établissement.
2. **Médias** : importez panoramas (équirectangulaires, 12K et plus), vidéos 360°, plans
   (PNG/JPG/TIFF), photos, sons, PDF, modèles GLB et splats, par **Importer des médias…** ou par
   glisser-déposer. Studio découpe et vérifie chaque fichier; la progression et les
   erreurs s’affichent dans la bibliothèque. Les photos Insta360 X5 (`.insp`) s’importent
   telles qu’elles sortent de la caméra : Studio assemble les deux objectifs à l’aide de
   l’étalonnage de la caméra. Vérifiez les objets proches sur les côtés de la caméra, là où
   les objectifs se rejoignent. Les vidéos Insta360 (`.insv`) doivent encore être exportées
   en MP4 équirectangulaire depuis Insta360 Studio.
3. **Visite** : ajoutez des scènes depuis la bibliothèque, réglez la vue de départ et le
   nord de chaque scène, et ajoutez des points d’intérêt **lien** et **information** en
   cliquant dans l’aperçu, ou au clavier : tournez la vue avec les flèches, puis
   **Placer au centre de la vue**. Faites glisser un point pour le déplacer (ou
   **Déplacer au centre de la vue**). Des liens sont suggérés (positions sur le plan, GPS
   ou ordre de capture); vous acceptez chacun. Les liens sont des **flèches au sol** :
   placez-les sur le sol, là où se trouve la scène suivante (devant la porte); elles
   s’allument l’une après l’autre dans sa direction, et les suivre est une marche (la vue
   se tourne vers la flèche puis avance dans la scène suivante). Une flèche pointe à
   l’opposé du lecteur; pour une porte latérale, réglez sa **Direction de la flèche**
   (curseur) ou appuyez sur **Pointer vers la scène suivante** (d’après le plan, si les
   deux scènes y sont placées), puis vérifiez dans l’aperçu. L’**Apparence** de chaque
   lien peut aussi être un bouton flèche; **Flèches au sol pour les liens** (panneau de
   la scène, **Style des liens**) convertit les liens créés avant. **Taille des points
   d’intérêt** (panneau de la scène) réduit ou agrandit les liens, l’information et les
   panneaux d’équipement pour toute la visite (50 % à 200 %); la **Taille** d’un point
   d’intérêt, et la **Taille du panneau** d’un équipement (onglet Sécurité), en ajustent
   un seul en plus. Les codes et étiquettes restent lisibles à toutes les tailles. Les
   tailles ne retirent jamais une confirmation.
4. **Étages** : ajoutez bâtiments et étages, importez chaque plan, **Définir l’échelle** avec
   deux points et une distance connue, réglez le nord du plan et **Placer une scène** sur le
   plan (clic, ou Tab jusqu’au plan puis flèches et Entrée).
5. **Sécurité** : ajoutez l’équipement depuis la liste, placez-le dans la scène et sur le
   plan (**Aussi visible depuis** liste alors les scènes proches où il apparaîtrait :
   **Afficher** le dessine dans l’aperçu, **Ajouter** le place; Studio ne voit pas les murs,
   ajoutez-le donc seulement là où il est vraiment visible), tracez les itinéraires (principal et de rechange) jusqu’au point de
   rassemblement puis, pour chaque scène de l’itinéraire, son **Tracé** au sol : cliquez
   où les gens marchent dans l’aperçu (ou tournez la vue et **Ajouter un point au centre
   de la vue**), ou **Suggérer d’après la ligne du plan** et **Annuler le dernier point**
   jusqu’à ce qu’aucun chevron ne dépasse un mur ou une porte, puis **Appliquer le tracé**
   (sans tracé, le Viewer trace une courte ligne droite dans la direction à suivre).
   Définissez les affichages et **confirmez** chaque élément en votre nom.
   Seuls les éléments confirmés apparaissent sur les plans imprimés et les itinéraires;
   déplacer un élément annule sa confirmation. Choisissez quels publics voient quelles
   couches. Imprimez les plans d’évacuation (lettre/tabloïd, bilingues, « Vous êtes ici »,
   mention de vérification sur place et date) et le registre d’équipement.
6. **Contenu** : couches en direct (conditions de fumée), zones animées, sons, albums,
   documents et points temporisés dans les vidéos 360°.
7. **Formation** : modules faits d’étapes (se déplacer, trouver un objet, atteindre la
   sortie la plus proche, chasse aux dangers, questions), points, indices, liste de
   vérification et publics; **Essayer le module** et exporter en SCORM.
8. **Habillage** : celui d’Evactis par défaut, ou les couleurs et le logo d’un client,
   vérifiés pour le contraste, aux tailles téléphone, tablette, bureau et borne.
9. **Empaqueter…** (barre du haut) : choisissez la forme de livraison (programme
   d’installation, `.evx`, portable, intranet, dossier navigateur, fichier unique, SCORM),
   une phrase de passe facultative (tapée deux fois; elle ne peut pas être récupérée), le
   mode borne et le dossier. Chaque paquet est signé : choisissez le fichier de clé des
   paquets d’Evactis et tapez sa phrase de passe (demandée à chaque fois, jamais
   enregistrée; ADR 0030). La fenêtre signale les éléments de sécurité non confirmés et
   les fichiers uniques volumineux. **Créer une clé de signature…** (une seule fois, au
   poste de signature hors ligne) crée ce fichier de clé : un nom, une phrase de passe
   tapée deux fois (12 caractères ou plus; elle ne peut pas être récupérée) et
   l’emplacement, de préférence une clé USB. Studio enregistre `<nom>.public.json` à
   côté; remettez ce fichier (rien de secret) à la personne qui construit les programmes
   pour qu’ils fassent confiance à la clé (`node tools/package-key.mjs trust <fichier>`).

**Annuler/rétablir** : Ctrl+Z / Ctrl+Y. Studio enregistre automatiquement; **Versions**
conserve des instantanés (à l’ouverture et toutes les 10 minutes) que vous pouvez
restaurer.

**Adapter à la fenêtre** : Studio s’ouvre agrandi. Le bouton plein écran en haut à
droite (ou F11) occupe tout l’écran; appuyez de nouveau, ou sur F11, pour revenir. Avec
un projet ouvert, une seule barre mince réunit le projet, Annuler/Rétablir,
**Empaqueter…**, la langue, le clair/sombre, la taille de l’interface et **Fermer le
projet**, au-dessus des onglets. Chaque onglet tient dans la fenêtre; seule une longue liste ou un inspecteur défile dans son
propre panneau. Faites glisser le séparateur à côté d’un panneau latéral (ou placez-y le
focus et utilisez les flèches; un double-clic rétablit) pour l’élargir ou le rétrécir.
**A− / A+** dans la barre du haut (ou Ctrl − / Ctrl + / Ctrl 0) réduisent ou agrandissent
toute l’interface. Studio retient les deux sur cet ordinateur.

**Partager le travail avec un collègue** (onglet Versions) :

1. **Copier pour un collègue…** : choisissez un dossier (clé USB ou dossier partagé).
   Studio enregistre une version « Copie pour un collègue » et y copie tout le projet.
   Remettez ce dossier à votre collègue, qui l’ouvre dans son propre Studio.
2. Chacun travaille sur sa partie (par exemple, un étage chacun).
3. **Fusionner la copie d’un collègue…** : ouvrez sa copie. Studio énumère ses
   changements, qui se fusionnent d’eux-mêmes, et les éléments modifiés par vous deux :
   choisissez **Garder le mien** ou **Prendre le sien** pour chacun. Les éléments sont
   pris en entier : une confirmation reste avec l’élément qu’elle confirme; un élément
   encore utilisé n’est pas supprimé. **Fusionner** enregistre d’abord une version
   « Avant la fusion », ajoute ses médias et constitue une seule étape annulable.
4. Pour une autre ronde, faites une nouvelle copie : fusionner deux fois la même copie
   présente de nouveau les changements de la première ronde comme des conflits. Seules
   les copies faites avec **Copier pour un collègue** peuvent être fusionnées.

### Avant de livrer

- Chaque élément de sécurité confirmé par une personne nommée, plans imprimés et vérifiés
  sur place.
- Paquet testé sur un poste propre (voir le guide de déploiement TI), phrase de passe
  transmise par un autre canal que le paquet.
- Programmes d’installation par établissement signés au poste de signature hors ligne
  ([release-procedure.md](release-procedure.md#5-client-deliveries-per-facility)).
