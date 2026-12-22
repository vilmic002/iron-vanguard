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

Anglické hlasy sú nahrávky v `src/audio/lines.json`. Po zmene hlášky ich znova vytvorí `python3 scripts/voice.py` (treba `flite` a `ffmpeg`). Texty sú v kóde po anglicky, slovenský preklad je v `src/i18n.ts`.

## Ovládanie

| Akcia | Ovládač | Klávesnica |
|---|---|---|
| Chôdza a otáčanie nôh | ľavá páčka | W S A D |
| Mierenie trupom | pravá páčka | šípky |
| Vycentrovať trup | R3 | X |
| Zbraňové skupiny 1 až 4 | RT LT RB LB | J K L U |
| Skokové motory | A (držať) | medzerník |
| Vypustiť chladivo | B (držať) | F |
| Vybrať cieľ / postupná paľba | X / podržať X | T / G |
| Kokpit alebo pohľad zvonka | Y | C |
| Priblíženie / tempomat | L3 / podržať L3 | Z / V |
| Nočné videnie, termovízia / výkon | View / podržať View | N / P |
| Wingman: útoč, za mnou, stoj, voľne | D-pad ↑ ↓ ← → | 1 2 3 4 |
| Pauza | Menu | Esc |
