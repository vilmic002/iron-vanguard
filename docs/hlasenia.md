# Hlásenia z hrania

Používateľ hlási počas hry, tu sa zapisuje príčina a návrh. Do kódu ide zmena až na jeho pokyn.

## 1. Dust Line: tím je na palube, ale postavičky stoja na mape

Stav: čaká na pokyn. Hlásené 23. 12. 2026.

Príčina: `Troops.update` (`src/gfx/Troops.ts`) kreslí všetky čaty a nepozerá na `squad.aboard`. V simulácii tím na palube je, jeho postavičky ostanú nakreslené tam, kde nastúpil; v Dust Line na štarte, lebo tam začína na palube. Platí pre každú misiu s tímom.

Návrh:
- Kto je na palube, nekreslí sa.
- Pri nástupe dobehnú k nohám mecha a zmiznú až tam. V simulácii sú na palube hneď, čakať na nich netreba.
- V `Hud.ts` nekresliť ich značky na mape a čiarky nad nimi.
- `Infantry.flee` tiež nepozerá na `aboard`: požiar na mieste, kde nastúpili, ich môže zraniť aj na palube. Opraviť spolu s tým.

## 2. Lano: zásah do steny útesu vytiahne mecha až na vrchol

Stav: čaká na pokyn a na odpoveď, či stačí tento návrh. Hlásené 23. 12. 2026. Používateľovi sa lano zatiaľ nepáči ako celok a správa sa inak, než čakal.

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

Stav: čaká na pokyn. Hlásené 23. 12. 2026 otázkou „Načo mi tu ten team vôbec je?“

Príčina: ani zadanie misie, ani rádio v Dust Line tím nespomenú (v High Water áno). Úloha znie `Copy the gate codes`, ale kým tím žije, kódy aj plány skopíruje iba on; hráč to môže urobiť sám až po jeho smrti (`labour` v `src/sim/stages.ts`). Kým tím žije, D-pad ← patrí jemu, takže tankom a vrtuľníkom zo základní sa nedá velieť zhora (`src/main.ts`).

Návrh:
- Tím predstaví zadanie misie aj rádio na začiatku.
- Pri mieste práce sa v strede obrazu ukáže výzva `D-PAD ←: SEND THE TEAM`.
- Kódy a plány skopíruje aj mech, keď pri nich stojí, len pomalšie. Tím bude výhoda: je rýchlejší a hráč ho medzitým kryje.
- D-pad ← patrí tímu len pri mieste práce alebo keď je vonku; inak otvorí velenie, ak je komu veliť.

## 4. Lezenie po stenách: žiadna animácia, všetky mechy lezú rovnako

Stav: čaká na pokyn. Hlásené 23. 12. 2026. Želanie používateľa: ľahké mechy lezú aj do strán, stredné len hore a dole, aj to ťažko, ťažké vôbec. Mechaniku treba lepšie premyslieť.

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

Stav: čaká na pokyn. Navrhnuté používateľom 23. 12. 2026: stlačenie A je skok, podržanie trysky, ak sú nainštalované. Výšku má navrhnúť agent.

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
