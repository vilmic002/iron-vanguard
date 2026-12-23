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
- Ľavá páčka hore: lezie vyššie, cez hranu sa vytiahne sám. Dole: spúšťa sa. Do strán: otáča sa.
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
