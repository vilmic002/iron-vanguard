// Film strip of one mech: walk, run, turn, jump, land, death.
import { AmbientLight, Color, DirectionalLight, GridHelper, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { UnitModel } from './gfx/UnitModel';
import { PAINTS } from './gfx/mechShapes';
import { CHASSIS } from './sim/chassis';
import { defaultLoadout, mechStats } from './sim/loadout';
import { createMech, stepMech, NO_CONTROLS } from './sim/mech';
const canvas = document.querySelector('canvas')!;
const r = new WebGLRenderer({ canvas, antialias: true }); r.setSize(innerWidth, innerHeight, false); r.setScissorTest(true);
const flat: any = { gravity: 14, terrain: { height: () => 0 }, ground: () => 0, obstacle: () => null, inside: () => true };
const rows = [['sakal', 'walk'], ['kondor', 'run'], ['kolos', 'turn'], ['rys', 'jump'], ['sakal', 'die']] as const;
const N = 9; const W = innerWidth / N; const H = innerHeight / rows.length; let slide: any = {};
rows.forEach(([id, what], row) => {
  const s = new Scene(); s.background = new Color(0x8899aa); s.add(new AmbientLight(0xffffff, 1.6)); const l = new DirectionalLight(0xffffff, 3); l.position.set(4, 6, 3); s.add(l); const g = new GridHelper(400, 200, 0x333333, 0x556677); s.add(g);
  const c = CHASSIS[id]; const lo = defaultLoadout(id); const st = mechStats(lo); const m = createMech(flat, 0, 0, 0); const model = new UnitModel(c, lo, PAINTS[row]!); s.add(model.root);
  const u: any = { id: row, shutdown: false, deadFor: null, sections: {} }; for (const k of ['la', 'ra']) u.sections[k] = { core: 1 };
  const cam = new PerspectiveCamera(30, W / H, 1, 300); let shot = 0; let t = 0; let maxSlide = 0; let prev: any[] = [];
  const speed = what === 'walk' ? 0.3 : 1; const start = what === 'die' ? 0 : what === 'jump' ? 0.9 : 2.5; const gap = what === 'walk' ? 0.12 : what === 'run' ? 0.08 : what === 'turn' ? 0.17 : what === 'jump' ? 0.38 : 0.24;
  while (shot < N) {
    stepMech(m, { ...NO_CONTROLS, throttle: what === 'turn' || what === 'die' ? 0 : speed, turn: what === 'turn' ? 1 : 0, jets: what === 'jump' && t > 1 && t < 2.4 }, { chassis: c, maxSpeed: st.speed, jetTime: st.jetTime, jetThrust: st.jetThrust }, flat, 1 / 60); t += 1 / 60;
    if (what === 'die') u.deadFor = t;
    model.update(m, u, () => 0, 1 / 60); s.updateMatrixWorld(true);
    (model as any).legs.forEach((g: any, i: number) => { const e = g.foot.matrixWorld.elements; const p = { x: e[12], y: e[13], z: e[14], a: !!g.anchor }; if (prev[i]?.a && p.a && t > start) maxSlide = Math.max(maxSlide, Math.hypot(p.x - prev[i].x, p.z - prev[i].z)); prev[i] = p; });
    if (t >= start + shot * gap) { cam.position.set(m.x + 26, m.y * 0.6 + 6, m.z - 5); cam.lookAt(m.x, m.y * 0.6 + 5, m.z); r.setViewport(shot * W, innerHeight - (row + 1) * H, W, H); r.setScissor(shot * W, innerHeight - (row + 1) * H, W, H); r.render(s, cam); shot++; }
  }
  slide[id + '-' + what] = +(maxSlide * 100).toFixed(1);
});
document.title = 'ready slide cm/frame ' + JSON.stringify(slide);
