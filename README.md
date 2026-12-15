# Bollwerk

Ein Ego-Shooter im Browser: Du stehst auf einem Wachturm hinter einer Gatling und hältst die Stellung gegen Welle um Welle von Gegnern. Laufen gibt es nicht, du drehst dich nur im Kreis und schiesst.

> **Dieses Projekt ist vibe-codet.** Der gesamte Code wurde von der KI Claudet (Anthropic) geschrieben. M0nkeynaut hat die Anforderungen formuliert, die Ergebnisse ausprobiert und über die nächsten Schritte entschieden.

Mitwirkende: [M0nkeynaut](https://github.com/M0nkeynaut) und Claudet (Anthropic, [claude.ai](https://claude.ai)).

## Was das Spiel kann

- **Gatling** mit sechs rotierenden Läufen: Sie drehen erst hoch, dann feuert sie 22 Schuss pro Sekunde. 300 Schuss pro Gurt, unendlich Nachschub. Nachladen mit `R` oder automatisch, wenn der Gurt leer ist (3 Sekunden).
- **Überhitzung:** Bei Dauerfeuer glühen die Läufe und die Streuung wird grösser.
- **Zoom:** Rechte Maustaste blendet ein Zielfernrohr mit Entfernungsmesser ein. Gezoomt dreht man feiner.
- **Upgrades:** Nach jeder Welle wählt man eine von drei Karten (Taste 1/2/3 oder anklicken). Solange man noch keine Spezialwaffe hat, ist immer eine dabei.
  - Spezialwaffen: Panzerfaust (`Q`), Flugabwehr-Lenkrakete (`F`, sucht sich das Ziel nahe am Fadenkreuz) und Artillerieschlag (`E`, auf die Stelle am Boden, auf die man zielt). Sie laden sich von selbst wieder auf. Weitere Stufen bringen mehr Ladungen und kürzere Wartezeit.
  - Gatling: Panzerbrechende Munition, Explosivmunition, grösserer Gurt, Schnellladen, Laufkühlung, stärkerer Motor, besseres Zielfernrohr.
  - Turm: Panzerplatten, Reaktivpanzerung, Reparaturtrupp, Feldreparatur.
- **Gut sichtbare Gegner:** Die Modelle sind grösser als echt. Über jedem Gegner sitzt eine Markierung (rot am Boden, blau in der Luft), angeschlagene Fahrzeuge zeigen einen Lebensbalken.
- **Gegner:** Soldaten (manche mit Raketenwerfer), Jeeps mit MG-Schützen, Lastwagen, die Soldaten absetzen, Panzer, Hubschrauber mit Raketen und Kampfjets im Tiefflug.
- **Raketen abschiessen:** Anfliegende Raketen können im Flug getroffen werden (+25 Punkte).
- **Wellen:** Jede Welle bringt mehr und schwerere Gegner. Nach jeder Welle gibt es 30 Punkte Panzerung zurück, ausserdem regeneriert sie langsam, wenn man 5 Sekunden nicht getroffen wird.
- **Radar** oben rechts (550 m Reichweite), rote Markierungen zeigen, aus welcher Richtung man getroffen wird.
- **Rekord** wird im Browser gespeichert.
- Alle Geräusche werden im Browser erzeugt, es gibt keine Sound- oder Bilddateien.

## Steuerung

| Taste | Funktion |
|---|---|
| Maus | Drehen und zielen |
| Linke Maustaste / Leertaste | Feuer |
| Rechte Maustaste | Zoom |
| `R` | Nachladen |
| `Q` / `F` / `E` | Panzerfaust / Lenkrakete / Artillerie (nach Upgrade) |
| `1` / `2` / `3` | Upgrade wählen |
| `A` / `D`, Pfeiltasten | Drehen mit der Tastatur |
| `Esc` | Pause |
| `M` | Ton an/aus |

Die Mausempfindlichkeit lässt sich im Startbildschirm einstellen.

Kann der Browser die Maus nicht fangen (zum Beispiel wenn das Spiel in einer anderen Seite eingebettet ist), wird mit freiem Mauszeiger gespielt: Man zielt mit dem Zeiger, und am Bildrand dreht sich der Turm. Pause dann mit `Esc` oder `P`.

## Spielen

**Online:** https://m0nkeynaut.github.io/bollwerk/ (im Browser öffnen, fertig).

**Offline:** `dist/bollwerk.html` ist das fertige Spiel in **einer einzigen Datei**. Doppelklick genügt, es braucht weder Server noch Internet. Getestet mit Chrome/Chromium, sollte in jedem aktuellen Browser mit WebGL laufen.

## Wie es funktioniert

- Grafik mit [Three.js](https://threejs.org) (WebGL).
- Die 3D-Modelle (Panzer, Hubschrauber, Jeep, Lastwagen, Kampfjet, Soldat, Gatling) wurden mit [Meshy](https://www.meshy.ai) per KI erzeugt, der Soldat samt Laufanimation. Mit gltf-transform sind sie komprimiert (Meshopt, WebP-Texturen) und zusammen rund 800 KB gross. Sie stecken direkt in der HTML-Datei, es wird nichts nachgeladen.
- Beim Start werden die Modelle ausgerichtet und skaliert. Der Hauptrotor des Hubschraubers und die Läufe der Gatling werden dabei automatisch aus dem Modell herausgetrennt, damit sie sich drehen können.
- Lädt ein Modell nicht, spielt das Spiel mit den einfachen Ersatzformen aus dem Code weiter.
- Treffer werden nicht über die Modelle geprüft, sondern über unsichtbare Kugeln um jeden Gegner. Das ist schnell und fühlt sich fair an.
- Gezielt wird über die Bildmitte: Die Kugel fliegt vom Auge aus, die Leuchtspur startet sichtbar an der Mündung.
- Beim Bauen packt esbuild Three.js und den Spielcode zusammen und schreibt alles in die HTML-Datei.

| Datei | Inhalt |
|---|---|
| `src/main.js` | Spielschleife, Eingabe, Wellen, Trefferprüfung |
| `src/weapon.js` | Die Gatling: Modell, Hochdrehen, Feuern, Rückstoss, Hitze, Nachladen |
| `src/specials.js` | Spezialwaffen: Panzerfaust, Lenkrakete, Artillerie |
| `src/upgrades.js` | Upgrade-Karten, ihre Wirkung und die Auswahl |
| `src/enemies.js` | Alle Gegnertypen und ihre Geschosse |
| `src/models.js` | Lädt die Meshy-Modelle, richtet sie aus, trennt bewegliche Teile ab |
| `models/*.glb` | Die komprimierten 3D-Modelle |
| `src/effects.js` | Partikel, Leuchtspuren, Explosionen, Trümmer, Hülsen |
| `src/world.js` | Gelände, Himmel, Licht, Turm, Dekoration |
| `src/audio.js` | Erzeugte Geräusche (Web Audio) |
| `src/hud.js` | Anzeigen, Radar, Zielmarkierungen, Zielfernrohr |
| `src/index.html` | Oberfläche und Stil |
| `build.mjs` | Baut `dist/bollwerk.html` und `docs/index.html` (für GitHub Pages) |

Zum Testen lässt sich `bollwerk.html?debug` öffnen, dann liegt in der Browser-Konsole das Objekt `bollwerk` mit den Spielinterna.

## Selbst bauen

Nötig ist nur zum Ändern des Codes: [Node.js](https://nodejs.org) ab Version 18.

### Windows

1. Node.js LTS installieren (`winget install OpenJS.NodeJS.LTS`).
2. Im Projektordner: `npm install` und danach `node build.mjs`.
3. `dist\bollwerk.html` doppelklicken.

### Linux (Arch-basiert)

```bash
sudo pacman -S nodejs npm
npm install
node build.mjs
xdg-open dist/bollwerk.html
```

### Proxmox (LXC)

Wer das Spiel im Heimnetz für mehrere Geräte bereitstellen will, braucht nur einen kleinen Webserver. Ein Debian-LXC reicht (1 Kern, 256 MB RAM, 2 GB Speicher), eine VM ist unnötig.

```bash
apt install -y nginx
cp bollwerk.html /var/www/html/index.html
```

Danach ist das Spiel unter `http://<IP-des-Containers>/` erreichbar. Hinweis: Den Mausfang erlauben Browser nur bei `localhost` oder HTTPS ohne Einschränkung. Bei reinem HTTP im Netz funktioniert er in Chrome und Firefox trotzdem, sonst greift der Modus mit freiem Mauszeiger.

## Lizenz der Bibliotheken

Three.js steht unter der MIT-Lizenz. Die 3D-Modelle wurden mit Meshy erzeugt.
