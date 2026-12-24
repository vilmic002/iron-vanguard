import { Vector3 } from 'three';
import type { BiomeId } from '../sim/terrain';

export interface BiomeLook {
  zenith: number;
  horizon: number;
  /** Colour of the sky opposite the sun, near the horizon. */
  haze: number;
  sun: number;
  sunPower: number;
  sunDir: Vector3;
  skyLight: number;
  groundLight: number;
  ambient: number;
  environment: number;
  clouds: number;
  cloudColor: number;
  stars: number;
  fogNear: number;
  fogFar: number;
  exposure: number;
  dust: number;
  weather: 'none' | 'snow' | 'dust' | 'rain';
  night: boolean;
  /** The finished picture is painted anew, stroke by stroke; see Painter.ts */
  painted?: boolean;
  /** What hangs in the sky of a moon: a planet with cities on its dark side, clouds of dust among the stars, and a ring of light around the sun */
  space?: { planet: Vector3; /** Half of its angle in radians */ size: number; day: number; nebula: number; ring: number };
}

export const BIOMES: Record<BiomeId, BiomeLook> = {
  desert: {
    zenith: 0x3f6d9e, horizon: 0xe6b98a, haze: 0xcf9a6c, sun: 0xffe0b0, sunPower: 3.6, sunDir: new Vector3(-0.62, 0.62, -0.35),
    skyLight: 0xcfe0f2, groundLight: 0x8a5a38, ambient: 0.9, environment: 0.55, clouds: 0.4, cloudColor: 0xfff0dc, stars: 0,
    fogNear: 130, fogFar: 900, exposure: 1, dust: 0xc99a6a, weather: 'dust', night: false,
  },
  arctic: {
    zenith: 0x7d7c8c, horizon: 0xd6bfb9, haze: 0xb9adb4, sun: 0xffdcc4, sunPower: 2.1, sunDir: new Vector3(0.75, 0.42, -0.55),
    skyLight: 0xc4c6d6, groundLight: 0x8c8890, ambient: 1.25, environment: 0.6, clouds: 1, cloudColor: 0xb0a4ac, stars: 0,
    fogNear: 60, fogFar: 760, exposure: 0.86, dust: 0xe8f0fa, weather: 'snow', night: false,
  },
  city: {
    zenith: 0x060a18, horizon: 0x4a4258, haze: 0x6b4a3c, sun: 0x9db8ff, sunPower: 2, sunDir: new Vector3(-0.45, 0.65, -0.5),
    skyLight: 0x5a78b8, groundLight: 0x5a4030, ambient: 2.1, environment: 1.1, clouds: 0.75, cloudColor: 0x4a4350, stars: 0.35,
    fogNear: 70, fogFar: 640, exposure: 1.25, dust: 0x6a645c, weather: 'none', night: true,
  },
  forest: {
    zenith: 0x5a7c9c, horizon: 0xc4c9c0, haze: 0xa8b4ac, sun: 0xffe6bc, sunPower: 3, sunDir: new Vector3(-0.7, 0.48, 0.3),
    skyLight: 0xbcd0e0, groundLight: 0x5c6444, ambient: 1.05, environment: 0.55, clouds: 0.75, cloudColor: 0xe4e6e2, stars: 0,
    fogNear: 70, fogFar: 760, exposure: 0.95, dust: 0x9a8c6c, weather: 'none', night: false,
  },
  mesa: {
    zenith: 0x0a1430, horizon: 0x4a4a62, haze: 0x5a4650, sun: 0xa8c0ff, sunPower: 2.3, sunDir: new Vector3(-0.55, 0.5, -0.5),
    skyLight: 0x6a86c0, groundLight: 0x5a4438, ambient: 1.7, environment: 0.9, clouds: 0.35, cloudColor: 0x4a4c60, stars: 0.8,
    fogNear: 150, fogFar: 1150, exposure: 1.2, dust: 0x8a7462, weather: 'none', night: true,
  },
  highland: {
    zenith: 0x4c5a66, horizon: 0x9aa6a8, haze: 0x808c8e, sun: 0xe8e6da, sunPower: 1.7, sunDir: new Vector3(0.5, 0.6, 0.45),
    skyLight: 0xa8b8c4, groundLight: 0x4c5a44, ambient: 1.25, environment: 0.5, clouds: 1, cloudColor: 0x7c868c, stars: 0,
    fogNear: 60, fogFar: 700, exposure: 0.95, dust: 0x7a7a68, weather: 'rain', night: false,
  },
  volcanic: {
    zenith: 0x1c1416, horizon: 0xa85a34, haze: 0x7a4a38, sun: 0xffa070, sunPower: 2.9, sunDir: new Vector3(-0.6, 0.4, -0.5),
    skyLight: 0xb09490, groundLight: 0x8a4a2c, ambient: 2.4, environment: 0.8, clouds: 1, cloudColor: 0x3a2826, stars: 0,
    fogNear: 60, fogFar: 640, exposure: 1.3, dust: 0x6a5a54, weather: 'dust', night: false,
  },
  abyss: {
    zenith: 0x2a3a50, horizon: 0x8a9cac, haze: 0x6c8094, sun: 0xd8e8f8, sunPower: 1.8, sunDir: new Vector3(0.3, 0.8, -0.3),
    skyLight: 0x9ab4cc, groundLight: 0x3a5058, ambient: 1.4, environment: 0.5, clouds: 1, cloudColor: 0x5c6c7c, stars: 0,
    fogNear: 60, fogFar: 620, exposure: 1, dust: 0x8a9a94, weather: 'snow', night: false,
  },
  // Late autumn on the plain: milk in the air, ochre stubble, a low sun behind it all
  plain: {
    zenith: 0x74828c, horizon: 0xd6ccb8, haze: 0xa3adb0, sun: 0xffe2b4, sunPower: 2.3, sunDir: new Vector3(-0.55, 0.3, -0.75),
    skyLight: 0xb4c2cc, groundLight: 0x746a54, ambient: 1.35, environment: 0.5, clouds: 1, cloudColor: 0xc6c4ba, stars: 0,
    fogNear: 34, fogFar: 540, exposure: 0.98, dust: 0xa89a7c, weather: 'none', night: false, painted: true,
  },
  verdigris: {
    zenith: 0x0b100d, horizon: 0x858b57, haze: 0x54593c, sun: 0xfff0d2, sunPower: 2.7, sunDir: new Vector3(-0.72, 0.27, -0.5),
    skyLight: 0x98a394, groundLight: 0x3c4348, ambient: 1.05, environment: 0.6, clouds: 0.7, cloudColor: 0x444f36, stars: 1,
    fogNear: 120, fogFar: 1690, exposure: 1.02, dust: 0x8f9488, weather: 'none', night: false,
    space: { planet: new Vector3(0.62, 0.56, -0.62), size: 0.33, day: 0xc8c8b4, nebula: 0x9a3414, ring: 0.105 },
  },
  moon: {
    zenith: 0x010103, horizon: 0x07080c, haze: 0x07080c, sun: 0xffffff, sunPower: 4.2, sunDir: new Vector3(0.6, 0.45, -0.6),
    skyLight: 0x8aa0c8, groundLight: 0x505058, ambient: 1.1, environment: 0.6, clouds: 0, cloudColor: 0, stars: 1,
    fogNear: 500, fogFar: 1500, exposure: 1.05, dust: 0x9c9ca0, weather: 'none', night: true,
  },
};
