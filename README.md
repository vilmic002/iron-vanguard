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
| V kruhu (pravá páčka ukazuje): použiť hneď / dať na D-pad ↓ / dať na Y | A / D-pad ↓ / Y | Enter / 2 / C |
| Skok (Nightjar, Lynx) / skokové motory | A / držať A | medzerník |
| Vypustiť chladivo | D-pad ← (držať) | F |
| Tím ženistov: vystúpiť, pracovať, nastúpiť | D-pad ← | 3 |
| Lano | podržať D-pad ↓ | O |
| Liezť po stene (mechy do 50 t) | ísť proti nej | |
| Mapa a denník misie | podržať View | P |
| Vybrať cieľ / cieľ, na ktorý mierim | X / podržať X | T / G |
| Kokpit alebo pohľad zvonka | Y | C |
| Nástroj, ktorý je na tlačidle (plíženie, strelivo, reflektor, výbava, podpora zhora) | D-pad ↓ / podržať Y | 2 / B |
| Priblíženie / tempomat | L3 / podržať L3 | Z / V |
| Nočné videnie, termovízia | View | N |
| Wingman: útoč, za mnou, stoj, voľne | D-pad ↑ ↓ ← → | 1 2 3 4 |
| Pauza | Menu | Esc |

Na tlačidle je naraz len jeden nástroj, a keď ho dáš na druhé, vymenia sa. Hra si to pamätá pre každého mecha. Lano a delostrelectvo Condora (podržať D-pad →) majú svoje tlačidlo natrvalo.

Ak pravé horné tlačidlo RB nefunguje, vypni ho (Settings → Right bumper). Sady a kruh potom ovláda Y, voľné je len D-pad ↓ a kamera je v otvorenom kruhu na View.
