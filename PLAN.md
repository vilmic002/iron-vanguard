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

Rozpracované kroky idú do pracovnej vetvy, do `main` len otestované hrateľné verzie (z `main` sa zverejňuje hra). Vetvy sa skúšajú na https://vilmic002.github.io/iron-vanguard/preview/.

## Stav

Hotové a hrané na iPhone s ovládačom:

- 5 misií (Silent Valley je o plížení), aréna, výcvik a strelnica v hangári
- 5 mechov s vlastným kokpitom, dielňa so zbraňami, modulmi a systémami, nákup mechov a opravy
- dve sady zbraní a kruh zbraní, zariadenia, svetlice, podpora zhora, špeciálna funkcia každého mecha
- pechota, vozidlá, spojenecké jednotky a wingman s rozkazmi, režim odstreľovača, označovanie cieľov
- vzdialené stromy, budovy a vojaci majú jednoduchšie modely (`src/gfx/Detail.ts`), ostrosť obrazu sa sama znižuje aj zvyšuje (`src/ui/Resolution.ts`)
- slovenčina a angličtina, hlasy z rádia a palubného počítača (`scripts/voice.py`)

## Čo hra ešte nemá

- [ ] overiť na iPhone výkon po zľavnení tieňov a dlhú bitku v teste výkonu. Zatiaľ namerané (22. 12.): mesto zvládlo 200 strojov a 1000 vojakov na 60 fps, les 200 strojov na 55 fps, 300 už len na 26; po dlhej záťaži spomalil zrejme sám telefón
- [ ] väčšie bitky proti ľuďom: frakcie, misie v tyle, obsadzovanie základní, väčšie a zložitejšie mapy
- [ ] kampaň, v ktorej misie na seba nadväzujú a majú následky
- [ ] vyváženie starších misií; vzorom je Timberline na Hard: ťažká, ale dobrá
- [ ] prejsť na iPhone Silent Valley a Night Shift po prestavbe mapy mesta
- [ ] natívna appka cez Capacitor (vyžaduje Mac, odložené)

## Známe chyby

- vonkajší pohľad sa pri pilieroch viaduktu zakrýva
- bonusový riadok v zadaní misie môže byť treba posunúť

## Test výkonu

Nastavenia → X. Trvá asi tri minúty: otáča mechom v nočnom meste a na štvornásobnej lesnej mape a pridáva stroje, vojakov a stromy, kým obraz neklesne pod 50 fps. Prázdny les medzi tým ukáže, či nespomalil sám telefón, a na konci je minúta bežnej bitky. Potom skúsi, či pomôže menšie rozlíšenie alebo vypnuté tiene. Výsledok sa dá skopírovať a prežije aj zatvorenie hry. Záťaže sú v `src/ui/Benchmark.ts`.

## Hlásenia z hry

Pauza alebo výsledok misie → Kopírovať správu. V zátvorke pri zbrani je poškodenie, pred ňou zásahy a výstrely. Zásah je aj nepriateľská budova alebo pechota. Pri prehre je uvedená zničená časť a kto ju zničil.
