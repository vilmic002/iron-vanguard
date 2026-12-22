import type { Arena } from './arena';
import type { Chassis } from './chassis';
import { DUCK, type MechState } from './mech';
import type { Vec3 } from './vec';

export type CameraMode = 'cockpit' | 'chase';

export interface CameraPose extends Vec3 {
  yaw: number;
  pitch: number;
}

/** Distance of the chase camera in heights of the mech. */
export const CHASE = 2.1;

/** Where the player looks from. Shared by rendering and aiming so that shots meet the reticle. */
export function cameraPose(m: MechState, c: Chassis, mode: CameraMode, arena: Arena): CameraPose {
  const yaw = m.heading + m.torsoYaw;
  const pitch = m.torsoPitch;
  if (mode === 'cockpit') {
    const y = c.eye.y * Math.cos(pitch) - c.eye.z * Math.sin(pitch);
    const z = c.eye.y * Math.sin(pitch) + c.eye.z * Math.cos(pitch);
    return { x: m.x + z * Math.sin(yaw), y: m.y + c.hip * (1 - m.crouch * DUCK) + y, z: m.z + z * Math.cos(yaw), yaw, pitch };
  }
  const distance = c.height * CHASE;
  const side = c.height * 0.36;
  let back = distance * Math.cos(pitch);
  const top = m.y + c.height * 1.2 - m.crouch * DUCK * c.hip;
  // Pull the camera in when a building is behind the mech.
  const shut = (d: number) => {
    const [x, z] = [m.x + Math.sin(yaw) * d, m.z + Math.cos(yaw) * d];
    return arena.obstacle(x, z, top, 1.5) || arena.cramped(x + Math.cos(yaw) * side, z - Math.sin(yaw) * side, m.y, 2, 1);
  };
  while (back > 4 && shut(back)) back -= 1.5;
  const x = m.x + Math.sin(yaw) * back + Math.cos(yaw) * side;
  const z = m.z + Math.cos(yaw) * back - Math.sin(yaw) * side;
  const y = Math.min(Math.max(top - Math.sin(pitch) * distance, arena.terrain.height(x, z) + 1.5), arena.terrain.ceiling(x, z, m.y) - 1.5);
  return { x, y, z, yaw, pitch };
}
