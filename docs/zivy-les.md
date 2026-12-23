# Živý les

Stromy, ktoré kryjú, zastavujú strely, padajú a horia. Mechanika patrí k mape, nie k misii Timberline: zapne sa jedným poľom v definícii misie a funguje na každom prostredí. Mapy bez tohto poľa sa správajú presne ako predtým.

Vyskúšať sa dá v misii **Wildfire**, čo je kópia Timberline s rovnakými cieľmi. Pôvodná Timberline je nezmenená.

## Čo hráč zažije

- **Krytie.** Koruny medzi dvoma strojmi bránia vo výhľade obom stranám. Nepriateľ za hustým lesom nevidí a nestrieľa. Keď hráča kryjú stromy alebo dym pred všetkými známymi nepriateľmi, displej ukáže `IN COVER`.
- **Kmene zastavia strelu, koruny nie.** Naslepo sa cez les strieľať dá, ale časť striel skončí v kmeňoch. Rail lance prejde aj cez ne.
- **Padanie.** Strom spadne po zásahoch, po výbuchu alebo keď doň stroj narazí. Každý povalený strom stroj trochu spomalí, ľahký viac než ťažký. Cesta cez hustý les je preto kryt aj brzda a zostáva po nej priesek, cez ktorý vidno. Spadnutý strom už nekryje ani neprekáža.
- **Požiar.** Les zapáli plameňomet (do 1,5 s na jedno miesto), plazma, oblúk, mínomet, rakety, výbuch stroja a palivový sklad. Oheň ide s vetrom a do kopca, zastaví ho cesta alebo holá zem. Smer vetra ukazuje šípka vedľa kompasu, ohne vidno na radare a na mape.
- **Dym** kryje, kým horí. **Spálenisko** nekryje nikoho a druhýkrát nehorí.
- **Teplo.** Mech v ohni sa prehrieva až po vypnutie reaktora, pancier mu oheň neberie. Vozidlám a pechote oheň škodí priamo.
- **AI** z ohňa odchádza, aj keď má rozkaz stáť, a do plameňov nevchádza: obíde ich, alebo počká, kým dohoria.

## Ako to zapnúť na novej mape

V `src/sim/missions.ts` pridaj do misie pole `woods`:

```ts
woods: {
  wind: { heading: 0.6, strength: 0.7 },     // kam fúka: 0 = sever, kladné doľava; sila 0..1
  groves: [{ x: 90, z: 150, radius: 65 }],   // husté lesíky na vybraných miestach
},
```

Stačí aj `woods: {}`. Všetky polia sú nepovinné (`WoodsSpec` v `src/sim/woods.ts`):

| Pole | Význam | Predvolené |
| --- | --- | --- |
| `density` | násobok bežného počtu stromov prostredia; 0 nechá len lesíky | 1 |
| `groves` | lesíky: `x`, `z`, `radius`, `thick` (0..1), `kind` (`spruce`, `leafy`, `bare`) | žiadne |
| `clear` | miesta bez stromov: `x`, `z`, `radius` | štart a stredy rovín sú voľné vždy |
| `wind` | smer a sila vetra | na sever, 0,6 |
| `dry` | ako ľahko horí; 0 = nehorí nikdy | les 1, sneh 0,45, púšť 1,3 |

Samé stromy pridáva hra len v lese a na snehu. V púšti a v meste rastú iba tam, kde sú `groves`. Umiestnenie závisí od `seed` mapy, takže je zakaždým rovnaké.

Nič ďalšie netreba: výhľad, strely, AI, grafika, zvuk, radar aj mapa sa zapoja samy.

## Pravidlá pre návrh mapy

1. **Bežný les nestačí na krytie.** Na 80 m skryje cieľ asi v pätine prípadov, hustý lesík asi v polovici. Kde má byť krytie súčasťou hry, daj `groves` s polomerom 45 až 65 m.
2. **Lesík patrí k ceste, nie na ňu.** Hráč má mať na výber medzi rýchlou otvorenou cestou a pomalým krytým bokom.
3. **Cesty sú protipožiarne pásy.** Les bez cesty môže zhorieť celý. Ciele misie oddeľ cestou, rovinou alebo pásom `clear` širokým aspoň 40 m.
4. **Vietor určuje, kto má výhodu.** Ak fúka od hráča k nepriateľovi, oheň je zbraň. Ak naopak, je to hrozba. Po vetre ide oheň zhruba 2 m/s.
5. **Cieľ „braň miesto“ nedávaj doprostred lesa,** iba ak má oheň obrancov vyhnať.
6. **Malé mapy:** oheň zasiahne veľkú časť plochy za minútu až dve. Zníž `dry` na 0,3 až 0,5 alebo rozdeľ les cestami.
7. Po každej novej mape pridaj `tests/win-<misia>.test.ts` s `testWinnable('<misia>')` a jej cestu do `PLACES` v `tests/missions.test.ts`.

## Kde sa ladí

Všetky čísla sú v `WOODS` v `src/sim/woods.ts`. Najčastejšie: `hides` (koľko metrov korún skryje), `hp` (výdrž stromu), `drag` (spomalenie), `spread` a `wind` (rýchlosť ohňa), `burning` (ako dlho miesto horí), `scorch` (teplo pre stroje), `damage` (škoda vozidlám), `most` (najviac horiacich miest naraz).

| Čo | Kde |
| --- | --- |
| ktorá zbraň ako zapaľuje | `KINDLING` v `src/sim/battle.ts` |
| vplyv lesa na stroje, `covered` | `stepWoods` v `src/sim/battle.ts` |
| výhľad a strely | `clear` a `shot` v `src/sim/arena.ts` |
| útek z ohňa | manéver `fire` v `src/sim/tactics.ts`; obchádzanie plameňov v `move` v `src/sim/ai.ts` |
| pechota v ohni | `flee` v `src/sim/infantry.ts` |
| stromy, pády, čierne kmene | `src/gfx/Scenery.ts` (`grow`, `fell`, `char`), modely v `src/gfx/plants.ts` |
| plamene a dym | `wildfire` a `WILDFIRE` v `src/gfx/Effects.ts` |
| sčernetá zem | `scorch` v `src/gfx/Ground.ts` |
| zvuk | `crackle` a udalosť `felled` v `src/audio/Sound.ts` |

Rozmery v `SHAPES` musia sedieť s modelmi v `plants.ts`, inak strom kryje inak, než vyzerá. Nový druh stromu treba pridať na obe miesta.

## Ako to funguje

Mapa je rozdelená na štvorce 16 × 16 m (`Plot`). Každý má zoznam stromov a palivo a horí ako celok. Oheň sa šíri tak, že horiaci štvorec ohrieva susedov; pri teple 1 sa chytia. Výhľad prechádza len štvorce pod čiarou pohľadu a sčíta metre korún a dymu.

Les má vlastnú náhodu, takže neovplyvňuje strely a zásahy a rovnaká bitka dopadne rovnako. Simulácia hlási zmeny udalosťami `felled`, `burnt`, `ignited` a `ashes`; grafika a zvuk len reagujú na ne. Testy sú v `tests/woods.test.ts`.

## Výkon

Na iPhone zatiaľ **nemerané**. Na serveri stál krok simulácie so 60 strojmi a 300 vojakmi 1,2 ms na Timberline, 1,4 ms so živým lesom a 1,1 ms so 60 horiacimi miestami; rozdiely sú na úrovni šumu merania. Riziko je vykresľovanie: dym sú veľké priehľadné plochy cez seba. Preto má požiar pevný strop 320 obláčikov dymu a 420 plameňov, nech horí čokoľvek.

Test výkonu v hre (Nastavenia → X) má na to štyri časti: Living forest, Forest fire 20 a 60 places, Battle in a burning forest. Bežia pred ťažkými lesnými záťažami, takže čísla po nich nie sú celkom porovnateľné so staršími meraniami vo `vykon.md`. Ak bude požiar pomalý, najprv zníž `smoke` vo `WILDFIRE`, potom `most` vo `WOODS`.

## Čo to nevie

- Spadnuté stromy neblokujú cestu ani strely.
- AI nevyužíva oheň zámerne, iba z neho uteká. Krytie využíva len nepriamo, cez to, že nevidí a nie je videná.
- Oheň nepoškodzuje budovy.
- Kaktusy a suché stromy v púšti a stromy v uliciach a za mestom ostávajú len ozdobou: nekryjú, nehoria a padajú iba naoko. Živé sú tam len lesíky z `groves`.
- Vietor sa počas misie nemení.
