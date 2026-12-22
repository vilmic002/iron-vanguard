# Plán

## Rozhodnutia

- WebGL2, nie WebGPU: na iOS bola hlásená blokujúca chyba (WebKit 301627).
- Vývoj a testovanie cez GitHub Pages v Safari; cieľom je natívna appka cez Capacitor.
- Simulácia (`src/sim`) nesmie importovať Three.js ani DOM, aby sa dala testovať bez grafiky.
- Vlastné názvy a svet. Žiadne názvy ani assety z existujúcich mech sérií.
- Vzhľad a tempo sa riadia mechovými hrami z prelomu tisícročí, funkcie aj novšími.
- Zatiaľ ostávame v prehliadači; natívna appka je odložená.

## Kde sa ladí

- Mechy a vozidlá: `src/sim/chassis.ts`; pohyb: `src/sim/mech.ts`
- Zbrane a teplo: `src/sim/weapons.ts`; výbava a moduly: `src/sim/loadout.ts`
- Misie a výcvik: `src/sim/missions.ts`; obtiažnosť a odmeny: `src/sim/campaign.ts`
- Správanie nepriateľov: `src/sim/ai.ts`; pomoc pri mierení: `src/sim/battle.ts` (`ASSIST_CONE`)
- Farby a svetlo prostredí: `src/gfx/biomes.ts`; zvuk zbraní: `src/audio/Sound.ts` (`shot`)

## Vetvy

Rozpracované kroky idú do pracovnej vetvy, do `main` len otestované hrateľné verzie (z `main` sa zverejňuje hra).

## Fázy

- [ ] **0. Overenie**: ovládač a výkon na iPhone overené
  - [x] scéna, chôdza, nezávislé torzo, vstup z ovládača, meranie fps, offline režim
  - [x] ovládač funguje na iPhone v hre z plochy, reagujú všetky tlačidlá okrem Home
  - [x] 60 fps: namerané 59,9 fps s 21 mechmi (1 % min 50,8)
  - [x] hra vypĺňa celý displej (1748×804)
  - [ ] Capacitor a ovládač vo WKWebView (vyžaduje Mac, najneskôr po fáze 1)
- [ ] **1. Pocit z boja**: čaká na hranie na iPhone
- [ ] **2. Hĺbka boja**: kód hotový, čaká na hranie na iPhone
  - [x] poškodenie po častiach, 4 mechy, 5 druhov vozidiel a veží, 12 zbraní, skoky, chladivo, zameriavanie
  - [x] kokpit, animácie chôdze, nočné videnie, termovízia, pomoc pri mierení
  - [ ] výkon novej grafiky na iPhone
  - [ ] vyváženie podľa hrania
- [ ] **3. Misie**: 3 misie, aréna a výcvik hotové; wingman poslúcha rozkazy
  - [ ] ďalšie misie
- [ ] **4. Kampaň**: odmeny, opravy, nákup mechov, MechLab a ukladanie hotové
  - [ ] nadväzujúce kontrakty, reputácia
- [ ] **5. Obsah**: ďalšie prostredia, vyváženie, natívna appka
