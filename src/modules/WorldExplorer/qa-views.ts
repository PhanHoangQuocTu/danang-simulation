export interface QaViewpoint {
  readonly x: number;
  readonly z: number;
  readonly cameraYaw: number;
  readonly cameraDistanceMeters: number;
  readonly cameraPitchRadians: number;
}

/**
 * Documented QA camera viewpoints accessed via `?view=<name>` for visual
 * regression verification across the Bach Dang – Dragon Bridge – Han Bridge corridor.
 */
export const QA_VIEWPOINTS: Readonly<Record<string, QaViewpoint>> = {
  businesses: { x: 2368, z: -1000, cameraYaw: Math.PI / 2, cameraDistanceMeters: 26, cameraPitchRadians: 0.22 },
  'love-bridge': { x: 2910, z: -980, cameraYaw: Math.PI / 2, cameraDistanceMeters: 18, cameraPitchRadians: 0.2 },
  'apec-park': { x: 2248, z: -668, cameraYaw: -Math.PI / 2, cameraDistanceMeters: 34, cameraPitchRadians: 0.3 },
  'west-road': { x: 2361.6, z: -880, cameraYaw: Math.PI / 2, cameraDistanceMeters: 14, cameraPitchRadians: 0.32 },
  underpass: { x: 2360, z: -835, cameraYaw: Math.PI, cameraDistanceMeters: 16, cameraPitchRadians: 0.3 },
  'east-bank': { x: 2800, z: -930, cameraYaw: -Math.PI / 2, cameraDistanceMeters: 26, cameraPitchRadians: 0.34 },
  'dragon-head': { x: 2920, z: -685, cameraYaw: 0.5, cameraDistanceMeters: 75, cameraPitchRadians: 0.3 },
  'dragon-profile': { x: 2750, z: -671, cameraYaw: 0, cameraDistanceMeters: 330, cameraPitchRadians: 0.1 },
  'dragon-deck': { x: 2720, z: -714, cameraYaw: -Math.PI / 2, cameraDistanceMeters: 30, cameraPitchRadians: 0.14 },
  bicycle: { x: 2359.4, z: -876.8, cameraYaw: 0.9, cameraDistanceMeters: 4.5, cameraPitchRadians: 0.2 },
  motorbike: { x: 2358.8, z: -871.4, cameraYaw: 0.9, cameraDistanceMeters: 5, cameraPitchRadians: 0.2 },
  intersection: { x: 2346, z: -745, cameraYaw: 0.7, cameraDistanceMeters: 48, cameraPitchRadians: 0.48 },
  'han-profile': { x: 2635, z: -1964, cameraYaw: 0, cameraDistanceMeters: 300, cameraPitchRadians: 0.08 },
  'han-deck': { x: 2500, z: -1947, cameraYaw: -Math.PI / 2, cameraDistanceMeters: 30, cameraPitchRadians: 0.16 },
  'han-aerial': { x: 2635, z: -1964, cameraYaw: 0.6, cameraDistanceMeters: 270, cameraPitchRadians: 0.8 },
  'route-han-junction': { x: 2435, z: -1905, cameraYaw: 2.6, cameraDistanceMeters: 55, cameraPitchRadians: 0.42 },
  'route-bach-dang-north': { x: 2445, z: -1650, cameraYaw: 0.15, cameraDistanceMeters: 42, cameraPitchRadians: 0.3 },
  'route-hung-vuong': { x: 2437, z: -1573, cameraYaw: 0.8, cameraDistanceMeters: 48, cameraPitchRadians: 0.45 },
  'route-curve': { x: 2405, z: -1320, cameraYaw: 0.1, cameraDistanceMeters: 42, cameraPitchRadians: 0.3 },
  'route-dragon-approach': { x: 2365, z: -745, cameraYaw: -1.2, cameraDistanceMeters: 45, cameraPitchRadians: 0.32 },
  'nga6-aerial': { x: 2340, z: -745, cameraYaw: 0.6, cameraDistanceMeters: 210, cameraPitchRadians: 0.85 },
  'nga6-ground': { x: 2296, z: -692, cameraYaw: 2.35, cameraDistanceMeters: 62, cameraPitchRadians: 0.34 },
  'tunnel-portal': { x: 2358, z: -808, cameraYaw: Math.PI - 0.18, cameraDistanceMeters: 22, cameraPitchRadians: 0.14 },
  'portal-eye': { x: 2362, z: -794, cameraYaw: Math.PI, cameraDistanceMeters: 7, cameraPitchRadians: 0.06 },
  'tunnel-inside': { x: 2360.4, z: -772, cameraYaw: Math.PI, cameraDistanceMeters: 7, cameraPitchRadians: 0.08 },
  'tunnel-stairs': { x: 2355, z: -780, cameraYaw: Math.PI, cameraDistanceMeters: 8, cameraPitchRadians: 0.12 },
  'tunnel-aerial': { x: 2362, z: -745, cameraYaw: 0.7, cameraDistanceMeters: 120, cameraPitchRadians: 0.75 },
  'han-east': { x: 2870, z: -1996, cameraYaw: Math.PI / 2, cameraDistanceMeters: 70, cameraPitchRadians: 0.22 },
};
