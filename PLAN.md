# Plán

## Rozhodnutia

- WebGL2, nie WebGPU: na iOS bola hlásená blokujúca chyba (WebKit 301627).
- Vývoj a testovanie cez GitHub Pages v Safari; cieľom je natívna appka cez Capacitor.
- Simulácia (`src/sim`) nesmie importovať Three.js ani DOM, aby sa dala testovať bez grafiky.
- Vlastné názvy a svet. Žiadne názvy ani assety z existujúcich mech sérií.
- Kým sa hra testuje, mechy sa nekupujú: všetky sú hneď dostupné a pripravený je Condor s Viliamovou výbavou (`PLAYER_CONDOR` v `src/sim/loadout.ts`). Obchod vráti `ALL_MECHS = false` v `src/sim/campaign.ts`; čo hráč naozaj kúpil, je v uloženej hre v `bought`.
- Vzhľad a tempo sa riadia mechovými hrami z prelomu tisícročí, funkcie aj novšími.
- Zatiaľ ostávame v prehliadači; natívna appka je odložená.
- Slovenčina sa zatiaľ nerobí (22. 12. 2026): nové texty hry sú len po anglicky a voľba jazyka nie je v nastaveniach. Hotové preklady ostávajú v `src/i18n.ts`; na návrat stačí vrátiť riadok `Language` do `Menus.ts` a voľbu `sk` do `settings.ts`.
- Výkon sa zatiaľ ďalej nezlepšuje. Čo iPhone unesie a čo ostalo nevyriešené, je v `docs/vykon.md`.

## Kde sa ladí

- Mechy a vozidlá: `src/sim/chassis.ts`; pohyb: `src/sim/mech.ts`
- Zbrane a teplo: `src/sim/weapons.ts`; výbava a moduly: `src/sim/loadout.ts`
- Misie a výcvik: `src/sim/missions.ts`; obtiažnosť a odmeny: `src/sim/campaign.ts`
- Cold Vault: krajina, miestnosti a budovy `src/sim/vault.ts`; miestnosti pod zemou `src/sim/works.ts`, ich vzhľad `src/gfx/Interior.ts`; ovládacie panely `src/sim/battle.ts` (`PANEL`)
- Správanie nepriateľov: `src/sim/ai.ts`; pomoc pri mierení: `src/sim/battle.ts` (`ASSIST_CONE`)
- Dlhé misie: `src/sim/highwater.ts`, `crucible.ts`, `dustline.ts`, `undertow.ts`; etapy a pomôcky na ich skladanie `src/sim/stages.ts`, opevnenia a hliadky `src/sim/fort.ts`. Poškodenie od nepriateľov v misii zmierňuje pole `ease` v `MissionDef`, čiastočnú opravu panciera po každej etape určuje `mend` v `staged`
- Lano: `HOOK` v `src/sim/hook.ts`, navijak podľa hmotnosti `WINCH`, ťahanie blokov `TOW`, tvrdé nárazy `CRASH` a `BRACED`; lezenie po stenách: `CLIMB`, `LIGHT` a `MEDIUM` v `climb.ts`; tím ženistov: `CREW` v `crew.ts`; strelivo: `AMMO` v `ammo.ts`
- Pozornosť stráží (výbuch, zásah, vrak, rádio): `ALERT` v `src/sim/alert.ts`; pechota: `LAUNCH` v `infantry.ts`; míny a mínové polia: `FIELD` v `minefield.ts`
- Denník misie: záznam `src/sim/journal.ts`, kresba pri mape `src/ui/MissionLog.ts`. Čo má hráč v etape urobiť, hovorí krátko pole `how`; dlhé misie ho majú pri každej etape
- Proving ground (skúšobná mapa s ôsmimi stanovišťami): `STATIONS` v `src/sim/proving.ts`. Nová vec na vyskúšanie je nový záznam v `tasks`: čo urobiť (`how`), kedy je hotovo (`done`) a pre ktoré stroje platí (`when`)
- Voda, láva, ľad, víry a počasie: `src/sim/hazards.ts`; tvor v piesku a v mori: `BEAST` v `beast.ts`; zvieratá: `fauna.ts`; noví nepriatelia: `foes.ts`
- Živý les (krytie, padanie stromov, požiar): `WOODS` v `src/sim/woods.ts`; na novej mape sa zapína poľom `woods`, návod je v `docs/zivy-les.md`
- Velenie čate: rozkazy a ich vykonávanie `LANCE` v `src/sim/lance.ts` (do hlavy stroja vkladajú plán, `ai.ts` a `tactics.ts` o nich nevedia); ovládanie pohľadu a spomalenie času `src/ui/command.ts`, kresba `src/ui/CommandView.ts`, spoločná s podporou zhora `src/ui/Drone.ts`. Kameru oboch pohľadov vedie `glide` v `command.ts`: ľavá páčka posúva, pravá otáča alebo približuje. Misia, ktorá ho potrebuje: `src/sim/divided.ts`; vlastnú čatu má misia v poli `lance`
- Squad: piloti, ich výbava, miesta pri štarte a používanie zariadení `src/sim/squad.ts`. Každých 50 t navyše oproti tomu, s čím bola misia vyvážená, pridá nepriateľom 15 % poškodenia (`PRESSURE`). Koľko pilotov misia dovolí, určuje pole `squad` v `MissionDef`; bez neho traja tam, kde bol wingman, inak nikto
- Menu: stránky `src/ui/Menus.ts`, vzhľad `style.css`, poznámky a ikony výzbroje `arsenal.ts`. Všetko sa rozkladá na plochu 750 × 371 bodov a zväčšuje ako celok, nič sa neroluje. Mechy za menu `src/gfx/Hangar.ts` (čo ukazujú, hovorí `view` v `Menus.ts`), bloky slotov a piktogramy zbraní `src/ui/pictograms.ts`, uložené výbavy (presety) `src/sim/presets.ts`, obrázky mechov z modelov v hre `src/gfx/Gallery.ts`, obrázky misií `scripts/pictures.cjs`. Či sa všetko zmestí a či sa D-pad všade dostane, overí `scripts/layout.cjs`
- Kampaň: oblasti a ich misie `AREAS` v `src/sim/missions.ts`, svet a návrh ďalších misií `docs/kampan.md`. Prvá misia `src/sim/deadair.ts`, svetlomety `src/sim/sweep.ts`, veľké stavby `src/gfx/giants.ts`, ich pohyb a lúče `src/gfx/Machines.ts` (`SHOT`). Zem mesiaca bez opakovania `src/gfx/Regolith.ts`, obloha maľovaná raz pri štarte `src/gfx/Space.ts` (rozlíšenie `SIDE`)
- Verdigris: misie `deadair.ts`, `longhaul.ts`, `candles.ts`, `lastlight.ts` v `src/sim`. Veľké stroje, ktoré sa hýbu a vozia na sebe jednotky aj hráča, `src/sim/rigs.ts` (`rigged` ich skladá z budov, `moveRig` hýbe, `Track` je dráha), kresba `src/gfx/Rigs.ts` a tvary `src/gfx/colossi.ts`. Rozhodnutia, ktoré platia aj v ďalších misiách, `src/sim/choices.ts`: misia zapíše `b.decided`, ďalšia číta `b.past`, riadok v menu dá `echo` v `MissionDef`
- Úvodná scénka: spôsob príletu do misie `ARRIVALS` v `src/gfx/cinema.ts` (vznášanie, zhodenie za letu, špirála, pád z výšky), loď `src/gfx/Dropship.ts`
- Modely mechov a vozidiel: `src/gfx/mechShapes.ts`; zbrane na nich `src/gfx/weaponShapes.ts`. Každá zbraň má vlastný predok (`GUNS`, `front`), raketnice jedného slotu sedia v spoločnej skrini, vysokej podľa ich počtu (`rackShape`) a hlavne na rukách Condora v kryte (`cuff`, šírku určuje `CUFFS`). Hlavne, ktoré sa točia a žeravejú (`barrels`), kreslí a otáča `UnitModel`; zapne ich `spin` v tabuľke zbraní. Kde ktorá zbraň v slote sedí, počíta `fitted` v `src/sim/loadout.ts`, lebo odtiaľ letia aj strely
- Kabíny: tvar okna, stien, palubovky a trupu `src/gfx/cabins.ts`; miesta obrazoviek, farby a štýl HUD (`trim`) `CABINS` v `src/gfx/layouts.ts`; kresba podľa štýlu `panel`, `compass` a `sight` v `src/ui/Hud.ts`. Čo je v pohľade ďalej než 0,92 od stredu, na iPhone nevidno
- Skúšobný koncept „maľba a parné stroje“ (Threshing Day, 24. 12. 2026): misia `src/sim/threshing.ts`, maľbu po jednotlivých ťahoch robí `src/gfx/Painter.ts` (veľkosť a hustota ťahov v `LAYERS`, farby v `SKETCH`), zapína ju `painted` v `biomes.ts`; ťahy držia na smeroch vo svete, kabína sa maľuje tiež, obrazovky ostávajú čitateľné; parné mechy `src/gfx/boilers.ts` (`steam` vo farbe `STEAM_PAINT`), domy `farm.ts`, mlyny `Mills.ts`. Vlastný svet, z obrazov 1920+ sa nepreberajú stroje, výjavy ani mená
- Farby a svetlo prostredí: `src/gfx/biomes.ts`; zvuk zbraní: `src/audio/Sound.ts` (`shot`)

## Vetvy

Rozpracované kroky idú do pracovnej vetvy, do `main` len otestované hrateľné verzie (z `main` sa zverejňuje hra). Vetvy sa skúšajú na https://vilmic002.github.io/iron-vanguard/preview/.

## Stav

Hotové a hrané na iPhone s ovládačom:

- 5 misií (Silent Valley je o plížení), aréna, výcvik a strelnica v hangári
- 5 mechov s vlastným kokpitom, dielňa so zbraňami, modulmi a systémami, nákup mechov a opravy
- dve sady zbraní a kruh nástrojov (výber v dielni: podpora zhora, míny, zariadenia, návnada; reflektor má každý mech), svetlice, špeciálna funkcia každého mecha
- vyradený mech: bez hlavy ostane stáť bez pilota, bez oboch nôh leží a strieľa, kým sa nevzdá; stroj ostáva na mape a dá sa dostreliť (`disable` a `topple` v `src/sim/battle.ts`); hráč v oboch prípadoch prehráva
- veže (Turret, AA tower) majú hlavu so zbraňami a podstavec (`TOWER_HEAD` v `src/sim/unit.ts`): bez hlavy ostanú stáť odzbrojené, bez podstavca padnú celé
- pechota, vozidlá, spojenecké jednotky a wingman s rozkazmi, režim odstreľovača, označovanie cieľov
- vzdialené stromy, budovy a vojaci majú jednoduchšie modely (`src/gfx/Detail.ts`), ostrosť obrazu sa sama znižuje aj zvyšuje (`src/ui/Resolution.ts`)
- texty po anglicky, hlasy z rádia a palubného počítača (`scripts/voice.py`)

Hrané na iPhone, ešte v ladení:

- misia Cold Vault (23. 12. 2026 dve výhry na Normal ešte so starou AI, 55 fps, rozlíšenie kleslo na 60 %; pod zemou sa kreslí asi tretina toho čo vonku): priepasť, hala a laboratórium vnútri hory; panely na brány a opravu, prasknuté steny, vypnutie prúdu

Hotové, na iPhone ešte neskúšané:

- kampaň (24. 12. 2026): stránka Campaign v menu a štyri misie na Verdigrise: Dead Air, Long Haul, Three Candles, Last Light. Sú otvorené všetky naraz. Rozhodnutia sa prenášajú do ďalších misií. Obtiažnosť overil len automatický pilot proti polovičným nepriateľom Easy (aspoň jedna výhra z troch, hádanky a výťahy za neho rieši test), voľbu ľudí v Three Candles, palubu a most v Long Haul skúšajú len testy priebehu. Rádiové hlášky nových misií nie sú nahrané, iba sa zobrazia. Štyri druhy príletu výsadkovej lode vo všetkých misiách
- squad (23. 12. 2026): až traja piloti, každý s vlastným mechom, zbraňami, systémami a zariadeniami; veľkosť sa mení aj v brífingu. Silent Valley, Cold Vault, High Water, Crucible a Undertow ostávajú sólo, Divided Front potrebuje všetkých troch. Vyváženie vychádza zo 4 behov automatického pilota na misiu na Hard: s tromi pilotmi vyhral Dry Gulch, White Line a Night Shift vždy, Timberline raz zo štyroch, s jedným pilotom 1, 2, 3 a 0 zo štyroch
- nové menu (23. 12. 2026): všade LB/RB alebo LT/RT mení obrazovku, D-pad sa hýbe v nej, A potvrdí, B o krok späť; zbrane sa ukladajú do blokov slotov na schéme mecha, typ ukazuje piktogram (modely zbraní sa v menu neukazujú, tak to chcel používateľ), vľavo je zoznam toho, čo sa do slotu zmestí; na tej istej obrazovke sa pod MENU ukladá výbava ako preset s menom (najviac 8 na typ mecha)
- viac zbraní v jednom slote (24. 12. 2026): slot berie zbrane svojho typu, kým má voľné políčka. Miesta sa volajú `ra1`, `ra1.2`, `ra1.3` (`src/sim/sets.ts`), staré uloženia a presety preto platia. Rovnaké zbrane v slote strieľajú naraz z jedného tlačidla, rôzne majú každá svoje. V súbojoch automatického pilota s Condorom (12 na každého súpera) spôsobilo šesť raketnic so štyrmi guľometmi za minútu 1,6- až 3-krát viac poškodenia než základná výbava, asi toľko ako dva roje rakiet s dvoma veľkými lasermi, ktoré sa dali zložiť už predtým; kombinácie malých laserov nevyčnievajú
- verzia 4.0 (23. 12. 2026), hrané len automatickým pilotom. S Condorom na Easy dohral asi polovicu behov, na Normal z desiatich behov High Water a Undertow tri a Dust Line ani raz (neplíži sa, nepoužíva lano ani trysky). Testy `win-*` nových misií bežia proti nepriateľom slabším než na Easy a overujú len to, že sa misia dá dohrať:
  - High Water (rieka, pevnosť a priehrada v daždi), Crucible (zlievareň v sopke), Dust Line (päť základní, konvoj a pevnosť s citadelou v púšti), Undertow (prístav v snehu, pochod po morskom dne a suchá stanica); 9 až 10 etáp, viac ciest k cieľu
  - lano (visenie na stene, ťahanie blokov, strhávanie veží), lezenie po stenách pre ľahké a stredné mechy, tím ženistov s rozkazmi, päť druhov streliva, šesť nových zbraní
  - bunkre, opravár, štítový stroj, neviditeľný lovec, torpédové člny, tvor v piesku a v mori, zvieratá, ktoré prezradia pohyb
  - voda a láva, ktoré stúpajú a klesajú, ľadové kryhy, búrky, pohyb pod vodou, relé, nášľapné dosky a panely
- velenie čate zhora (D-pad ←): presun, tlak, útok, smer alebo strana útoku ťahaním, poradie rozkazov, zákaz streľby; misia Divided Front. Automatický pilot na Normal s jednoduchým plánom rozkazov vyhral 6 z 12 behov (2 nestihol do 15 minút) a pozície udržal vo všetkých; keď ho čata iba nasledovala, prehral všetkých 6; keď robila, čo chcela, vyhral 3 zo 6 a vždy stratil aspoň jednu pozíciu
- označenie budovy podržaním X (`src/sim/landmark.ts`): pohľad velenia sa potom otvorí nad ňou a jeden rozkaz na ňu pošle čatu; modrý kríž v mieridle na vlastných (`crossed` v `src/ui/Hud.ts`)
- kabíny podľa tvaru mechov: okno, steny a palubovka každého stroja, vlastný trup pred sklom vo farbe náteru, tri kontrolky (teplo, prerazený pancier, rakety), rámy obrazoviek, kompas podľa kabíny; mieridlo je v základe všade rovnaké, podľa mechu sa zapína v nastaveniach (`Reticle`)
- opravy z hlásení 1 až 16 (24. 12. 2026, `docs/hlasenia.md`): lezenie, skok a lano podľa hmotnosti, stráže reagujú na výbuchy a zásahy, pechota mieri a kryje sa, míny sa dajú odpáliť a majú ich aj nepriatelia, denník misie
- druhé kolo opráv po Proving ground (24. 12. 2026):
  - lano je závažie na lane: kým hráč neťahá (ľavá páčka dopredu), je voľné a prevísa; po rovine len pomáha nohám, cez priekopu sa mech zhupne a narazí do steny pod hranou, bez ťahania si ublíži na nohách; Colossus sa nezdvihne
  - blok sa hýbe, len kým mech cúva; zasiahnutý za roh sa otáča, vysoko zasiahnutý sa zarýva (`grab`, `dig` a `lean`), veža spadne len po zásahu v hornej časti
  - cudzie míny sú pod porastom (`bite` a `FIELD` v `minefield.ts`), porast rastie aj tam, kde míny nie sú; ukáže ich len termovízia a scan, na mapu sa nezapíšu; ležia na najkratších cestách medzi cieľmi (`MINED` v `dustline.ts`, `valley` v `missions.ts`), nespomaľujú a rádio sa ozve až po prvom výbuchu
  - nálet vopred označí všetky budovy, ktoré zasiahne, aj tie bez majiteľa
  - kto videl hráča maskovať sa, vie o ňom ďalej: do 14 s, 35 m alebo kým sa neskryje (`TRACE` v `stealth.ts`); lovec útočí čepeľou z blízka (`HUNT` v `foes.ts`)
- živý les a skúšobná misia Wildfire (kópia Timberline, tá ostáva nezmenená); zmerať treba hlavne dym a oheň

## Čo hra ešte nemá

- [ ] Cold Vault: podzemie prestavať na tesnejšie, členité priestory s okruhmi, bez dlhých rovných chodieb
- [ ] nahrať hlasy: hlášky v `tests/unrecorded.json` (dve z výcviku a všetky z nových misií) sa zatiaľ iba zobrazujú; stačí spustiť `scripts/voice.py`
- [ ] neskôr: riadená strela, korisť z vyradených mechov, pasívny štít, pilot mimo stroja
- [ ] ďalší smer nie je uzavretý: skôr menšie priestory; predtým sa zvažovali väčšie bitky proti ľuďom, frakcie, misie v tyle a obsadzovanie základní
- [ ] kampaň, v ktorej misie na seba nadväzujú a majú následky; návrh rámca a prvej oblasti je v `docs/kampan.md`
- [ ] vyváženie starších misií; vzorom je Timberline na Hard: ťažká, ale dobrá
- [ ] prejsť na iPhone Silent Valley a Night Shift po prestavbe mapy mesta
- [ ] natívna appka cez Capacitor (vyžaduje Mac, odložené)

## Známe chyby

- vonkajší pohľad sa pri pilieroch viaduktu zakrýva
- v nových misiách sa vozidlá a spojenci môžu zdržať pri úzkych miestach; automatický pilot tam potreboval pomoc testu (`tests/helpers.ts`)
- bonusový riadok v zadaní misie môže byť treba posunúť

## Test výkonu

Nastavenia → X. Trvá asi tri minúty: otáča mechom v nočnom meste a na štvornásobnej lesnej mape a pridáva stroje, vojakov a stromy, kým obraz neklesne pod 50 fps. Keď lesná alebo mestská bitka nie je plynulá, skúsi ju s menším rozlíšením a bez tieňov. Prázdny les medzi tým ukáže, či spomalenie pretrváva, a na konci je minúta bežnej bitky. Živý les a požiar majú vlastné štyri časti. Výsledok sa dá skopírovať a prežije aj zatvorenie hry. Záťaže sú v `src/ui/Benchmark.ts`, výsledky v `docs/vykon.md`.

## Hlásenia z hry

Pauza alebo výsledok misie → Kopírovať správu. V zátvorke pri zbrani je poškodenie, pred ňou zásahy a výstrely. Zásah je aj nepriateľská budova alebo pechota. Pri prehre je uvedená zničená časť a kto ju zničil.
