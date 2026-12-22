import { Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import type { ChassisId } from '../sim/chassis';
import { ShapeBuilder } from './shapes';
import { armorSurface } from './textures';

/** Widths and angles that give every chassis its own window. */
const FRAMES: Record<ChassisId, { pillar: number; tilt: number; top: number; split: boolean }> = {
  rys: { pillar: 1.3, tilt: 0.5, top: 0.7, split: false },
  sakal: { pillar: 1.24, tilt: 0.26, top: 0.64, split: false },
  kondor: { pillar: 1.34, tilt: 0.62, top: 0.68, split: true },
  kolos: { pillar: 1.18, tilt: 0.14, top: 0.58, split: true },
};

/**
 * Interior in front of the camera. It is modelled for a screen of 2:1 one metre away and scaled to
 * the real aspect ratio, so the pillars stay at the edges of the screen.
 */
export class Cockpit {
  readonly group = new Group();

  constructor(chassis: ChassisId) {
    const f = FRAMES[chassis];
    const b = new ShapeBuilder(0.9);
    const g = new ShapeBuilder(0.9);
    const STEEL = 0x6a6e72;
    const DARK = 0x2c2e31;
    const BLACK = 0x141517;
    for (const s of [-1, 1]) {
      b.box(0.13, 1.7, 0.16, [s * f.pillar, 0.05, -1.35], { color: STEEL, rot: [0.1, 0, s * f.tilt], bevel: 0.03 })
        .box(0.05, 1.7, 0.2, [s * (f.pillar - 0.075), 0.05, -1.33], { color: DARK, rot: [0.1, 0, s * f.tilt], bevel: 0.015 })
        .box(0.5, 0.36, 0.7, [s * 1.22, -0.72, -1.15], { color: DARK, rot: [0, s * -0.3, s * 0.14], bevel: 0.04 })
        .box(0.4, 0.06, 0.5, [s * 1.16, -0.53, -1.18], { color: STEEL, rot: [0.2, s * -0.3, s * 0.14], bevel: 0.02 });
      for (let i = 0; i < 4; i++) b.cylinder(0.014, 0.035, [s * (1.02 + i * 0.075), -0.485 - i * 0.004, -1.12], { color: i === 1 ? 0xa83a28 : 0x90948f, sides: 8 });
      g.box(0.1, 0.016, 0.02, [s * 1.12, -0.47, -1.36], { color: s < 0 ? 0x40ff70 : 0xffa030, bevel: 0.003 });
    }
    b.box(3.4, 0.17, 0.3, [0, f.top + 0.13, -1.3], { color: STEEL, bevel: 0.05 }).box(3.2, 0.05, 0.34, [0, f.top + 0.03, -1.28], { color: DARK, bevel: 0.015 })
      .box(0.5, 0.1, 0.12, [0, f.top + 0.01, -1.2], { color: BLACK, bevel: 0.02 })
      // Dashboard with a hood over the instruments
      .box(2.2, 0.34, 0.6, [0, -0.86, -1.2], { color: DARK, top: [0.94, 0.8], bevel: 0.05 })
      .box(1.5, 0.05, 0.36, [0, -0.665, -1.28], { color: STEEL, rot: [0.16, 0, 0], bevel: 0.02 })
      .box(0.5, 0.05, 0.3, [0, -0.625, -1.3], { color: BLACK, rot: [0.16, 0, 0], bevel: 0.02 });
    if (f.split) {
      for (const s of [-1, 1]) b.box(0.05, 0.62, 0.08, [s * 0.74, f.top - 0.08, -1.36], { color: STEEL, rot: [0.1, 0, s * -0.62], bevel: 0.015 });
    }
    for (let i = -3; i <= 3; i++) g.box(0.03, 0.012, 0.012, [i * 0.055, f.top + 0.005, -1.135], { color: i === 0 ? 0xff5030 : 0x50c8ff, bevel: 0.002 });
    const { map, normal } = armorSurface();
    const shell = new Mesh(b.build(), new MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.6, metalness: 0.4, envMapIntensity: 0.8 }));
    const lights = new Mesh(g.build(), new MeshBasicMaterial({ vertexColors: true, color: new Color(1.4, 1.4, 1.4) }));
    // Drawn on top of the world whatever its depth, but sorted within itself.
    shell.renderOrder = lights.renderOrder = 20;
    shell.onBeforeRender = (renderer) => renderer.clearDepth();
    shell.receiveShadow = false;
    this.group.add(shell, lights);
  }

  /** `aspect` of the screen, vertical field of view in radians. */
  fit(aspect: number, fov: number): void {
    const h = Math.tan(fov / 2) * 1.3;
    this.group.scale.set((h * aspect) / 1.3, h / 0.68, 1);
  }
}
