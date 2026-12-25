# Hlásenia z hrania

Používateľ hlási počas hry, tu sa zapisuje príčina a návrh. Do kódu ide zmena až na jeho pokyn. Pokyn na hlásenia 1 až 16 prišiel 24. 12. 2026. Text pod stavom je pôvodný rozbor pred opravou. Pokyn na hlásenia 17 až 26 prišiel 25. 12. 2026 s podmienkou nemeniť náročnosť: sila a odolnosť nepriateľov, útoky, posily, množstvo opráv a trvanie Shock pulse ostali.

## 1. Dust Line: tím je na palube, ale postavičky stoja na mape

Stav: hotové 24. 12. 2026 podľa návrhu. Hlásené 23. 12. 2026.

Príčina: `Troops.update` (`src/gfx/Troops.ts`) kreslí všetky čaty a nepozerá na `squad.aboard`. V simulácii tím na palube je, jeho postavičky ostanú nakreslené tam, kde nastúpil; v Dust Line na štarte, lebo tam začína na palube. Platí pre každú misiu s tímom.

Návrh:
- Kto je na palube, nekreslí sa.
- Pri nástupe dobehnú k nohám mecha a zmiznú až tam. V simulácii sú na palube hneď, čakať na nich netreba.
- V `Hud.ts` nekresliť ich značky na mape a čiarky nad nimi.
- `Infantry.flee` tiež nepozerá na `aboard`: požiar na mieste, kde nastúpili, ich môže zraniť aj na palube. Opraviť spolu s tým.

## 2. Lano: zásah do steny útesu vytiahne mecha až na vrchol

Stav: hotové 24. 12. 2026, čaká na skúšku na iPhone; lano je jediné, čo chce používateľ skúšať sám. Oproti návrhu rozhoduje hmotnosť: Colossus sa nevytiahne vôbec, zato bloky ťahá najrýchlejšie. Používateľ lano skoro nepoužíva a vežu ním nestrhol ani raz, lebo bojové veže treba zničiť hneď; či má v hre ostať, je otvorené. Hlásené 23. 12. 2026. Používateľovi sa lano zatiaľ nepáči ako celok a správa sa inak, než čakal. Druhé kolo po skúške (24. 12. 2026): lano sa správa ako závažie na lane, podrobnosti sú v `PLAN.md`.

Príčina: zámer v kóde, nie chyba. `Hook.landing` (`src/sim/hook.ts`) hľadá od zásahu do 27 m dopredu prvé rovné miesto a mecha vytiahne tam, najviac o 97 m vyššie. Výška zásahu takmer nerozhoduje. Displej pritom ukáže iba `CLIMB`.

Návrh:
- Lano ťahá rovno k miestu zásahu a mech tam ostane visieť na stene.
- Ľavá páčka hore a dole: navíja a spúšťa lano, najvyššie po miesto zásahu. Vyššie lezú len mechy, ktoré to vedia samy (hlásenie 4). Do strán: otáča sa.
- Rýchlosť navíjania závisí od hmotnosti, ťažký mech ide hore citeľne pomalšie.
- Trysky ho odrazia od steny. D-pad dole pustí lano; ak mieri na iné dosiahnuteľné miesto, vystrelí ho tam.
- Zásah najviac asi 6 m pod hranou vytiahne mecha rovno hore ako dnes.
- Displej pred výstrelom rozlíši `HANG` a `CLIMB`.
- Zo steny sa dá strieľať.
- Ťahanie blokov, strhávanie veží a priťahovanie nepriateľov ostáva, kým používateľ nepovie inak.

## 3. Dust Line: hráč nevie, načo má tím

Stav: hotové 24. 12. 2026 podľa návrhu. Používateľovi pripadá tím aj čaty zbytočné: časom im treba vymyslieť ďalšie schopnosti, alebo ich vyhodiť. Zatiaľ ostávajú. Hlásené 23. 12. 2026 otázkou „Načo mi tu ten team vôbec je?“

Príčina: ani zadanie misie, ani rádio v Dust Line tím nespomenú (v High Water áno). Úloha znie `Copy the gate codes`, ale kým tím žije, kódy aj plány skopíruje iba on; hráč to môže urobiť sám až po jeho smrti (`labour` v `src/sim/stages.ts`). Kým tím žije, D-pad ← patrí jemu, takže tankom a vrtuľníkom zo základní sa nedá velieť zhora (`src/main.ts`).

Návrh:
- Tím predstaví zadanie misie aj rádio na začiatku.
- Pri mieste práce sa v strede obrazu ukáže výzva `D-PAD ←: SEND THE TEAM`.
- Kódy a plány skopíruje aj mech, keď pri nich stojí, len pomalšie. Tím bude výhoda: je rýchlejší a hráč ho medzitým kryje.
- D-pad ← patrí tímu len pri mieste práce alebo keď je vonku; inak otvorí velenie, ak je komu veliť.

## 4. Lezenie po stenách: žiadna animácia, všetky mechy lezú rovnako

Stav: hotové 24. 12. 2026 podľa návrhu, s pózami aj pre šikmé steny. Prepínač plíženia ostáva na skrčenie za kryt; tichý je každý pomalý krok (hlásenie 6). Hlásené 23. 12. 2026. Želanie používateľa: ľahké mechy lezú aj do strán, stredné len hore a dole, aj to ťažko, ťažké vôbec. Mechaniku treba lepšie premyslieť.

Príčina:
- `UnitModel` stav lezenia (`mech.cling`) vôbec nečíta, takže mech na stene len stojí v bežnej póze a posúva sa hore.
- Na hrane ho `climb.ts` prenesie na strechu v jedinom kroku.
- `CLIMB` má jednu rýchlosť pre všetkých: 6 m/s hore, 3,5 m/s do strán. Hmotnosť nehrá rolu. Lezie sa len pri plížení.

Návrh podľa triedy:
- Ľahké (Nightjar 20 t, Lynx 30 t): všetky smery, asi 7 m/s hore a 5 m/s do strán. Trysky ich odrazia od steny.
- Stredné (Jackal 50 t): len hore a dole, asi 2,5 m/s, hlučne a s rastúcim teplom, ktoré obmedzí výšku. Múr pevnosti má 17 m, teda asi 7 s.
- Ťažké (Condor 70 t, Colossus 95 t): nelezú. Hore sa dostanú lanom, keď zasiahnu miesto tesne pod hranou.
- Ľahké lezú aj bez plíženia. S plížením pomalšie a ticho.
- Lezenie sa začne až po krátkom zatlačení do steny, aby nezačalo omylom. Displej ukáže výzvu len mechu, ktorý to vie.
- Ruky držia stenu: strieľať sa dá len zbraňami v trupe a hlave. Bez ruky sa liezť nedá.

Návrh animácie:
- Trup sa pritlačí k stene, ruky sa striedavo naťahujú hore a nohy sa zapierajú, v rytme skutočného pohybu.
- Každý záber má zvuk a odletí pri ňom prach alebo iskry. Kabína sa pri ňom trhne.
- Pri lezení do strán ruky a nohy prekračujú. Stredný mech lezie trhane, s pauzou po každom zábere.
- Cez hranu sa mech prehupne viditeľným pohybom, bez preskoku.

Dôsledok: v Dust Line rádio radí liezť každému. Text treba prispôsobiť mechu; ťažkým ostáva panel pri bráne, lano a pri pevnosti aj prasknutá stena alebo tvor v piesku.

## 5. Nápad: skok najľahších mechov

Stav: hotové 24. 12. 2026. Rozhodnutie používateľa: dopad na nepriateľa zraňuje podľa výšky pádu, rovnako po skoku aj po lete. Navrhnuté používateľom 23. 12. 2026: stlačenie A je skok, podržanie trysky, ak sú nainštalované. Výšku má navrhnúť agent.

Dnes: A iba zapína trysky. Základný Nightjar žiadne nemá, takže A mu nerobí nič.

Návrh:
- Skáču Nightjar (20 t) a Lynx (30 t). Jackal a ťažšie mechy ostávajú pri tryskách ako dnes.
- Nightjar 7 m, Lynx 5,5 m; vo vzduchu asi 2 a 1,8 s. Nightjar tak vyskočí na kasárne (7 m), kontajnery (6 m) aj búdu (4,5 m), Lynx na kontajnery a búdu.
- Skok zachová smer a rýchlosť. V plnom behu by to bolo asi 77 a 58 m, čo je priveľa, preto ju vo vzduchu plynulo pribrzdiť na asi 25 m/s: najviac asi 50 a 45 m. Treba vyskúšať, či brzdenie nepôsobí zle.
- Kto A drží ďalej, tomu sa po 0,25 s zapnú trysky. Krátke stlačenie palivo nemíňa. Bez trysiek sa pri držaní nestane nič navyše.
- Po dopade mech pokrčí nohy, stratí štvrtinu rýchlosti a ďalší skok ide asi po 0,8 s, aby sa neoplatilo neustále skákať.
- Dopad je hlučný aj pri plížení. Kto dopadne na nepriateľa, zasiahne ho ako dnes pri tryskách (`stomp`), ale sila sa zníži podľa hmotnosti.
- Skok k stene plynulo prejde do lezenia (hlásenie 4), začne sa teda o 5 až 7 m vyššie. Zo steny A mecha odrazí, aj bez trysiek.
- Múr pevnosti (17 m) sa preskočiť nedá, plíženie, lezenie a lano tak nestrácajú zmysel.
- Animácia: pokrčenie pred odrazom, nohy pri tele, pruženie po dopade. Odraz sa nesmie oneskoriť o viac než 0,1 s.
- Najprv skáče len hráč. Nepriatelia až potom, keď sa skok osvedčí; je to oblasť agenta pre inteligenciu.
- V aréne na Mesiaci vyjde skok pri rovnakom odraze asi 2,5-krát vyšší.

## 6. Plíženie: nepriateľ nereaguje na výbuch priamo pred sebou

Stav: hotové 24. 12. 2026. Rádiom sa stráže ozvú až po 13 s, nie po 4 s z návrhu, aby odstreľovač stihol nabiť. Číselné hodnoty sú v `ALERT` v `src/sim/alert.ts`. Hlásené 23. 12. 2026: zničený Troop carrier priamo pred nepriateľským mechom, mech nič.

Overené simuláciou v Dust Line (Lynx v základni Motor pool, Condor stojí mimo jeho dohľadu, vozidlo zničené pred Lynxom, sledované 40 s):

| Výbuch od mecha | Najväčší pohyb mecha | Poplach |
| --- | --- | --- |
| 14 až 20 m | 0 až 1 m | nie |
| 27 m | 7 m | nie |
| 40 m | asi 30 m | nie |
| 80 m | asi 70 až 80 m | nie |

Príčina (`src/sim/ai.ts`, `src/sim/battle.ts`):
- Výbuch vyvolá podozrenie a hľadanie na 16 s. Strážca však hľadá len samotné miesto výbuchu: ak je k nemu bližšie než 22 m, ostane stáť, a do 30 m sa ani neotočí, len ďalej prechádza pohľadom ako predtým. Čím bližšie výbuch, tým slabšia reakcia.
- Smer, z ktorého prišla strela, svedok nezistí. Ten sa dozvie len zasiahnutý stroj a kto počul výstrel (laser do 170 m).
- V misiách so strážami si nepriatelia nič nepovedia: `call` v `tactics.ts` vtedy hneď skončí.
- Po 16 s sa strážca vráti k pôvodnej činnosti a vrak vedľa seba ignoruje.
- Dohľad je krátky: stojaceho Condora vidí tento Lynx spredu asi do 145 m, zozadu asi do 58 m.

Návrh:
- Kto vidí zničenie spolubojovníka alebo je do 60 m, hneď sa strhne: otočí sa k výbuchu a potom približne tam, odkiaľ strela prišla.
- Potom sa kryje alebo prehľadáva okolie tým smerom, nestojí na mieste. Trvá to asi 45 s a dovtedy vidí ďalej.
- Svedok po asi 4 s varuje cez rádio ostatných do 200 m. Kto ho dovtedy zničí, varovaniu zabráni.
- Kto nájde vrak, začne tiež hľadať.
- Celý poplach ostáva až vtedy, keď hráča naozaj uvidia, aby bonus za kódy bez poplachu ostal dosiahnuteľný. Tiché zničenie bez svedkov ostane tiché.
- Nad strojom sa ukáže, či si niečo všimol, hľadá, alebo hráča vidí.
- Do testov pribudne táto situácia. Silent Valley treba znova prehrať, lebo bude ťažšia.

Patrí do oblasti agenta pre inteligenciu jednotiek (`ai.ts`, `tactics.ts`, `stealth.ts`), treba určiť, kto to spraví.

## 7. Nepriateľská pechota je bezvýznamná

Stav: hotové 24. 12. 2026. Rozhodnutie používateľa: pechota vidí podľa tých istých pravidiel ako stroje (krytie, maskovanie, hluk), nie na pevnú vzdialenosť. Mieri po jednej čate naraz a do ľahkých mechov trafí slabšie. Plameňomet páli celý kužeľ. Hlásené 23. 12. 2026, všeobecne pre všetky misie: chvíľu utekajú, občas vystrelia raketu so zanedbateľnou škodou, sú len na zbieranie.

Zmerané na Normal: Condor stojí 60 s a nebráni sa, v okolí je len pechota (priemer 3 behov).

| Misia | Čaty (po 8) | Vzdialenosť | Strata z celkovej výdrže |
| --- | --- | --- | --- |
| Timberline | 1 | 100 m | 2,2 % |
| Timberline | 4 | 40 m | 8,6 % |
| Dust Line | 1 | 100 m | 0,8 % |
| Dust Line | 4 | 40 m | 3,3 % |
| obe, stráže bez poplachu | 1 aj 4 | 40 aj 100 m | 0 % |

Príčina (`src/sim/infantry.ts`):
- V misiách so strážami pechota hráča sama nikdy nezbadá. Strieľa, až keď ho uvidí nejaký stroj alebo beží poplach, a nikomu nič nehlási.
- Raketa má poškodenie 5, na Normal po násobení 2, v Dust Line 0,76. Vystrelí ju jeden vojak z čaty raz za 7 až 14 s, mieri nepresne a do 22 m od mecha vôbec. Pušky robia mechu štvrtinu už aj tak malej škody.
- Po zásahu v blízkosti alebo pri mechu do 17 m čata beží 3,5 s rovno preč, nie za kryt, a vtedy nestrieľa.

Návrh, v tomto poradí:
1. Oči: pechota hráča vidí (spredu asi do 120 m podľa toho, ako je mech nápadný) a po 4 s ho hlási rádiom, rovnako ako svedok v hlásení 6.
2. Zuby: dvaja raketometčíci v čate, strieľajú spolu, mieria na nohy a poškodené časti. Pred výstrelom je asi sekundu vidieť zameranie, aby sa dalo uhnúť alebo vystreliť skôr. Cieľ: jedna čata, ktorú hráč nechá na pokoji, vezme na Normal asi 8 až 10 % výdrže za minútu, a `ease` misie ju neoslabí tak silno ako dnes.
3. Hlava: beží za najbližší kryt (budova, skala, stromy), rozptýli sa a strieľa odtiaľ. Pred mechom ustupuje, neuteká naslepo.
4. Neskôr ženisti: kto pri nich stojí blízko, tomu položia nálož k nohe. Opravujú veže a kladú míny. Mali by sa dať rozoznať na pohľad.

Pechota ostane krehká: výbušné zbrane, plameň a prejdenie ju zabijú ako dnes. Riziká: misie s mnohými čatami budú citeľne ťažšie, treba znova prejsť testy `win-*`; hľadanie krytu treba rozložiť v čase, aby neklesli fps.

## 8. Maskovanie nepriateľa: je dosť vidieť a zameranie na ňom ostane

Stav: hotové 24. 12. 2026 podľa návrhu. Hlásené 23. 12. 2026.

Príčina, zistená čítaním kódu:
- Zameranie je chyba, maskovanie nepriateľa je dorobené len napoly. `Contacts.notice` (`src/sim/contacts.ts`) naň vôbec nepozerá: hráč zamaskovaný stroj „vidí“ do 750 m ako každý iný. Preto ostane cieľom, na mape aj označený, mieridlo sa k nemu priťahuje (`aimPlayer`) a samo ho vyberie. Zruší sa iba zameranie riadených striel (`updateLock`). Naopak nepriatelia maskovaného hráča strácajú: vidia ho až od 14 do 45 m (`cloakReach`).
- Viditeľnosť je nastavenie. Zamaskovaný model je jednofarebne modrastý s krytím 13 % (`ghost` v `src/gfx/UnitModel.ts`). Diely sa cez seba sčítavajú, takže stred stroja je výraznejší, a na piesku modrá farba vystupuje.
- Stopovač (`Hunter`, Nightjar) je v Dust Line a High Water. Maskuje sa, keď je od cieľa ďalej než 130 m, a odkryje sa pod 75 m (`foes.ts`) alebo výstrelom.

Návrh, rovnaké pravidlá pre obe strany:
- Zapnutím maskovania hráč cieľ stratí, ak je ďalej než `cloakReach`. Na mape ostane posledné známe miesto a do 8 s zmizne.
- Mieridlo sa k zamaskovanému nepriťahuje a samo ho nevyberie. Strela, ktorá ho trafí, zraní ho ako dnes a na asi 2 s ho odkryje.
- Vzhľad: priehľadný obrys, ktorý láme obraz za sebou, bez modrej farby. Keď stojí, takmer ho nevidno; pri behu sa chveje a dvíha prach.
- Protiopatrenia, aby to nebolo nespravodlivé: skenovanie ho odhalí, kým trvá, termovízia ukáže slabú siluetu, kroky ho prezradia zvukom a prachom, voda, dym a oheň ho zviditeľnia.
- Pred útokom sa odkryje a je ho počuť, aby hráč stihol zareagovať.

Riziko: lámanie obrazu môže na iPhone stáť výkon. Náhradou je oveľa slabší obrys vo farbe okolia. Vzhľad patrí do oblasti grafiky (`src/gfx`).

## 9. Hráč sa stráca v tom, čo má robiť: denník misie pri mape

Stav: hotové 24. 12. 2026 podľa návrhu (`src/sim/journal.ts`, `src/ui/MissionLog.ts`). Hlásené 23. 12. 2026. Želanie používateľa: menu spolu s mapou, v ňom ciele a prejdené body s poznámkami, ku ktorým sa dá vrátiť.

Príčina (`src/ui/Hud.ts`): správa z rádia zmizne po 6,5 s bez ohľadu na dĺžku a zobrazujú sa najviac dve naraz. V Dust Line má najdlhšia 41 slov a kým sa celá vypíše, časť času je preč. Nikde sa neukladá. Mapa (podržať View) hru zastaví a ukáže ciele, ale len ich krátke názvy.

Návrh:
- Obrazovka mapy sa rozšíri o denník: mapa vpravo, vľavo etapy misie. Hra pri nej stojí ako dnes.
- Každá etapa má stav (hotová, práve teraz, zmeškaná), celé znenie rozkazu, krátku poznámku „ako na to“ a po skončení výsledok: čas, čo hráč získal, čo sa nepodarilo. Budúce etapy ukážu iba číslo.
- D-pad hore a dole vyberá etapu a jej miesto sa zvýrazní na mape. LB a RB prepínajú záložky: ciele a všetky správy z rádia s časom.
- Správa v hre ostane tak dlho, ako sa číta: aspoň 6,5 s, najdlhšie asi 16 s.
- Pod aktuálnym cieľom je v hre stále jedna krátka veta, čo konkrétne spraviť, napríklad `Get within 80 m, then D-PAD ← sends the team`.
- Denník sa dá otvoriť aj z pauzy a po skončení misie.
- Poznámky treba napísať pre každú etapu dlhých misií, najprv pre Dust Line. Rieši to aj veľkú časť hlásenia 3.

## 10. Mierenie: viac zručnosti, menej automatiky, rušenie zamerania

Stav: zatiaľ sa nerobí. Používateľ 24. 12. 2026 ani jedno riešenie neprijal (predstihový terč by mierenie zjednodušil priveľa, kruh rozptylu by pri toľkých zbraniach prekážal) a prikláňa sa k tomu nechať ho tak; istý si nie je. Podnet používateľa z 23. 12. 2026, nadväzuje na hlásenie 8. Zásahy častí tela a zásah do hlavy ako takmer isté vyradenie musia ostať.

Dnes (`aimPlayer`, `hitSection`, `fire` v `src/sim`):
- S pomocou pri mierení (predvolená je `Gentle`) strela nejde tam, kam ukazuje mieridlo. Stačí byť blízko stroja a hra namieri do stredu jeho trupu aj s presným predstihom na pohyb. Časť tela si tak hráč mimo režimu odstreľovača nevyberie.
- Zásah hlavy mimo režimu odstreľovača je náhoda: 35 %, aj keď strela na hlavu naozaj ide. V režime odstreľovača je presný.
- Chôdza, otáčanie, skok ani teplo presnosť hráča nezhoršujú. Nepriatelia pritom podľa vzdialenosti a pohybu minú viac.
- Rušička predĺži len zameranie riadených striel. Na mieridlo hráča nemá vplyv.

Zásada návrhu: o zásahu rozhoduje mierenie a viditeľný stav stroja, nie skrytá kocka.

Návrh:
1. `Gentle` iba spomalí a jemne pritiahne mieridlo, strela však letí presne tam, kam ukazuje. `Strong` môže ostať ako dnes pre toho, kto chce pomoc.
2. Pri pohybujúcom sa cieli ukáže displej značku predstihu pre vybranú zbraň. Hráč do nej musí namieriť sám.
3. Hlava a ostatné časti sa počítajú podľa skutočného miesta zásahu, bez 35 % náhody. Bez priblíženia je ťažké ich trafiť samo osebe.
4. Kruh rozptylu okolo mieridla: v stoji a v podrepe úzky, pri behu, otáčaní, skoku, po ťažkom zásahu a pri prehriatí širší. Strela dopadne vždy dovnútra kruhu.
5. Rušenie: maskovanie preruší zameranie aj pomoc (hlásenie 8), rušička na nepriateľovi vypne značku predstihu a spomalí zameranie, dym oboje preruší. To isté platí pre hráčovu výbavu voči nepriateľom.
6. Štatistika ako informácia: pri cieli môže svietiť, koľko z kruhu rozptylu cieľ zakrýva. Vo výsledku misie presnosť zbraní a zásahy podľa častí tela.
7. Až neskôr zvážiť: laser rozloží škodu na krátky čas, takže ho treba na cieli udržať.

Riziko: na ovládači bez pomoci môže byť pohyblivý nepriateľ príliš ťažký. Preto body 1 a 2 patria spolu a najprv ich treba vyskúšať na strelnici. Potom treba nanovo vyvážiť obtiažnosť.

## 11. Zasiahnuté veže a stroje hráča nezačnú vidieť

Stav: hotové 24. 12. 2026 spolu s hlásením 6. Búrka a hlboká voda skryjú stroje aj pred mieridlom hráča. Hlásené 23. 12. 2026: ani opakované zásahy medzi oči z relatívne malej vzdialenosti, hoci sa stroj pozerá priamo na hráča. Rieši sa spolu s hlásením 6.

Overené simuláciou v Dust Line bez búrky: Condor stojí s výhľadom na cieľ, ktorý je otočený k nemu, a každé 4 s ho zasiahne veľkým laserom, spolu 30 s.

| Cieľ | Condor bez plíženia | Condor pri plížení |
| --- | --- | --- |
| Veža na múre základne | do 250 m hneď, od 300 m nikdy | od 250 m nikdy |
| Veža na bašte pevnosti | do 300 m hneď, 400 m nikdy | od 300 m nikdy |
| Veža na zemi (radar) | do 300 m hneď, 400 m po 8,5 s | od 250 m nikdy |
| Tank | do 300 m hneď, 400 m po 24,5 s | do 200 m hneď, 400 m nikdy |

Do 200 m s voľným výhľadom sa hlásená chyba nezopakovala, výnimkou boli miesta, kde strážcovi výhľad na Condora čiastočne kryl terén alebo budova: vtedy ho nevidel ani pri zásahoch.

Príčina (`provoke` v `src/sim/battle.ts`, `watch` v `src/sim/ai.ts`):
- Zásah zvýši podozrenie najviac na 0,9, na odhalenie treba 1. Zvyšok musí strážca sám uvidieť. Mimo jeho dohľadu preto nepomôže ani desiaty zásah.
- Veža sa nemôže priblížiť, takže od istej vzdialenosti je bezbranný terč.
- Hráč dostrelí aj trafí ďalej, než strážca vidí. V priblížení 4× a 8× pritom 300 m pôsobí blízko.
- V búrke (v Dust Line od druhej etapy) nikto nevidí ďalej než 130 m, hráč však cez ňu strieľa bez obmedzenia. Vyčítané z kódu, v simulácii neskúšané.

Návrh:
- Zásah hlučnou zbraňou prezradí smer hneď. Zasiahnutý sa otočí a začne tam strieľať nepresne, aj keď hráča ešte nevidí.
- Druhý zásah z približne rovnakého miesta hráča odhalí, ak je v dostrele a nič mu nestojí v ceste.
- Tichá zbraň prezradí po prvom zásahu len približný smer. Kto sa po výstrele presunie, ostane skrytý.
- Veža, ktorá na hráča nedostrelí, privolá pomoc. Pohyblivý stroj sa stiahne za kryt.
- V búrke platí obmedzený výhľad aj pre mieridlo hráča.

## 12. Režim odstreľovača: sledovanie sa po vypnutí a zapnutí nechytí

Stav: hotové 24. 12. 2026. Hlásené 23. 12. 2026.

Overené simuláciou na cieľ vo vzdialenosti 300 m: po opätovnom zapnutí (R3) sa sledovanie chytí, len keď mieridlo leží priamo na tele stroja, teda s odchýlkou asi do 0,5°. Pri 1° a viac sa nechytí ani po 2 s, hoci je stroj zameraný ako cieľ. Displej pritom ukazuje `AUTO FOLLOW`.

Príčina: `hold` v `src/sim/battle.ts` berie iba stroj pod mieridlom, zameraný cieľ si nevšíma. Rovnako sa sledovanie stratí, keď cieľ na okamih zakryje strom alebo dym, a samo sa neobnoví.

Návrh:
- Po zapnutí sa chytí stroj pod mieridlom, inak zameraný cieľ, ak je do asi 6° od stredu a je naň výhľad. Mieridlo k nemu plynulo prejde.
- Po krátkom zakrytí, do 2 s, sa sledovanie obnoví samo.
- Displej rozlíši `FOLLOWING` a `NO TARGET TO FOLLOW`.
- Zamaskovaný cieľ sa sledovať nedá (hlásenie 8).

## 13. Dopady laserov a projektilov sú slabé na pohľad

Stav: hotové 24. 12. 2026 na pohľad (`src/gfx/Marks.ts`, `ricochet` a `spray` v `Effects.ts`). Zvuky dopadu dostali malé doplnky (syčanie po laseri, tlmený dopad guliek na zem). Otázka používateľa z 23. 12. 2026: či by lasery nemali mať pri dopade aspoň malú explóziu a či ju má niečo okrem rakiet.

Dnes (`hit` v `src/gfx/Effects.ts`):
- Výbuch pri dopade majú rakety, kanóny, gaussove a odstreľovacie zbrane, mínomet, Bunker buster, torpédo, kladivo a Rail lance.
- Lasery majú len iskry, malý záblesk, dva plamienky na 0,28 s a dym. Veľkosť závisí od triedy zbrane, nie od poškodenia. Particle cannon má modrý záblesk bez výbuchu.
- Guľomety a Scatter cannon majú iskry alebo prach.
- Stroje v okolí zraňuje iba mínomet (13 m), Bunker buster (9 m), torpédo (8 m) a strelivo Cluster (12 m). Ostatné výbuchy sú len na pohľad, na vojakov však pôsobia aj ony.
- Po strelách neostávajú na zemi, budovách ani strojoch žiadne stopy.

Návrh, iba vzhľad a zvuk, bez zmeny poškodenia:
- Laser: biely roztavený bod, sprška žeravých kvapiek a malý výbuch pary. Sila rastie s poškodením, malý laser ostane nenápadný.
- Žeravá stopa po laseri, ktorá asi 3 s chladne, a krátery alebo sadze po kanónoch a raketách. Spolu najviac asi 60 stôp, najstaršie miznú.
- Guľomety: odrazené strely od pancierov a rad obláčikov prachu na zemi. Ťažký kanón: väčší výbuch a zem, ktorá odletí.
- Gauss a odstreľovacia zbraň: namiesto ohnivej gule prieraz s dlhou sprškou úlomkov.
- Výkon treba zmerať na iPhone. Patrí do oblasti grafiky (`src/gfx`).

## 14. Letecký útok na budovy, míny na streche

Stav: hotové 24. 12. 2026. Rozhodnutie používateľa: míny na strechách ostávajú, išlo o to, že sa v ponuke plietli s náletom; teraz má každá podpora svoj piktogram. Hlásené 23. 12. 2026.

Overené simuláciou, celý útok (8 bômb) priamo cez budovu:

| Budova | Škoda / výdrž |
| --- | --- |
| Fuel tank | 44 / 45 |
| Barracks | 44 / 50 pozdĺž, 0 naprieč |
| Hangar | 44 / 130 |
| Bunker (budova) | 88 / 260 pozdĺž, 44 naprieč |
| Blast door | 44 / 240 pozdĺž, 0 naprieč |
| Keep | 88 / 620 |
| Rampart | 88 / 1400 pozdĺž, 0 naprieč |

Príčina (`stepSupport`, `impact`, `blast` v `src/sim/battle.ts`):
- Bomba zraní len budovu, na ktorú priamo dopadne, za 22 bodov. Tlaková vlna (17 m) pôsobí iba na stroje, vojakov a stromy. Bomby sú od seba 13 m, takže na budovu dopadnú jedna až štyri, niekedy žiadna. To isté platí pre barrage, len s 9 bodmi.
- Míny sa kladú na najvyšší povrch v danom bode, teda aj na strechu. Vybuchnú, len keď je nepriateľ výškovo do 4 m, takže stroj pod budovou ich nespustí. Na hangári ostalo na streche všetkých 9 z 9, na kasárňach 3.

Návrh:
- Bomby majú proti budovám päťnásobnú silu a tlaková vlna zraní aj budovy vedľa. Jeden dobre umiestnený útok zničí sklad paliva, kasárne, hangár alebo bránu a hlavnej budove vezme asi polovicu. Hrubé múry a bašty vydržia, na ne je strelivo Breaching a Bunker buster.
- Barrage slabšie, asi trojnásobok.
- Zničený sklad paliva poškodí stroje okolo.
- Pohľad zhora zvýrazní nepriateľské budovy v dosahu útoku a ukáže, či ich zničí.
- Mína, ktorá by padla na strechu, dopadne na zem vedľa steny. Na mostoch, po ktorých sa chodí, ostáva. Pohľad zhora ukáže skutočné miesta dopadu.

## 15. Míny: odpálenie strelou, hluk pre plíženie, mínové polia nepriateľa

Stav: hotové 24. 12. 2026. Rozhodnutie používateľa: nepriateľské míny sa na mapu nezapisujú, ani po skene; vidno ich len očami zblízka alebo cez zameriavač. Polia sú v Dust Line, Silent Valley a na strelnici. Želanie používateľa z 23. 12. 2026: odpáliť míny laserom, na vyčistenie cesty aj ako zdroj hluku, a míny aj pre nepriateľov.

Dnes (`stepSupport`, `impact`, `blast`, `provoke` v `src/sim/battle.ts`):
- Mínu odpáli len nepriateľ, ktorý na ňu stúpi. Priamy zásah laserom ani mínometom ju nechá ležať (overené simuláciou).
- Nepriatelia nemajú žiadne míny. Zoznam `mines` nepozná vlastníka a hráč mínu spustiť nemôže.
- Výbuch míny nerobí hluk: Lynx 40 m od neho si nič nevšimol (overené simuláciou).
- Zasiahnutý stroj sa naopak dozvie presné miesto hráča, aj keď je hráč 746 m ďaleko, lebo mína sa počíta ako jeho strela (podozrenie overené simuláciou, miesto vyčítané z `provoke`). Pre plíženie je to chyba.

Návrh:
1. Mínu odpáli každá strela, ktorá dopadne do 1,5 m od nej, a výbuch bômb, rakiet a mínometu v celom svojom dosahu. Laser tak čistí po jednej, výbušniny celé pole naraz.
2. Jedna mína neodpáli ďalšie v poli. Rozostupy sú 8,7 až 10,3 m a tlaková vlna 11 m, takže reťazová reakcia by celé pole zničila jednou strelou.
3. Výbuch zraní každého v okolí vrátane toho, kto mínu položil.
4. Výbuch počuť do 350 m. Strážcovia idú k míne, nie k hráčovi, a ani zasiahnutý stroj sa nedozvie, kde hráč je.
5. Výstrel ostáva počuteľný ako dnes: laser do 170 m od hráča, Sniper rifle do 70 m. Odpáliť mínu nepozorovane sa teda dá len z diaľky alebo tichou zbraňou.
6. Druhý výbuch na tom istom mieste do 3 minút strážcov priláka slabšie, aby sa nedali vodiť donekonečna.
7. Polia nepriateľa sú súčasťou misie, nevyprší im čas a ležia na cestách a v úzkych miestach. Vždy existuje obchádzka alebo spôsob, ako ich vyčistiť. Vlastné stroje ich obchádzajú a nespustia, výbuch vedľa nich ich však zraní.
8. Hráč ich musí vedieť zbadať: slabé blikanie do 60 m, v priblížení a termovízii do 250 m, Scan ich zapíše do mapy. Prvé pole v misii ohlási rádio.
9. Škoda mín nepriateľa sa nesmie násobiť silou nepriateľa v misii. V Dust Line na Normal by z 30 bodov ostalo asi 4,6. Mína má zraniť hlavne nohy.
10. Neskôr: nepriateľ, ktorý hráčove míny uvidí, ich odstrelí alebo obíde.

Súvislosti: míny na streche (hlásenie 14) opraviť zároveň. Body 4 a 6 majú zmysel až s hlásením 6, dnes strážcovia zabudnú po 16 s. Body 7 a 10 zasahujú do `src/sim/ai.ts`, ktorú má na starosti iný agent. `Effects.mines` kreslí najviac 48 mín a návnad spolu, limit treba zvýšiť.

## 16. Zostrelené drony sa točia na zemi

Stav: hotové 24. 12. 2026. Hlásené 23. 12. 2026 po dohratí misie.

Príčina (`updateVehicle` v `src/gfx/UnitModel.ts`): vrak lietadla sa otáča podľa času od zničenia a nič ho nezastaví pri dopade. Točí sa až do zmiznutia po 45 s a s ním aj rotor. Rovnako vrtuľníky.

Návrh: otáčanie a rotor sa zastavia pri dopade, vrak ostane ležať naklonený, pri dopade iskry a prach. Malá oprava v oblasti grafiky.

## 17. V kabíne nevidno, čo je na D-pade

Stav: hotové 25. 12. 2026, čaká na skúšku na iPhone. Písmo do 11,5 bodu (koľko dovolí obrazovka), pred dlhým stlačením slovo `HOLD`, menšia postava mecha. Hlásené 25. 12. 2026, pri hraní prvej misie na Verdigrise. Nová kabína sa inak páči a používateľovi to podľa jeho slov až tak neprekáža.

Zistené na snímkach Dead Air zo všetkých piatich kabín (874 × 402 bodov): zoznam sa na pravej obrazovke kreslí v každej. Písmo má však najviac 9 bodov (`directions` v `src/ui/Hud.ts`), obrazovka je dole pri okraji a otočená. Dlhé stlačenie označuje len krátka čiarka pred názvom, ktorú nič nevysvetľuje.

Neoverené: ktorý mech to bol a či nemá používateľ v nastaveniach vypnuté `D-pad help`. Vtedy zoznam chýba celý.

Návrh:
- Písmo aspoň 11 bodov. Miesto sa získa zmenšením postavy mecha, ktorá pri zapnutej pomoci zaberá asi tretinu obrazovky.
- Pri dlhom stlačení namiesto čiarky slovo `HOLD`.
- Riešiť spolu s hlásením 18, lebo to zmení, čo na D-pade je.

## 18. Zariadenia sú raz na Y, raz na D-pade, raz na oboch

Stav: hotové 25. 12. 2026, čaká na skúšku na iPhone. Priraďuje sa v otvorenom kruhu: D-pad ↓ alebo Y nástroj položí na to tlačidlo, A ho hneď použije. Lano je natrvalo na podržaní D-pad ↓, delostrelectvo Condora na podržaní D-pad →. Pustiť RB bez stlačenia nič nemení. Pravidlá sú v `src/sim/tools.ts` (`assign`, `slotsOf`), uložené v `Save.slots` pre každého mecha. Hlásené 25. 12. 2026: to, čo sa vyberie cez RB, sa niekedy objaví na podržanom Y aj na D-pade, inokedy len na jednom z nich, a hráč nevie prečo.

Príčina: nie je to náhodné, ale platia naraz štyri pravidlá a hra ich nikde nevysvetlí.

| Výber v kruhu (RB) | D-pad ↓ krátko | D-pad ↓ podržať | Y podržať |
| --- | --- | --- | --- |
| zariadenie (štít, maskovanie, opravy, pulz, návnada, dym) | to isté | prvá podpora v poradí | to isté |
| plíženie, svetlomet, lano, strelivo | to isté | prvá podpora v poradí | prvé zariadenie v poradí |
| letecký útok, míny | to isté | prvá podpora, teda niekedy to isté | prvé zariadenie v poradí |

- Y riadi `quick` v `src/sim/battle.ts`: vezme vybraný nástroj, ak je to zariadenie, inak prvé nainštalované. Výber preto raz zmení obe tlačidlá a raz len D-pad.
- Podržaný D-pad ↓ berie vždy prvú podporu (`supportsOf(...)[0]` v `src/main.ts`), nech je vybraté čokoľvek.
- Condor má navyše `BARRAGE` na podržanom D-pade → aj v kruhu (`shells` v `toolsOf`), so spoločným nabíjaním.
- Keď sady zbraní prepína Y namiesto RB, kruh je na podržanom Y a rýchle zariadenie na X, ale len pri otvorenom kruhu.
- Kruh ukazuje iba `USE IT WITH D-PAD ↓`, o Y nehovorí. Y je na obrazovke zbraní, D-pad na inej.
- Na D-pade ↑ (označenie, scan) sa zo zariadení neobjaví nič.

Želanie používateľa z 25. 12. 2026: tlačidlá si priradí sám. Kým drží otvorený kruh, ukáže na vec a stlačí tlačidlo, na ktorom ju chce mať (D-pad alebo Y). Niektoré veci ostanú pevné, ako príklad uviedol scan a lano. O ostatných ešte rozhodnuté nie je.

Podklad na to rozhodnutie, návrh agenta:

| Miesto | Čo tam je | Pevné? |
| --- | --- | --- |
| D-pad ↑ | označenie, podržať scan | áno |
| D-pad → | svetlice, podržať špeciálna funkcia mecha | áno |
| D-pad ← | velenie alebo tím, podržať chladenie | áno |
| D-pad ↓ podržať | lano | áno |
| D-pad ↓ krátko | čo si hráč priradí, na začiatku plíženie | nie |
| Y podržať | čo si hráč priradí, na začiatku prvé zariadenie | nie |

- Priradiť sa dá plíženie, svetlomet, strelivo, podpora a zariadenia. Keďže každé voľné tlačidlo má len jedno voľné miesto, v kruhu stačí stlačiť ↓ alebo Y a netreba rozlišovať krátke a dlhé stlačenie.
- Čo priradené nie je, použije sa rovno z kruhu: ukázať a stlačiť A. Pustenie RB bez stlačenia nezmení nič.
- Tá istá vec nemôže byť na oboch miestach; priradenie na druhé ju z prvého presunie.
- Priradenie si hra pamätá pre každý mech a kruh pri veci ukáže, na ktorom tlačidle je.
- Otvorené: keď sady zbraní prepína Y, je na podržanom Y samotný kruh a ostane len jedno voľné miesto.

Pôvodný návrh agenta, používateľ dal prednosť priraďovaniu: jedna vec na jednom mieste.
- V kruhu sa vyberá a D-pad ↓ vybrané použije. Nič iné výber nemení.
- Podržané Y a podržaný D-pad ↓ prestanú zariadenia a podporu spúšťať a ostanú voľné.
- `BARRAGE` ostane len na D-pade →, kde má špeciálnu funkciu každý mech.
- Rovnako to bude platiť, aj keď sady prepína Y.

Cena: štít či opravy už nebudú na jedno tlačidlo, kým je vybrané niečo iné. Čas pri otvorenom kruhu beží na pätinu, takže strata je malá.

Druhá možnosť: Y podržať bude vždy zariadenie z prvého miesta v dielni, natrvalo a s nápisom `Y` pri tom mieste, a v kruhu nebude. Zachová rýchly štít, ale treba si pamätať dve miesta.

## 19. Shock pulse akoby nič nerobil

Stav: hotové 25. 12. 2026, čaká na skúšku na iPhone. Vlna siaha do skutočného dosahu, vypnuté stroje zhasnú, iskria a majú nad sebou `SHUT DOWN`, správa povie, koľko ich bolo, alebo že nikto nebol do 95 m. Trvanie sa nemenilo. Hlásené 25. 12. 2026: po použití sa na autách okolo hráča nič nestalo.

Overené simuláciou (nepriateľ 60 m od Condora): pulz zasiahne všetky typy a vypne ich, ale nakrátko a skoro neviditeľne.

| | Vypnuté | Zastaví |
| --- | --- | --- |
| vozidlá, vrtuľník, veže | 3,7 s | po 0,6 až 1,5 s |
| mechy | 4,1 až 4,8 s | do 0,8 s |

Dve Scout car, tank a Missile carrier ubrali hráčovi za 8 s 26 % stavu bez pulzu a 18 % s pulzom.

Príčina:
- Vypnutie je naplnené teplo (`shock` a `cool` v `src/sim/battle.ts`), trvá teda, kým stroj vychladne. Dĺžku pre pulz nikto neurčil.
- Vozidlo to na sebe neukáže: skrčenie vypnutého stroja (`slump`) má v `src/gfx/UnitModel.ts` len mech. Pri vozidle vyletí jeden obláčik dymu.
- `SHUT DOWN` je len na obrazovke vybraného cieľa.
- Pulz označí za ostražitých aj stroje, ktoré o hráčovi nevedeli.
- Dosah je 95 m a nikde sa neukazuje. Pechotu nezasiahne.

Neoverené: či sa v tej chvíli pulz naozaj spustil. Podržané Y mohlo podľa hlásenia 18 použiť iné zariadenie, alebo boli autá ďalej než 95 m.

Návrh:
- Vozidlá, vrtuľníky a veže vypne na 8 s, mechy na 5 s. Overiť, či to neoslabí ťažké misie, pulz majú aj piloti v čate.
- Po celý čas na vypnutom stroji iskry a výboje, zhasnuté svetlá, sklonená hlaveň.
- Značka `SHUT DOWN` nad každým zasiahnutým strojom, nielen nad vybraným.
- Po použití správa, koľko strojov vypol, alebo že v dosahu nikto nebol.
- Vlna sa rozbehne presne po skutočný dosah.

## 20. Hra nevysvetlí, čo robí Searchlight tower

Stav: hotové 25. 12. 2026, čaká na skúšku na iPhone. Nápis, veta v rádiu pri prvej veži a strhnutie lanom; svetlo zhasne, len čo sa veža nakloní. Stožiar vedenia a strážna veža ostali bez lana, lebo by to zľahčilo odpájanie staníc. Hlásené 25. 12. 2026 otázkou, či veža vôbec niečo robí a či súvisí s viditeľnosťou.

Ako to funguje (`src/sim/sweep.ts`, overené simuláciou): kto je vo svetle pol sekundy, uvidí `IN THE LIGHT` a stráže do 210 m idú hľadať na to miesto; strážca vo vzdialenosti 180 m začal po 0,8 s. Bojovať začnú, až keď hráča sami uvidia. Maskovanie pred svetlom chráni, plíženie nie. Pomôže aj prekážka medzi lampou a mechom, zničenie veže (60 bodov) a v Dead Air odpojenie vedenia k jej vysielaču.

Príčina: jediné, čo hráč dostane, je nápis `IN THE LIGHT`. Čo z neho vyplýva a ako sa brániť, nepovie zadanie, rádio ani denník misie.

Návrh:
- Nápis zmeniť na `IN THE LIGHT: GUARDS ARE COMING`.
- Pri prvej veži jedna veta v rádiu: svetlo privolá stráže, veža sa dá zostreliť alebo pripraviť o prúd. Nová hláška patrí do `tests/unrecorded.json`, kým sa nenahrá.
- Platí pre Dead Air aj Three Candles.

Doplnené v ten istý deň: vežu nemožno strhnúť lanom, hoci to hráč čaká.

Príčina: zhodiť sa dajú len budovy zo zoznamu `LOOSE` v `src/sim/hook.ts` (komín, žeriavy, vysielacia a vrtná veža). Stavby z Verdigrisu doň nikto nepridal, svetlomet je pre lano obyčajná stena. Má pritom 46 m na výšku pri šírke 7 m.

Návrh:
- Pridať `sweeper` do `LOOSE`, displej potom ukáže `PULL DOWN`. Hlava so svetlom sa kreslí osobitne (`Machines.ts`), musí padať s vežou a svetlo zhasnúť.
- Rovnako zvážiť stožiar vedenia (`pylon`, 42 × 6 m) a strážnu vežu (`watch`, 19 × 9 m), aby pravidlo platilo pre všetko vysoké a úzke. Pri stožiari najprv overiť, čo jeho pád urobí s úlohou odpojiť vedenia.
- Pád je hlučný a privolá stráže. Dať to na výber ako rýchle, nie tiché riešenie.

## 21. Dead Air: nie je jasné, či ísť ticho alebo nahlas, a na výbere nezáleží

Stav: hotové len čiastočne 25. 12. 2026: zadanie a nápoveda pomenujú obe cesty a čo stoja, po umlčaní relé bez poplachu sa ukáže `NOBODY HEARD`, pri posilách `ALARM: HUNTING PARTY 1/3`. Pripravenosť krátera, hliadky a silnejší nepriatelia by menili náročnosť, tie čakajú na rozhodnutie. Hlásené 25. 12. 2026. Používateľ chodí od stanovišťa k stanovišťu, všetkých zničí, všetko stíchne a ide ďalej. Posily neprichádzajú, žiadnu sankciu necíti a nepriatelia sa dajú zabiť tak ľahko, že mu nerobia problém. Heslo z úvodnej obrazovky sa v misii neprejaví.

Overené simuláciou (Colossus pri stanovišti, všetci do 330 m zničení po danom čase od prvého zbadania):

| | Poplach | Posily |
| --- | --- | --- |
| zničení do 3 s | nie | žiadne |
| zničení po 5 s a neskôr | áno | prvý raz Gunship a Scout car, najviac tri skupiny za misiu |
| relé umlčané, boj 10 aj 25 s | áno | žiadne |

Príčina:
- Poplach vznikne, až keď niekto hráča vidí vyše 5 s (`stepStealth` v `src/sim/battle.ts`). Kto stanovište zničí rýchlejšie, ostane pre hru neviditeľný.
- Zničené stanovište nikomu nechýba. Pozrieť sa idú len po páde stožiara relé, najviac dvaja (`listen` v `src/sim/deadair.ts`).
- Po umlčaní troch relé už posily neprídu vôbec (`hunt` platí len pri `mute.size < 3`), teda pri všetkých piatich napájacích staniciach. Je to zamýšľaná odmena za relé, ale oznámi ju jedna veta v rádiu. Hráč ju nemá s čím porovnať.
- Ticho sa oplatí len pre bonus v prvej etape. Na posledný boj o kráter nemá predošlý postup žiadny vplyv.
- Zadanie misie hlučnú cestu nespomenie a tichú len pri ženistoch.
- Nepriatelia majú na Normal silu 0,4 a misia ju ešte násobí polovicou (`ease: 0.5`), ubližujú teda na 20 %. Nastavené to bolo podľa automatického pilota, človek hrá lepšie. Na akej obtiažnosti používateľ hral, nie je známe.

Odporúčanie: nechať obe cesty, ale každej dať viditeľný následok.
- **Kráter vie o hráčovi.** Každý poplach zvýši pripravenosť krátera o stupeň (0 až 3), aj po umlčaní relé, ak sa odtiaľ niekto stihne ozvať. Vyšší stupeň znamená viac strojov v posledných troch útokoch a kratší čas medzi nimi. Stupeň vidno pri úlohách.
- **Stanovište, ktoré sa neozve, chýba.** Kým funguje relé, stanovištia sa pravidelne hlásia. Po zničení celého stanovišťa príde asi po 90 s hliadka. Umlčané relé tomu zabránia, takže majú citeľný zmysel.
- **Hra povie, ako to dopadlo.** Po vyčistení miesta `NOBODY HEARD` alebo `ALARM: CRATER 1/3` a krátka veta v rádiu.
- **Zadanie pomenuje obe cesty.** Napríklad: ticho trvá dlhšie a kráter bude spať, nahlas je to rýchle, ale budú pripravení.
- **Sila a odolnosť sú dve veci.** `ease` mení len poškodenie, ktoré nepriatelia robia: zvýšiť na asi 0,8. Výdrž je pevná pre všetky misie: Scout car má spolu 8 bodov, tank 23, veľký laser dá jedným zásahom 14. Preto stanovištiam pridať pancier alebo Shield carrier, skôr než počet strojov. Vzorom je Timberline na Hard.

Poradie: najprv následky a hlásenia, až potom sila. Pri slabých nepriateľoch však sankcia nebude citeľná, preto oboje patrí do jednej skúšobnej verzie.

Patrí do oblasti kampane (`deadair.ts`). To isté treba preveriť v ďalších troch misiách na Verdigrise; Three Candles už následok má, poplach tam zrýchľuje hodiny.

## 22. Condor pri stene: raz píše CLIMB, raz nie, a nešplhá

Stav: hotové 25. 12. 2026, čaká na skúšku na iPhone. Ponuky lana znejú `CABLE (HOLD ↓): PULL UP` a podobne a ukážu sa vždy, keď je lano nabité a má čo robiť. Condor pri tlačení do steny dostane `TOO HEAVY TO CLIMB: STEP BACK AND USE THE CABLE`, pri stene, na ktorej hranu nedomieri, `STEP BACK TO USE THE CABLE`. Hlásené 25. 12. 2026 pri stene Bastionu.

Ako to je: `CLIMB` neznamená šplhanie rukami, je to ponuka lana (`offer` v `src/sim/hook.ts`). Rukami lezú len mechy do 50 t (`gripOf` v `src/sim/climb.ts`), Condor má 70 t. Tlačenie do steny mu nerobí nič a hra mu to nepovie.

Ponuka sa ukáže, len keď je v kruhu vybraté lano, je nabité (3,5 s) a stena je do 130 m. Čo sa ukáže, závisí od výšky, na ktorú sa mieri. Overené simuláciou, Condor a Bastion vysoký 27 m:

| Mieri na výšku | Zo 40 m | Z 12 m | Zo 4 m |
| --- | --- | --- | --- |
| do 9 m | nič | nič | nič |
| 11 až 20 m | `HANG` | `HANG` do 14 m, vyššie nedomieri | nedomieri |
| od 21 m | `CLIMB`, hore za 6 s | nedomieri | nedomieri |

Príčina: Condor zdvihne hlavne najviac o 30°, takže zblízka na hornú hranu nedomieri. Čím je bližšie k stene, tým skôr nápis zmizne, hoci hráč čaká opak. Na Bastion treba odstúpiť asi na 25 m.

Návrh:
- Ponuky lana odlíšiť od šplhania: `CABLE ↓: PULL UP` namiesto `CLIMB` a `CABLE ↓: HANG` namiesto `HANG`.
- Keď ťažký mech tlačí do steny: `TOO HEAVY TO CLIMB: USE THE CABLE`.
- Keď je vybraté lano a mech stojí pri stene, na ktorej hranu nedomieri: `STEP BACK FOR THE CABLE`.

## 23. Dead Air: tri počty pri jednej úlohe, ktoré k sebe nesedia

Stav: hotové 25. 12. 2026, čaká na skúšku na iPhone. `3/6` nad značkou zmizlo vo všetkých misiách. V Dead Air je tam názov relé alebo stanice, úloha znie `Cut the power of all five stations`. Ostatné misie názvy nad značkou zatiaľ nemajú (`label` v `Stage`). Hlásené 25. 12. 2026. Nad ďalšou napájacou stanicou svieti žlté `3/6`, vľavo hore je `Cut the power of the three transmitters 4/5`.

Čo čísla znamenajú:
- `3/6` nad značkou: tretia úloha misie zo šiestich (`markers` v `src/ui/Hud.ts`, `step`/`steps`). So stanicami nesúvisí, ale stojí priamo nad jednou z nich, takže vyzerá ako jej poradie. Platí to vo všetkých misiách s etapami.
- `4/5` v zozname: odpojené sú štyri stanice z piatich (`progress` v `src/sim/deadair.ts`).
- „three transmitters“: tri vysielače, ktoré týchto päť staníc napája. Na západný a východný idú po dve stanice, na severný jedna. Zadanie to nikde nevysvetlí.

Návrh:
- Nad značkou namiesto `3/6` názov cieľa, tu napríklad `REACTOR`. Pole `label` na to už je. Poradie úlohy ostane v pásiku nad zoznamom a pri nástupe úlohy (`GOAL 3 OF 6`).
- Text úlohy počíta to isté čo číslo: `Cut the five power stations 4/5`.
- V nápovede vysvetliť vzťah: päť staníc napája tri vysielače, vysielač stíchne, až keď sú odpojené všetky jeho stanice. Prípadne aj stav vysielačov: `WEST OFF, EAST 1 LEFT, NORTH OFF`.
- To isté prejsť v ostatných misiách: číslo pri úlohe má počítať to, čo úloha pomenúva.

Zmena značky patrí do HUD, text úlohy do oblasti kampane.

## 24. Tím na palube stále opravuje, hra je potom príliš ľahká

Stav: hotové len čiastočne 25. 12. 2026: pri tíme vidno, že opravuje a koľko materiálu ostáva, a hra povie, keď dôjde. Množstvo opráv sa nemenilo, lebo je to náročnosť. Hlásené 25. 12. 2026 v Dead Air. Podľa používateľa sú misie samy osebe dosť jednoduché a priebežné opravy im berú zvyšok náročnosti.

Čo v tejto misii vracia pancier, spolu ho má Condor so základnou výbavou 375 bodov:

| Zdroj | Koľko | Kedy |
| --- | --- | --- |
| tím na palube (`tend` v `src/sim/crew.ts`) | 2,2 bodu za sekundu, spolu 170 | po 1,5 s státia, aj počas boja |
| koniec úlohy (`mend: 0.3`) | 30 % každej časti, päťkrát | sám od seba |
| dva opravárenské panely | po 120 bodov | pri paneli, raz |

- Tím sám vráti 45 % panciera Condoru, zmerané asi za 80 s státia. Potom mu materiál dôjde a neopravuje, hra to však nepovie.
- Opravy po úlohách dajú spolu až 150 % panciera, teda oveľa viac než tím. Zhora ich obmedzuje len plný pancier.
- Opravuje sa len pancier. Zničené časti ostanú zničené.
- Tím je v siedmich misiách: Dust Line, High Water, Crucible a všetky štyri na Verdigrise.

Návrh:
- Tím na palube prestane opravovať sám. Oprava bude rozkaz: mech zastaví, tím vystúpi a pracuje vonku, kde ho môžu zasiahnuť. Pod paľbou prestane.
- Materiálu bude menej, asi 90 bodov na misiu, a zvyšok bude vidno pri tíme.
- Oprava po úlohe v Dead Air klesne z 30 % na 10 %, alebo zmizne a ostanú len panely na mape. Bez toho zmena tímu veľa neurobí.
- Na Easy ponechať dnešný stav.

Riziko: slabšie opravy samy urobia misiu dlhšou a opatrnejšou, nie napínavejšou, ak nepriatelia ďalej ubližujú na 20 %. Preto spolu s hlásením 21 a až potom merať, či sa misia dá dohrať. Automatický pilot v testoch státie s tímom využíva (`tests/helpers.ts`).

Patrí do oblasti mechaník (`crew.ts`) a kampane (`mend`).

## 25. Opravárenský panel sa nedá nájsť

Stav: hotové 25. 12. 2026, čaká na skúšku na iPhone. Nová budova `bay` so zeleným krížom vo všetkých štyroch misiách na Verdigrise, značka `REPAIR BAY` so vzdialenosťou na displeji a na mape, správy `REPAIRING` a `REPAIR BAY LOST`. Hlásené 25. 12. 2026 v kráteri v Dead Air, počas útokov. Používateľ v tomto boji prehral a nenájdený panel označil za prvý problém.

Príčina: panel je pult vysoký 4,4 m, 58 m západne od riadiacej veže. Rádio o ňom povie raz, ale displej, mapa ani zoznam úloh ho neukazujú (`panels` v `src/sim/battle.ts` sa v `src/ui` nikde nepoužíva). Druhý taký je v parnej elektrárni. Pult má len 60 bodov výdrže, takže v boji môže padnúť a hra to nepovie.

Návrh:
- Kým panel funguje, zelená značka `REPAIR BAY 58 m` na displeji aj na mape. Po použití alebo zničení zmizne.
- Pri paneli text, že sa mech opravuje, a po zničení `REPAIR BAY LOST`.
- Väčšia a svietiaca stavba, do ktorej sa mech postaví, namiesto malého pultu. Tým by názov zodpovedal tomu, čo hráč hľadá.

Pri znižovaní opráv podľa hlásenia 24 sú viditeľné panely podmienkou.

## 26. Prehra v kráteri znamená celú misiu odznova

Stav: hotové 25. 12. 2026 pre Dead Air, čaká na skúšku na iPhone. Po prehre ponúkne `Go on from the last checkpoint`: od konca relé alebo od začiatku boja o kráter. Kto padol, ostane mŕtvy, pancier je aspoň na 60 %, bonusy ostávajú. Ďalšia misia ho dostane poľom `checkpoint` pri etape a funkciou `resume` (`src/sim/checkpoint.ts`). Na odmene ani na Hard sa nič nemenilo. Vyplynul z prehry v Dead Air 25. 12. 2026, používateľ sa naň nesťažoval. Či bol záverečný útok priťažký, po prvom pokuse posúdiť nevie.

Príčina: uložená hra (`Save` v `src/sim/campaign.ts`) drží len dokončené misie, rozohraná sa neukladá. Po prehre pri piatej úlohe zo šiestich sa začína od pristátia.

Návrh:
- Po prehre ponuka `Try again from here`, ktorá misiu spustí od začiatku poslednej väčšej úlohy. V Dead Air po umlčaní relé a po skopírovaní kódov.
- Netreba ukladať celý stav bitky. Stačí si pamätať, ktorá úloha to bola, a misiu do nej pripraviť: splnené miesta hotové, stráže na nich preč, pancier aspoň na 60 %, plné strelivo.
- Bonusy ostanú tak, ako boli. Na Hard kontrolné body vypnúť alebo znížiť odmenu.

## Zhodnotenie misie, 23. 12. 2026

Verzia 4.0, iPhone, Normal. Dust Line s Nightjarom: výhra za 37:00, 44 strojov, 65 vojakov, stav mecha 85 %. Crucible s Condorom: výhra za 10:21, 23 strojov, 47 vojakov, stav 99 % (medzi etapami sa pancier opravuje).

Čo ostáva: rozsah misie a rôznorodé ciele sa páčia. Páčilo sa aj zneškodnenie nepriateľa cez nohy a dorazenie na zemi.

Presnosť v Dust Line: Sniper rifle 89 %, stredný laser 80 %, malý laser 73 %. Podporuje to hlásenie 10.

Výkon: priemer 40,5 fps, najhoršie 1 % snímok 24,3 fps za 38 minút. Zníženie rozlíšenia na 60 % nepomohlo. Pred touto misiou sa bežná misia na telefóne nemerala.

Nález: škoda mín a leteckého útoku sa počíta, ale vo výsledku misie chýba, lebo ten vypíše len zbrane, z ktorých sa vystrelilo (`weaponReport`, `accuracy` v `src/sim/battle.ts`).

Míny a nohy (overené simuláciou, stojaci stroj, míny tesne pri nohách): Lynx a Jackal spadnú po štyroch, Condor po šiestich, Colossus po ôsmich. Čísla nechať.

### Navrhnuté poradie, čaká na pokyn

1. Samostatne, bez ďalšieho rozhodovania: 1 (tím na palube), 3 (texty o tíme), 12 (sledovanie), 14 (míny na streche), 15 bod 4 (mína prezrádza hráča a nerobí hluk), 16 (drony), chýbajúca škoda mín vo výsledku.
2. Samostatne, pred zverejnením vyskúša používateľ na ovládači: 2, 4 a 5 (lano, šplhanie, skok), 9 (denník misie), 10 (mierenie, najprv strelnica), 13 (dopady), 14 (sila bômb), 15 body 1 až 3 (odpálenie mín).
3. Najprv rozhodnutie používateľa: 6, 7, 8, 11 a polia nepriateľa z 15. Menia obtiažnosť všetkých misií a patria do inteligencie jednotiek.

Pred hlásením 9 zlúčiť `claude/affectionate-franklin-rh24bz` (mení `src/ui/Hud.ts`). `claude/festive-pascal-4iok1x` mení menu a pridáva do Dust Line čatu troch pilotov, čo sa týka aj D-pad ← z hlásenia 3.
