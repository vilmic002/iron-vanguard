# Iron Vanguard

Rozhodnutia, stav a miesta, kde sa čo ladí, sú v `PLAN.md`.

## Pracuje tu viac agentov naraz

Každý má vlastnú session a vetvu `claude/…`. Pred začiatkom si pozri `git fetch` a posledné commity vo vetvách ostatných.

| Oblasť | Hlavné súbory | Vetva |
| --- | --- | --- |
| Grafika a výkon | `src/gfx`, `src/ui/Resolution.ts`, `src/ui/Benchmark.ts` | `claude/wonderful-brahmagupta-7t22lq` |
| Inteligencia jednotiek | `src/sim/ai.ts`, `src/sim/tactics.ts`, `src/sim/stealth.ts` | `claude/nice-lamport-3tu4fm` |
| Kampaň a jej misie (24. 12. 2026 určuje aj poradie zlučovania) | `src/sim/deadair.ts`, `longhaul.ts`, `candles.ts`, `lastlight.ts`, `rigs.ts`, `choices.ts`, `docs/kampan.md` | `claude/exciting-brown-pwm29l` |
| Zbrane, sloty, čata, menu | `src/sim/loadout.ts`, `sets.ts`, `weapons.ts`, `src/gfx/weaponShapes.ts`, `src/ui/Menus.ts` | `claude/festive-pascal-4iok1x` |
| Mechaniky (lano, míny, plíženie, strelnica) | `src/sim/hook.ts`, `minefield.ts`, `crew.ts`, `proving.ts` | `claude/nifty-hawking-l62uzx` |

- Drž sa svojej oblasti. Ak potrebuješ zmeniť cudziu, povedz to najprv používateľovi.
- `src/main.ts`, `src/i18n.ts`, `src/sim/battle.ts` a `PLAN.md` menia všetci: rob v nich malé zásahy a neupravuj, čo s úlohou nesúvisí.
- Používateľ si skúšobnú verziu vyberá zo zoznamu na iPhone a názvy vetiev mu nič nehovoria. Pred každým pushom vetvy, ktorú má skúšať, daj do posledného commitu dva riadky po slovensky: `Test-Name: Zbrane: rotačný laser` (čo to je, najviac 48 znakov, inak ako ostatné v zozname) a `Test-What: Workshop, Condor, laser do ramena, potom Proving ground` (kde to v hre nájde). Číta ich `scripts/previews.mjs`, platí najnovší. Pri odovzdaní napíš používateľovi presne ten istý názov.
- Do vlastnej vetvy pushuj hneď a kedykoľvek, na to sa nečaká. Do `main` ide naraz len jeden agent, ten, ktorému to používateľ práve povedal. Konflikty rieši ten, kto ide do `main`, vo svojej vetve; ostatní si potom `main` stiahnu k sebe.
- Z `main` sa zverejňuje jediná verzia hry, ktorú používateľ skúša na iPhone. Nasadzuj len na jeho pokyn. Predtým zlúč aktuálny `main` do svojej vetvy a spusti `npm test` a `npm run build`. Nikdy nepoužívaj force push do `main`.

## Inteligencia jednotiek

`src/sim/ai.ts` vyberá cieľ, vedie stroj a strieľa. `src/sim/tactics.ts` rozhoduje, čo chce stroj dosiahnuť.

- Nové správanie (napríklad obsadenie základne) je nový záznam v `MANEUVERS`: ako veľmi to stroj chce (`wish`), kam má ísť (`place`) a kedy je hotovo (`done`). Čo na to potrebuje vedieť, patrí do `Situation`.
- Povahu typu stroja určuje `HABITS` v `tactics.ts` a `STYLES` v `ai.ts`.
- Obtiažnosť vyberá úroveň z `LEVELS` podľa sily nepriateľa (`levelFor`). Bitka môže dostať vlastnú cez `BattleOptions.tactics` a jeden stroj cez `ai.tactics`.
- Miesta sa hľadajú z tvaru mapy (výhľad a cesty), takže nové mapy netreba označovať.
- Automatický pilot v testoch používa `think()` tiež, ale vždy s úrovňou `plain`. Nechaj to tak, inak by sa zlepšoval spolu s nepriateľom a testy by nemerali obtiažnosť.

## Nové mapy

Vzorom dlhej misie je `src/sim/dustline.ts`. Etapy skladá `staged` zo `src/sim/stages.ts`. Každá nová misia potrebuje miesta v `PLACES` (`tests/missions.test.ts`), riešenie hádaniek v `tests/solve.ts`, vlastný `tests/win-*.test.ts` a jej súbor treba pridať do `tests/text.test.ts` a `scripts/voice.py`. Obrázok do menu urobí `scripts/pictures.cjs`, potom over `scripts/layout.cjs`, že sa brífing zmestí. Lietadlá a ponorky nedávaj do miestností.

Stromy, ktoré kryjú, padajú a horia, zapne pole `woods` v `MissionDef`. Pred návrhom mapy s lesom si prečítaj `docs/zivy-les.md`: má parametre aj pravidlá, kam dať lesíky, cesty a vietor. Timberline ostáva bez neho.
