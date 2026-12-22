# Čo hra unesie na iPhone 17

Namerané 22. 12. 2026 testom výkonu v hre (Nastavenia → X) v Safari ako appka na ploche. Ďalšie zrýchľovanie je zatiaľ zastavené, smer hry sa skôr presúva k menším priestorom. Tu je, od čoho sa dá odraziť.

## Závery

- **Krátko** utiahne telefón veľa: v lese 200 strojov na 57 fps, v meste 200 strojov a 1000 vojakov na 59 fps pri obraze v plnom rozlíšení displeja.
- **Dlhšie nie.** Minúta v lese so 60 strojmi a 300 vojakmi klesla zo 43 na 27 fps. Pri návrhu misie platí toto číslo, krátke maximá nie.
- Veľkosť mapy neprekáža: štvornásobná lesná mapa (4032 m) beží prázdna na 60 fps.
- V lese brzdia hlavne tiene. Tá istá bitka mala s tieňmi 17 fps, bez nich 56. Menšie rozlíšenie (60 %) pomohlo menej, na 26 fps.
- V meste sa pokles neukázal, dlhá bitka sa tam však nemerala.
- Samotní vojaci ani simulácia nebrzdia (čísla nižšie).

Bežná misia sa po týchto úpravách na telefóne ešte nemerala. Timberline má na začiatku 19 strojov, čo je oveľa menej než dlhá bitka v teste. Test beží v lese na pevných 100 % rozlíšenia, v misii ho Automatická ostrosť znižuje až na 60 %.

## Nevyriešené: spomalenie, ktoré pretrvá

Po ťažkej záťaži ostane pomalý aj prázdny les, hoci sa kreslí to isté čo predtým: 60 → 54 → 29 fps. Po časti testu s vypnutými tieňmi bol hneď znova na 60.

- Hromadenie v hre to podľa merania nie je: počet príkazov, trojuholníkov, objektov aj poslaných dát bol pred bitkou 300 strojov a po nej rovnaký (merané na počítači so softvérovým vykresľovaním, nie na telefóne).
- Samotné teplo to nevysvetľuje dobre. Výkon sa vrátil v priebehu pár sekúnd, počas ktorých bežala skoro rovnako ťažká bitka, len bez tieňov.
- Príčina teda nie je známa. Prvý pokus: v polovici dlhej bitky vypnúť a zapnúť tiene a pozrieť, či sa fps vráti hneď. Potom skúsiť menšiu mapu tieňov (dnes 2048, `src/gfx/World.ts`) alebo jej zriedkavejšie prekresľovanie.

## Merania na telefóne

fps podľa zverejnenej verzie. Pomlčka znamená, že sa časť nemerala alebo ju test preskočil. Poradie častí sa medzi verziami menilo, preto sú čísla po ťažkej záťaži porovnateľné len zhruba.

| Časť | 67eec99 | e8d0ed7 (lacnejšie tiene) |
| --- | --- | --- |
| Mesto v noci, prázdne | 60 | 60 |
| Mesto, 100 strojov, 500 vojakov, obraz 150 % | 58 | 57 |
| Mesto, 200 strojov, 1000 vojakov, obraz 150 % | 60 | 59 |
| Les, mapa 4× väčšia, prázdny | 60 | 60 |
| Les, 100 strojov | 55 | 57 |
| Les, 200 strojov | 56 | 57 |
| Les, 300 strojov | 26 | 49 |
| Prázdny les po strojoch | – | 54 |
| Les, 500 vojakov | 29 | – |
| Les, 1000 vojakov | – | 25 |
| Les, stromy 8× | – | 21 |
| Les, stromy 16× | 16 | – |
| Prázdny les po stromoch | – | 29 |
| Les, 100 strojov, 500 vojakov, stromy 4×, obraz 150 % | 17 | 17 |
| To isté pri 60 % rozlíšenia | 25 | 26 |
| To isté bez tieňov | 59 | 56 |
| Prázdny les potom | – | 60 |
| Dlhá bitka, 60 strojov, 300 vojakov, štyri štvrtiny | – | 43, 28, 28, 27 |

Vo verzii f58d2ea bežal ľahší test takmer celý na 58 až 60 fps: na čerstvom telefóne prešlo aj 80 strojov, 8× viac stromov a obraz 150 %, každé zvlášť. Kód hry vtedy trval 4 až 6 ms na snímku. Pri treťom meraní bol počas dlhej bitky 3/4 telefón omylom otočený, susedné štvrtiny však vyšli rovnako.

100 % rozlíšenia sú dva body obrazu na bod stránky, 150 % je každý bod displeja.

## Simulácia

Priemer na krok v node na serveri, mapa Timberline, obtiažnosť Normal. Na 60 fps je na celú snímku 16,7 ms.

| Bitka | AI v e8d0ed7 | AI v 4e88625 (`claude/nice-lamport-3tu4fm`) |
| --- | --- | --- |
| 60 strojov, 300 vojakov | 1,0 ms | 1,2 ms |
| 200 strojov | 2,3 ms | 2,8 ms |
| 400 strojov, 2000 vojakov | 9,7 ms | 10,8 ms |

## Čo sa pre výkon urobilo

- Vzdialené stromy, kamene, budovy, autá a vojaci majú jednoduchší tvar (`src/gfx/Detail.ts`, `coarsely` v `src/gfx/shapes.ts`). V lese klesol počet trojuholníkov na snímku zo 1 161 000 na 470 000.
- Tiene sa prekresľujú každú druhú snímku. Nevrhajú ich vzdialení vojaci, vzdialené stromy ani nohy a ruky strojov nad 55 m.
- Padajúci strom posiela do grafiky len seba, nie celý les.
- Všetky typy strojov sa raz vykreslia pri načítavaní (`World.prepare`), inak obraz trhol pri prvom stretnutí s novým typom.
- Ostrosť obrazu sa automaticky znižuje aj zvyšuje a vráti sa, ak zníženie nepomohlo (`src/ui/Resolution.ts`).

## Ako merať znova

Nastavenia → X, asi tri minúty, potom Kopírovať správu. Telefón má byť vychladnutý, bez nabíjačky a bez režimu nízkej spotreby, ktorý obmedzí obraz na 30 fps. Záťaže sa menia v `src/ui/Benchmark.ts`, dav v `src/sim/crowd.ts`. O fps na telefóne softvérové vykresľovanie na serveri nič nepovie, dá sa ním porovnať len počet príkazov a trojuholníkov.
