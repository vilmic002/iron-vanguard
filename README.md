# Iron Vanguard

Singleplayer hra s bojovými mechmi pre iPhone, ovládaná externým ovládačom. TypeScript, Three.js (WebGL2), Vite.

Hra: https://vilmic002.github.io/iron-vanguard/

Stav a ďalší postup sú v [PLAN.md](PLAN.md).

## Vývoj

```
npm ci
npm run dev      # vývojový server
npm test         # testy
npm run build    # kontrola typov a produkčný build do dist/
```

Push do `main` spustí testy a zverejní hru na GitHub Pages.

Vetvy, ktoré majú niečo nové oproti `main`, sa dajú zahrať na https://vilmic002.github.io/iron-vanguard/preview/. Push do vetvy jej skúšobnú verziu obnoví (vetva musí obsahovať aktuálny `deploy.yml`, inak sa obnoví až pri ďalšom zverejnení). Každá má vlastný postup a nastavenia, oddelené od zverejnenej hry (`scripts/previews.mjs`).

Zvuky, hlasy a hudba sú nahrávky v `src/audio`, vytvárajú ich `scripts/sounds.py`, `scripts/voice.py` a `scripts/music.py` (čo potrebujú, je napísané na začiatku každého). Po zmene hlášky treba znova spustiť `voice.py`. Texty sú v kóde po anglicky, slovenský preklad je v `src/i18n.ts` a zatiaľ sa nedopĺňa ani nepoužíva.

## Ovládanie

| Akcia | Ovládač | Klávesnica |
|---|---|---|
| Chôdza a otáčanie nôh | ľavá páčka | W S A D |
| Mierenie trupom | pravá páčka | šípky |
| Vycentrovať trup | R3 | X |
| Zbrane (jedna na každom tlačidle) | RT LT LB B | J K L U |
| Druhá sada zbraní / kruh nástrojov | RB / podržať RB | E / podržať I |
| Skok (Nightjar, Lynx) / skokové motory | A / držať A | medzerník |
| Vypustiť chladivo | D-pad ← (držať) | F |
| Tím ženistov: vystúpiť, pracovať, nastúpiť | D-pad ← | 3 |
| Lano, strelivo, plíženie, reflektor | kruh nástrojov, potom D-pad ↓ | 2 |
| Liezť po stene (mechy do 50 t) | ísť proti nej | |
| Mapa a denník misie | podržať View | P |
| Vybrať cieľ / cieľ, na ktorý mierim | X / podržať X | T / G |
| Kokpit alebo pohľad zvonka | Y | C |
| Použiť vybraný nástroj / podpora zhora | D-pad ↓ / podržať D-pad ↓ | 2 / – |
| Priblíženie / tempomat | L3 / podržať L3 | Z / V |
| Nočné videnie, termovízia | View | N |
| Wingman: útoč, za mnou, stoj, voľne | D-pad ↑ ↓ ← → | 1 2 3 4 |
| Pauza | Menu | Esc |

Názvy tlačidiel a obrázok ovládania sa prepínajú v Settings → Controller → Buttons: Xbox alebo PS5 Edge (DualSense Edge). Pri PS5 Edge otvára mapu aj touchpad, ak ho prehliadač hlási. Zadné tlačidlá sa nastavujú v profile ovládača.

Ak pravé horné tlačidlo RB nefunguje, vypni ho (Settings → Right bumper). Sady a kruh potom ovláda Y; zariadenie a kamera sú v otvorenom kruhu na X a View.
