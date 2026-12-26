// Checks that every page of the menus fits on the screen without scrolling and that the D-pad reaches every control.
// Needs Playwright with Chromium. Run `npx vite --mode e2e --port 5199`, then `node scripts/layout.cjs [width height side bottom pad]`; pad 1 is the DualSense Edge.
const { chromium } = require('playwright');
const [w = 874, h = 402, side = 62, bottom = 21, pad = 0] = process.argv.slice(2).map(Number);

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  let wrong = 0;
  const complain = (text) => (wrong++, console.log('✗', text));
  page.on('pageerror', (e) => complain(`error: ${e.message}`));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: side, right: side, bottom } });
  await page.goto('http://localhost:5199/');
  await page.waitForFunction(() => window.game?.());
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1000);
  await page.evaluate((pad) => ((game().settings.pad = pad), game().menus.host.store()), pad);
  const found = await page.evaluate(() => {
    const { menus, save } = game();
    const { root } = menus;
    const problems = [];
    let pages = 0;
    const state = () => root.innerHTML.length + root.className + menus.page;
    /** What sticks out of the page, is cut off, or lies under the bottom line */
    const look = (name) => {
      pages++;
      const say = (text) => problems.push(`${name}: ${text}`);
      const all = root.getBoundingClientRect();
      const emoji = root.textContent.match(/(?![0-9#*©®])\p{Emoji}/u);
      if (emoji) say(`a phone draws ${emoji[0]} as an emoji`);
      // The list has to belong to the highlighted slot, and to say what is in it.
      if (menus.page === 'arms' && !menus.shelf) {
        const slot = menus.controls[menus.focus]?.slot;
        const h = slot && menus.bay(slot);
        const list = root.querySelector('.arsenal');
        if (!h || !root.querySelector(`.bay.mine[data-slot="${slot}"]`) || !list.classList.contains(h.type) || !list.querySelector('.gun.now')) say('the list does not belong to the slot');
        // Where a weapon is taken out, the others move up and the free cells are the last ones of the same slot.
        if (list.dataset.of !== slot && (list.dataset.of.split('.')[0] !== slot.split('.')[0] || menus.controls[menus.focus].does !== 'Remove')) say(`the list is of ${list.dataset.of}, highlighted is ${slot}`);
      }
      const keys = root.querySelector('.keys')?.getBoundingClientRect();
      for (const e of root.querySelectorAll('*')) {
        if (e.closest('svg, .stage') || e.matches('.photo')) continue;
        const r = e.getBoundingClientRect();
        const what = `${e.tagName.toLowerCase()}.${e.className} "${(e.textContent ?? '').slice(0, 40)}"`;
        if (!r.width || !r.height) continue;
        if (r.left < all.left - 9 * menus.scale || r.right > all.right + 9 * menus.scale || r.top < all.top - 1 || r.bottom > all.bottom + 1) say(`outside ${what}`);
        if (keys && !e.closest('.keys') && !e.matches('.tip') && r.bottom > keys.top + 1) say(`under the bottom line ${what}`);
        if (e.scrollHeight > e.clientHeight + 2 && e.clientHeight && getComputedStyle(e).display !== 'inline' && e.matches('.sheet, .panel, article, .seat, .item, .bay, .socket, .detail, .about, .say, .b, .grid, .rows, .board, .columns, .plan, .arsenal, .scheme, .slots, .place, .gun')) say(`too high by ${e.scrollHeight - e.clientHeight} ${what}`);
        // Names of presets are the player's own; long ones end in dots.
        if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && !e.matches('.shelf .gun b') && e.matches('.sheet, .panel, article, .seat, .item, .socket, .bay, .b, .v, .l, .key, .tabs, .keys, .detail, .cell, .bar, .detail p, .gun, .gun b, .arsenal, .legend, .place, .trigger, .facts, .who, .what, .slots')) say(`too wide by ${e.scrollWidth - e.clientWidth} ${what}`);
      }
    };
    /** Can the D-pad get everywhere from the first control? Left and right change values, so there it uses only up and down. */
    const walk = (name) => {
      const n = menus.controls.length;
      const from = menus.focus;
      const seen = new Set([from]);
      const queue = [from];
      while (queue.length) {
        const at = queue.shift();
        for (const d of ['up', 'down', 'left', 'right']) {
          menus.focus = at;
          if ((d === 'left' || d === 'right') && menus.controls[at].change) continue;
          const to = menus.next(d);
          if (to >= 0 && !seen.has(to)) seen.add(to), queue.push(to);
        }
      }
      menus.focus = from;
      if (seen.size < n) problems.push(`${name}: the D-pad reaches ${seen.size} of ${n}`);
    };
    const each = (name) => {
      walk(name);
      for (let i = 0; i < menus.controls.length; i++) {
        menus.focus = i;
        menus.controls[i].enter?.();
        menus.render();
        look(`${name} ${i}`);
      }
    };
    menus.open('title'); each('title');
    menus.open('missions'); each('missions');
    // Everything that earlier decisions can add to a briefing
    for (const choices of [{ masts: 'listening', harvester: 'fuel', candle: 'people' }, { masts: 'down', harvester: 'scrap', candle: 'korrova' }]) {
      Object.assign(save, { choices });
      menus.open('campaign'); each(`campaign ${choices.masts}`);
    }
    const { tiles } = menus;
    for (const m of save.squad) m.on = true;
    for (const id of tiles) (menus.mission = id), menus.open('brief', -1), look(`brief ${id}`), walk(`brief ${id}`);
    menus.open('squad'); each('squad');
    const all = Object.keys(save.loadouts);
    for (let who = 0; who <= 3; who++) {
      menus.who = who;
      menus.open('squad', who);
      menus.confirm();
      each(`chooser ${who}`);
      for (const chassis of all) {
        if (who > 1) continue;
        if (who) save.squad[who - 1].chassis = chassis; else save.current = chassis;
        for (const page of ['arms', 'systems']) {
          menus.open(page); each(`${page} ${who} ${chassis}`);
          const n = menus.controls.length;
          for (let i = page === 'arms' ? 0 : 5; i < n; i++) {
            menus.open(page, i);
            menus.confirm();
            each(`picker ${who} ${chassis} ${page} ${i}`);
          }
        }
        // Every slot full of the smallest weapons
        const kit = who ? save.squad[who - 1].loadouts[chassis] : save.loadouts[chassis];
        const usual = kit.weapons;
        const small = { energy: 'laserM', ballistic: 'gun', missile: 'rockets6' };
        kit.weapons = Object.fromEntries(Object.keys(usual).map((id) => menus.bay(id)).flatMap((h) => ['', '.2', '.3'].slice(0, h.size).map((n) => [h.id + n, small[h.type]])));
        menus.open('arms'); each(`full ${who} ${chassis}`);
        for (let i = menus.controls.length - 1; i >= 0; i--) menus.open('arms', i), menus.confirm(), each(`full picker ${who} ${chassis} ${i}`);
        kit.weapons = usual;
        // Presets, as many and with names as long as allowed
        save.presets.length = 0;
        const now = who ? save.squad[who - 1].loadouts[chassis] : save.loadouts[chassis];
        for (let i = 0; i < 8; i++) save.presets.push({ name: `WWWWWWWWWWWWWWWWWWW${i}`, loadout: { ...structuredClone(now), armor: now.armor - i / 2 } });
        menus.open('arms'); menus.openShelf(); each(`presets ${who} ${chassis}`);
        menus.focus = 0; menus.confirm(); look(`name ${who} ${chassis}`);
        save.presets.length = 0;
        if (!who) menus.open('arms', 0), menus.other(2), look(`mapping ${chassis}`), menus.map(2);
      }
    }
    menus.openSettings('title'); each('settings');
    menus.openSettings('pause'); each('settings in a pause');
    menus.openControls('title'); look('controls');
    menus.mission = 'proving'; menus.open('pause'); each('pause on the proving ground');
    menus.mission = 'dustline'; menus.open('pause'); each('pause');
    // As much as a long mission can say about one goal
    const said = Array.from({ length: 7 }, (_, i) => ({ at: 600 + i * 90, from: 'command', text: 'That is all of it. Now bring down the keep, and mind the towers on both sides. Breaching rounds are made for this, or an air strike.' }));
    const log = Array.from({ length: 14 }, (_, i) => ({ state: ['done', 'done', 'failed', 'done', 'done', 'done', 'ahead', 'ahead'][i % 8], title: 'Get to the extraction point before the dam breaks', bonus: i > 10, how: 'D-pad sends the team to the marks. Guard them while they work.', said: i % 2 ? said : [], marker: null, progress: '3/5', from: 0, to: 754 }));
    const guns = ['laserS', 'laserM', 'laserL', 'pulse', 'mg', 'ac5', 'srm6', 'lrm10'].map((id) => ({ id, shots: 120, hits: 77, damage: 412 }));
    const known = guns.filter((g) => { try { menus.showResult({ won: true, pay: 1, bonus: 0, kills: 0, repair: 0, total: 1 }, '', [g], []); return true; } catch { return false; } });
    menus.showResult({ won: true, pay: 3200000, bonus: 400000, kills: 1250000, repair: 731000, total: 4119000 }, 'Time 12:31 · hits 61 % · 14 destroyed', [...known, ...known, ...known].slice(0, 8), log);
    each('result');
    menus.open('log'); each('log');
    // B leads back to the title from everywhere, the shoulders go round all menus.
    for (const page of ['missions', 'brief', 'squad', 'arms', 'systems', 'settings', 'controls']) {
      menus.home = 'title'; menus.parent.settings = menus.parent.controls = 'title';
      menus.open(page);
      for (let i = 0; i < 4 && menus.page !== 'title'; i++) menus.back();
      if (menus.page !== 'title') problems.push(`${page}: B ends at ${menus.page}`);
    }
    menus.open('missions');
    const round = [];
    for (let i = 0; i < 5; i++) menus.shoulder(1), round.push(menus.page);
    if (round.join() !== 'squad,arms,systems,settings,missions') problems.push(`shoulders: ${round}`);
    return { problems: [...new Set(problems)], pages };
  });
  for (const p of found.problems.slice(0, 60)) complain(p);
  console.log(`${found.pages} views at ${w}×${h}, ${found.problems.length + (wrong - Math.min(60, found.problems.length))} problems`);
  await browser.close();
  process.exit(wrong ? 1 : 0);
})();
