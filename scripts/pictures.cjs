// Pictures of the missions for the menus, taken from the opening flights of the game itself.
// Needs Playwright with Chromium and ImageMagick. Run `npx vite --mode e2e --port 5199`, then `node scripts/pictures.cjs [mission …]`.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const { unlinkSync } = require('node:fs');

/** Second of the flight that shows the most of the place */
const MOMENTS = { canyon: 2.3, icefield: 0.6, harbor: 2.3, valley: 2.3, timber: 2.3, wildfire: 0.6, divided: 2.3, vault: 0.6, highwater: 2.3, crucible: 0.6, undertow: 2.3, dustline: 0.6, arena: 2.3, training: 2.3, deadair: 3.1, longhaul: 3.1, candles: 3.1, lastlight: 3.1, proving: 0.6, threshing: 0.6 };

/** Places that no flight shows well: eye, look, field of view */
const VIEWS = { deadair: [[-70, 66, -190], [6, 84, -590], 54], longhaul: [[-1062, 34, -560], [-1200, 24, -566], 58], candles: [[470, 22, 60], [606, 62, -150], 62], lastlight: [[-92, 24, 150], [4, 30, -40], 56], threshing: [[-10, 38, 390], [-90, 38, 280], 55] };

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 720, height: 330 } });
  await page.goto('http://localhost:5199/');
  await page.waitForFunction(() => window.game?.());
  await page.addStyleTag({ content: '#hud, #ui { visibility: hidden !important }' });
  for (const id of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(MOMENTS)) {
    await page.evaluate((id) => {
      Object.assign(game().settings, { intro: true, quality: 1 });
      game().menus.host.launch(id);
    }, id);
    await page.waitForFunction((id) => game().session?.mission === id && game().stage === 'intro' && game().session.clock > 0.2, id, { timeout: 90_000 });
    if (id === 'wildfire') await page.evaluate(() => {
      // The forest behind the village is already burning on the picture.
      const { battle } = game().session;
      const { woods } = battle.arena;
      const goal = battle.objectives[0].marker;
      woods.hold(46, { x: goal.x + 10, z: goal.z - 40 });
      for (const plot of woods.burning) plot.age = plot.time * 0.24;
    });
    // The flight stands still until flames and smoke have risen.
    for (let i = 0; i < (id === 'wildfire' ? 40 : 12); i++) {
      await page.evaluate((at) => (game().session.clock = at), MOMENTS[id]);
      await page.waitForTimeout(id === 'wildfire' ? 350 : 80);
    }
    if (VIEWS[id]) {
      await page.evaluate(([eye, look, fov]) => {
        const v = ([x, y, z]) => ({ x, y, z });
        const { world } = game().session;
        const render = world.render.bind(world);
        world.render = (b, view, p, m, st, shot, dt) => render(b, view, p, m, st, { eye: v(eye), look: v(look), fov }, dt);
      }, VIEWS[id]);
      await page.waitForTimeout(2500);
    }
    const [from, to] = [`/tmp/mission-${id}.png`, `src/ui/missions/${id}.jpg`];
    await page.screenshot({ path: from });
    execFileSync('convert', [from, '-strip', '-interlace', 'Plane', '-sampling-factor', '4:2:0', '-quality', '74', to]);
    unlinkSync(from);
    console.log(to);
  }
  await browser.close();
})();
