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
  weather: 'none' | 'snow' | 'dust';
  night: boolean;
}

export const BIOMES: Record<BiomeId, BiomeLook> = {
  desert: {
    zenith: 0x3f6d9e, horizon: 0xe6b98a, haze: 0xcf9a6c, sun: 0xffe0b0, sunPower: 3.6, sunDir: new Vector3(-0.62, 0.62, -0.35),
    skyLight: 0xcfe0f2, groundLight: 0x8a5a38, ambient: 0.9, environment: 0.55, clouds: 0.4, cloudColor: 0xfff0dc, stars: 0,
    fogNear: 160, fogFar: 1050, exposure: 1, dust: 0xc99a6a, weather: 'dust', night: false,
  },
  arctic: {
    zenith: 0x27507f, horizon: 0xf3c9a6, haze: 0xa9bfd6, sun: 0xffc48a, sunPower: 3.1, sunDir: new Vector3(0.75, 0.3, -0.55),
    skyLight: 0x9fc2ea, groundLight: 0x8ea6c4, ambient: 1.15, environment: 0.6, clouds: 0.65, cloudColor: 0xffd9c2, stars: 0,
    fogNear: 110, fogFar: 900, exposure: 0.92, dust: 0xe8f0fa, weather: 'snow', night: false,
  },
  city: {
    zenith: 0x060a18, horizon: 0x3a3548, haze: 0x5b3f36, sun: 0x9db8ff, sunPower: 1.35, sunDir: new Vector3(-0.45, 0.65, -0.5),
    skyLight: 0x5a78b8, groundLight: 0x5a4030, ambient: 1.15, environment: 0.7, clouds: 0.75, cloudColor: 0x4a4350, stars: 0.35,
    fogNear: 90, fogFar: 760, exposure: 1.25, dust: 0x6a645c, weather: 'none', night: true,
  },
  moon: {
    zenith: 0x010103, horizon: 0x07080c, haze: 0x07080c, sun: 0xffffff, sunPower: 4.2, sunDir: new Vector3(0.6, 0.45, -0.6),
    skyLight: 0x8aa0c8, groundLight: 0x505058, ambient: 0.42, environment: 0.4, clouds: 0, cloudColor: 0, stars: 1,
    fogNear: 500, fogFar: 1500, exposure: 1.05, dust: 0x9c9ca0, weather: 'none', night: true,
  },
};
