# Plán

## Rozhodnutia

- WebGL2, nie WebGPU: na iOS bola hlásená blokujúca chyba (WebKit 301627).
- Vývoj a testovanie cez GitHub Pages v Safari; cieľom je natívna appka cez Capacitor.
- Simulácia (`src/sim`) nesmie importovať Three.js ani DOM, aby sa dala testovať bez grafiky.
- Vlastné názvy a svet. Žiadne názvy ani assety z existujúcich mech sérií.
- Najprv zábavný súboj, až potom MechLab a kampaň.

## Kde sa ladí

- Pohyb: `src/sim/mech.ts` (`MECH`)
- Zbrane a teplo: `src/sim/weapons.ts`
- Vlny, pancier a poškodenie od nepriateľov: konštanty v `src/sim/battle.ts`
- Správanie nepriateľov: `src/sim/ai.ts`
- `SHOW=1 npx vitest run --reporter=verbose --silent=false` vypíše výsledky ôsmich simulovaných súbojov

## Vetvy

Rozpracované kroky idú do pracovnej vetvy, do `main` len otestované hrateľné verzie (z `main` sa zverejňuje hra).

## Fázy

- [ ] **0. Overenie**: ovládač a výkon na iPhone overené
  - [x] scéna, chôdza, nezávislé torzo, vstup z ovládača, meranie fps, offline režim
  - [x] ovládač funguje na iPhone v hre z plochy, reagujú všetky tlačidlá okrem Home
  - [x] 60 fps: namerané 59,9 fps s 21 mechmi (1 % min 50,8)
  - [x] hra vypĺňa celý displej (1748×804)
  - [ ] Capacitor a ovládač vo WKWebView (vyžaduje Mac, najneskôr po fáze 1)
- [ ] **1. Pocit z boja**: kód hotový, čaká na hranie na iPhone
  - [x] ťažší pohyb, 3 zbrane, teplo a vypnutie, 1 typ nepriateľa, 3 vlny, HUD, zvuk, reštart
  - [ ] súboj baví; doladiť hmotnosť, zbrane a obtiažnosť podľa hrania
- [ ] **2. Hĺbka boja**: poškodenie po častiach, zameriavanie rakiet, 4 triedy mechov, lepšia AI
- [ ] **3. Misie**: 4 typy misií, procedurálna mapa, wingmani cez D-pad
- [ ] **4. Kampaň**: kontrakty, opravy, reputácia, MechLab, ukladanie
- [ ] **5. Obsah**: ďalšie biomy, vyváženie, TestFlight

Po fáze 1 je stopka: kým súboj nebaví, ďalej sa nejde.
