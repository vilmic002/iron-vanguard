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

## Ovládanie

| Akcia | Ovládač | Klávesnica |
|---|---|---|
| Chôdza a otáčanie nôh | ľavá páčka | W S A D |
| Torzo a mierenie | pravá páčka | šípky |
| Vycentrovať torzo | R3 | X |
| Laser | RT / R2 | J |
| Kanón | LT / L2 | K |
| Rakety | RB / R1 | L |
| Kamera | Y / △ | C |
| Štart, pokračovať | A / ✕ | Enter |
| Pauza | Menu / Options | Esc |
| Diagnostika a report | View / Create | P |
