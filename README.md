# TastenDeck

Eine eigene Steuer-App für das **Elgato Stream Deck** – schlank, ohne Elgato-Software, mit direkter Anbindung an GoXLR, Spotify, OBS und (optional) einen eigenen Homeserver.

> *English:* A standalone controller app for Elgato Stream Deck devices on Windows, with GoXLR, Spotify and OBS integration. The UI is German only for now.

![Editor](docs/screenshot.png)

**Entstanden mit [Claude](https://claude.ai) (Anthropic):** Patrick hat die Idee, die Anforderungen und das Testen am echten Gerät beigesteuert, Claude (Claude Code) hat den Code geschrieben – inklusive Reverse Engineering des USB-Protokolls.

## Funktionen

- **Editor** mit Live-Vorschau: Aktionen per Drag & Drop auf Tasten ziehen, Tasten tauschen, Seiten zum Blättern und Ordner
- **Einheitliche Icons** aus [Font Awesome Free](https://fontawesome.com) (über 2.000 Symbole), alternativ Emojis oder eigene Bilder
- **Live-Zustände** auf den Tasten: Mute rot, Pegelbalken, Album-Cover, Uhr, Status-Abzeichen
- Läuft versteckt im Tray, startet auf Wunsch mit Windows

| Gruppe | Aktionen |
|---|---|
| System | Tastenkürzel, Text tippen, Medientasten, Programm/Datei öffnen, Webseite, Befehl |
| Deck | Ordner, Seiten blättern, Seitenanzeige, Zurück, Helligkeit, Uhr |
| GoXLR | Fader stumm, Räuspertaste, Effekte, Effekt-Presets, Megaphon/Roboter/HardTune, Hall/Echo, Routing, Lautstärke, Profile |
| Spotify | Läuft gerade (mit Cover), Wiedergabe, Liken, Zufall, Wiederholen, Lautstärke, Playlist, Gerät wechseln |
| OBS | Szene, Stream, Aufnahme, Pause, Quelle stumm, virtuelle Kamera |
| Homeserver (optional) | Server-Ampel, Container neu starten, Pterodactyl-Gameserver an/aus |

## Voraussetzungen

- Windows 10/11
- Ein Stream Deck – Gerätezugriff über [@elgato-stream-deck/node](https://github.com/Julusian/node-elgato-stream-deck):

  | Modell | Stand |
  |---|---|
  | Stream Deck XL (v1) | am Gerät getestet |
  | XL v2, Original / MK.2 (15 Tasten), Mini, Neo, Pedal, Plus | sollte laufen, aber ungetestet – Rückmeldung gern als Issue |
  | Studio, Plus XL, Galleon K100 | nur teilweise: Der Editor hat ein Raster von höchstens 8 × 4 Tasten |

  Drehregler, Touchstreifen und Info-Displays (Plus, Neo, Studio) werden noch nicht genutzt.
- Die Elgato-Stream-Deck-App darf **nicht gleichzeitig** laufen (beide greifen auf das Gerät zu).
- Optional: [GoXLR Utility](https://github.com/GoXLR-on-Linux/goxlr-utility), OBS Studio 28+ (WebSocket-Server aktivieren), ein Spotify-Konto

## Installation

Installer `TastenDeck Setup x.y.z.exe` von den [Releases](../../releases) laden und starten.
Der Installer ist **nicht signiert** – Windows SmartScreen zeigt deshalb „Der Computer wurde durch Windows geschützt“. Über *Weitere Informationen → Trotzdem ausführen* geht es weiter.

### Spotify

Spotify verlangt eine eigene „App“ pro Nutzer: auf [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) eine App anlegen, die Redirect-URI aus den TastenDeck-Einstellungen eintragen und die Client-ID in TastenDeck einfügen. Die Einstellungen führen Schritt für Schritt durch.

### Homeserver (optional)

Für Linux-Server mit Docker (und optional Pterodactyl):

1. [`extras/homeserver/deck.sh`](extras/homeserver/deck.sh) auf dem Server nach `/usr/local/bin/deck` installieren.
2. SSH-Zugang per Schlüssel einrichten (`ssh <host> deck states` muss ohne Passwort klappen).
3. [`homeserver.example.json`](extras/homeserver/homeserver.example.json) als `%APPDATA%\tastendeck\homeserver.json` ablegen und anpassen. Ohne diese Datei bleiben die Homeserver-Aktionen ausgeblendet.

## Selbst bauen

```
npm install
npm run dev      # UI bauen und starten
npm run dist     # Installer nach release/
```

Node 24+ wird empfohlen. Profil, Logs und Einstellungen liegen in `%APPDATA%\tastendeck\`.

## Danksagungen

- Icons: [Font Awesome Free](https://fontawesome.com) – Icons unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), Schriften unter SIL OFL 1.1, Code unter MIT
- Inspiration für den Icon-Look: [Stream Awesome](https://streamawesome.app) von sebinside
- Gerätezugriff: [@elgato-stream-deck/node](https://github.com/Julusian/node-elgato-stream-deck) und [node-hid](https://github.com/node-hid/node-hid), Rendering: [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas)

Kein offizielles Elgato-Produkt. „Stream Deck“ und „Elgato“ sind Marken der Corsair Memory, Inc.; TastenDeck ist ein unabhängiges Projekt.

## Lizenz

[MIT](LICENSE)
