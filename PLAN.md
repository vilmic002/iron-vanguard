# Plán

## Rozhodnutia

- WebGL2, nie WebGPU: na iOS bola hlásená blokujúca chyba (WebKit 301627).
- Vývoj a testovanie cez GitHub Pages v Safari; cieľom je natívna appka cez Capacitor.
- Simulácia (`src/sim`) nesmie importovať Three.js ani DOM, aby sa dala testovať bez grafiky.
- Vlastné názvy a svet. Žiadne názvy ani assety z existujúcich mech sérií.
- Najprv zábavný súboj, až potom MechLab a kampaň.

## Fázy

- [ ] **0. Overenie**: kód hotový, čaká na test na iPhone
  - [x] scéna, chôdza, nezávislé torzo, vstup z ovládača, meranie fps, offline režim
  - [ ] ovládač funguje na iPhone, všetky potrebné tlačidlá reagujú
  - [ ] 60 fps so štyrmi mechmi
  - [ ] Capacitor a ovládač vo WKWebView (vyžaduje Mac, najneskôr po fáze 1)
- [ ] **1. Pocit z boja**: 1 mech, 3 zbrane, teplo, 1 typ nepriateľa, HUD, zvuk
- [ ] **2. Hĺbka boja**: poškodenie po častiach, zameriavanie rakiet, 4 triedy mechov, lepšia AI
- [ ] **3. Misie**: 4 typy misií, procedurálna mapa, wingmani cez D-pad
- [ ] **4. Kampaň**: kontrakty, opravy, reputácia, MechLab, ukladanie
- [ ] **5. Obsah**: ďalšie biomy, vyváženie, TestFlight

Po fáze 1 je stopka: kým súboj nebaví, ďalej sa nejde.
