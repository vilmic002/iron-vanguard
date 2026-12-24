# Rádio a dialógy (návrh, 24. 12. 2026)

Zatiaľ len návrh, nič z neho nie je naprogramované. Iba po anglicky.

## Čo už je

`scripts/voice.py` nahráva hlasy modelom Kokoro (veliteľ, wingman, štyri palubné počítače). Každá veta je celá nahrávka v `src/audio/*.pack`, kľúčom je jej text. Šum a filter rádia sú zapečené v nahrávke. `Sound.ts` má jeden kanál pre rádio a jeden pre počítač.

## Veľkosť

- `radio.pack` má 1,1 MB, teda asi 3,5 minúty reči pri 40 kb/s. Hodina reči pri 32 kb/s je asi 14 MB. Hudba v hre má dnes 11 MB.
- Problém nie je úložisko, ale tri miesta v kóde:
  1. `vite.config.ts` dáva každý `.pack` do prefetch, takže by sa všetky hlasy stiahli hneď. Balíky príbehu treba vynechať a sťahovať s misiou.
  2. `Pack.ts` drží dekódované nahrávky navždy. Sekunda má v pamäti asi 190 kB, hodina takmer 700 MB. Treba obmedziť a najstaršie zahadzovať.
  3. Každé pregenerovanie balíka ostáva v histórii gitu. Preto balík na hlas a misiu a nahrávať iba zmenené vety.

## Riešenie

1. **Scenár** `src/comms/`: obsadenie (hlas, tempo, výška, povaha) a repliky (kto, text, nálada `calm | tense | panic | hurt | angry`, výslovnosť, ak sa líši od textu). Rovnaký zápis pre boj, brífing, ciele misie aj príbeh.
2. **Hlásenia v boji** `src/sim/comms.ts`, bez DOM a grafiky. Z udalostí bitky vyrobí zámer (kontakt, zásah, málo streliva, cieľ zničený, ústup, posily), vyberie hovoriaceho, náladu podľa stavu stroja a variant, ktorý dlho nezaznel. Má prednosti, odstupy a platnosť: čo už nie je pravda, sa nepovie. Smie povedať len to, čo hovoriaci naozaj vidí.
3. **Kombinácie**: hlásenie sa skladá z úsekov, napríklad `Contact` + `two tanks` + `north-east` + `close`. Úseky sa nahrávajú zvlášť s neukončenou a ukončenou intonáciou; v strohej rádiovej reči nie sú spoje nápadné. Príbeh a brífing sa neskladajú, tam sú celé vety.
4. **Nepriatelia**: vlastné hlasy. Počuť ich na zachytenej frekvencii, keď to má herný zmysel (stráž volá posily, stíha hráča, vzdáva sa).
5. **Rádio až v hre**: nahrávky sú čisté a filter, šum, výpadky a rušenie pridáva Web Audio podľa vzdialenosti, poškodenia a rušičky. Jedna nahrávka tak stačí pre brífing aj pre boj.
6. **Nástroj** `scripts/comms.py`: nahrá iba zmenené repliky, slovník výslovnosti pre vlastné mená, kontrola spätným prepisom reči na text, viac pokusov na repliku. Stránka na posluch: hlas, nálada, sila rádia.

## Riziko

Najviac rozhodne model hlasu. Kokoro vyslovuje dobre, ale emócie nevie; zmena tempa a výšky dá napätie, nie paniku. Preto najprv porovnať na tých istých desiatich vetách Kokoro a model s riadenými emóciami, až potom nahrávať vo veľkom. Licencia modelu aj hlasov musí dovoliť verejný repozitár. Hlasy skutočných ľudí bez súhlasu neklonovať.

## Poradie

1. Posluch: desať viet, tri nálady, dva až tri modely. Vyberie používateľ.
2. Oprava prefetch a pamäte v `Pack.ts`, rádio vo Web Audio.
3. Scenár, nástroj a hlásenia wingmana; skladanie smerov a vzdialeností.
4. Nepriatelia. Vetva `claude/nifty-hawking-l62uzx` pridáva stráže, ktoré sa varujú rádiom; najprv ju mať v `main`.
5. Brífingy, ciele a príbeh; nahrať aj `tests/unrecorded.json`.
