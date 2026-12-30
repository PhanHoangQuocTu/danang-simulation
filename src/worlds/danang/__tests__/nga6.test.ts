import { describe, expect, it } from 'vitest';
import { DRAGON_BRIDGE_SPEC } from '@/engine/gis/bridge';
import { resolveStaticColliders } from '@/engine/character/colliders';
import { ResourceScope } from '@/engine/core/resources';
import {
  APEC_PARK_DOME,
  BACH_DANG_TUNNEL,
  buildNga6Junction,
  DRAGON_DECK_Y,
  isInBachDangTunnel,
  NGA6_ARMS,
  NGA6_CENTRE,
  nga6BarrierSegment,
  nga6TrafficLightPlacements,
  tunnelGroundYAt,
  tunnelLaneAt,
  TUNNEL_COLUMN_ZS,
} from '../nga6';
import { routeMaxSlope, routeProfileAt } from '../route';

describe('nga 6 west Dragon Bridge junction (owner 2026-12-30)', () => {
  it('has six labelled arms with the OSM destinations', () => {
    expect(NGA6_ARMS).toHaveLength(6);
    const labels = NGA6_ARMS.map((a) => a.label).join(' | ');
    for (const name of ['CẦU RỒNG', 'NGUYỄN VĂN LINH', 'BẠCH ĐẰNG', '2 THÁNG 9', 'TRẦN PHÚ', 'LÊ ĐÌNH DƯƠNG']) {
      expect(labels).toContain(name);
    }
    // Arms fan in distinct directions (no two within 25 degrees).
    for (let i = 0; i < NGA6_ARMS.length; i++) {
      for (let j = i + 1; j < NGA6_ARMS.length; j++) {
        const a = NGA6_ARMS[i]!;
        const b = NGA6_ARMS[j]!;
        expect(a.dx * b.dx + a.dz * b.dz).toBeLessThan(Math.cos((25 * Math.PI) / 180));
      }
    }
  });

  it('coming-soon arms are barrier-blocked, open arms are not', () => {
    const blocked = NGA6_ARMS.filter((a) => a.status === 'coming-soon');
    expect(blocked.map((a) => a.id).sort()).toEqual(['duong-2-thang-9', 'le-dinh-duong', 'tran-phu']);
    for (const a of blocked) {
      const seg = nga6BarrierSegment(a);
      expect(seg).not.toBeNull();
      // A player walking out along the arm centreline is stopped at
      // the barrier line, never pushed past it.
      if (seg?.kind === 'segment' && a.barrierAtMeters !== null) {
        // Walk out from the junction in small steps: the collider
        // holds the player on the junction side of the barrier.
        let pos: { x: number; z: number } = { x: NGA6_CENTRE.x, z: NGA6_CENTRE.z };
        for (let d = 0; d <= a.barrierAtMeters + 6; d += 0.5) {
          pos = resolveStaticColliders(pos.x + a.dx * 0.5, pos.z + a.dz * 0.5, 0.4, [seg]);
        }
        const along = (pos.x - NGA6_CENTRE.x) * a.dx + (pos.z - NGA6_CENTRE.z) * a.dz;
        expect(along).toBeLessThan(a.barrierAtMeters);
      }
    }
    // Bach Dang north + Dragon east fully open; NVL open stub then barrier.
    expect(nga6BarrierSegment(NGA6_ARMS.find((a) => a.id === 'bach-dang-north')!)).toBeNull();
    expect(nga6BarrierSegment(NGA6_ARMS.find((a) => a.id === 'cau-rong')!)).toBeNull();
    const nvl = NGA6_ARMS.find((a) => a.id === 'nguyen-van-linh')!;
    expect(nvl.status).toBe('open');
    expect(nvl.barrierAtMeters).toBeGreaterThan(100);
  });

  it('Dragon Bridge deck is raised well above the banks', () => {
    expect(DRAGON_BRIDGE_SPEC.deckHeightAboveWaterMeters).toBe(15);
    expect(DRAGON_BRIDGE_SPEC.navigationClearanceMeters).toBe(7);
    expect(DRAGON_DECK_Y).toBeCloseTo(15.18, 5);
    // Deck ~10 m above Bach Dang street level: the bridge reads high.
    expect(DRAGON_DECK_Y - 5.1).toBeGreaterThan(9.5);
    expect(routeProfileAt(2700, -752).y).toBeCloseTo(DRAGON_DECK_Y, 1);
    expect(routeMaxSlope(10)).toBeLessThan(0.08);
  });

  it('3-lane underpass: middle ramp + columns, deeper side stairs, railings', () => {
    const t = BACH_DANG_TUNNEL;
    const midZ = (t.northZ + t.southZ) / 2;
    expect(t.heightLimitMeters).toBe(1.6);
    expect(t.halfWidthMeters * 2).toBeGreaterThan(20); // wide opening
    expect(tunnelLaneAt(t.centreX)).toBe('middle');
    expect(tunnelLaneAt(t.centreX - 7)).toBe('west');
    expect(tunnelLaneAt(t.centreX + 7)).toBe('east');
    // Middle ramp: smooth monotonic down to centre, up to south, no steps.
    let prev = tunnelGroundYAt(t.northZ - 10, t.centreX);
    for (let z = t.northZ - 10; z <= midZ; z += 1) {
      const y = tunnelGroundYAt(z, t.centreX);
      expect(y).toBeLessThanOrEqual(prev + 1e-9);
      expect(prev - y).toBeLessThan(0.12); // smooth slope, never a stair
      prev = y;
    }
    expect(tunnelGroundYAt(midZ, t.centreX)).toBeCloseTo(t.middleBottomY, 5);
    prev = tunnelGroundYAt(midZ, t.centreX);
    for (let z = midZ; z <= t.southZ + 10; z += 1) {
      const y = tunnelGroundYAt(z, t.centreX);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = y;
    }
    // Side lanes deeper than middle at centre, flat landing, stepped rise.
    for (const laneX of [t.centreX - 7, t.centreX + 7]) {
      expect(tunnelGroundYAt(midZ, laneX)).toBeLessThan(tunnelGroundYAt(midZ, t.centreX) - 0.8);
      expect(tunnelGroundYAt(midZ - 6, laneX)).toBe(tunnelGroundYAt(midZ + 6, laneX)); // landing
      const samples = new Set<number>();
      for (let z = t.northZ; z < midZ - 12; z += 0.7) samples.add(Number(tunnelGroundYAt(z, laneX).toFixed(3)));
      expect(samples.size).toBeGreaterThan(4); // discrete stair treads
      expect(tunnelGroundYAt(t.northZ, laneX)).toBeGreaterThan(t.sideBottomY + 2.5);
    }
    // Columns down middle centre line, inside bore.
    expect(TUNNEL_COLUMN_ZS.length).toBeGreaterThanOrEqual(5);
    for (const cz of TUNNEL_COLUMN_ZS) {
      expect(cz).toBeGreaterThan(t.northZ);
      expect(cz).toBeLessThan(t.southZ);
    }
    expect(isInBachDangTunnel(t.centreX, midZ)).toBe(true);
    expect(isInBachDangTunnel(t.centreX, -850)).toBe(false);
    expect(isInBachDangTunnel(2700, -752)).toBe(false);
  });

  it('traffic signals on every branch, clear of the elevated ramp', () => {
    const placements = nga6TrafficLightPlacements();
    expect(placements).toHaveLength(6);
    expect(new Set(placements.map((p) => p.armId)).size).toBe(6);
    for (const p of placements) {
      if (p.armId === 'cau-rong') {
        expect(p.baseY).toBeGreaterThan(10); // stands on the ramp deck
      } else {
        // Ground poles never pierce the ramp footprint.
        const inRamp = p.x >= 2300 && p.x <= 2396 && p.z >= -760 && p.z <= -730;
        expect(inRamp).toBe(false);
        expect(isInBachDangTunnel(p.x, p.z)).toBe(false);
      }
    }
  });

  it('APEC dome park position clears every arm carriageway', () => {
    const radius = APEC_PARK_DOME.diameterXMeters / 2;
    for (const a of NGA6_ARMS) {
      const relX = APEC_PARK_DOME.x - NGA6_CENTRE.x;
      const relZ = APEC_PARK_DOME.z - NGA6_CENTRE.z;
      const along = relX * a.dx + relZ * a.dz;
      const across = Math.abs(relX * a.dz - relZ * a.dx);
      if (along > 0 && along < a.lengthMeters) {
        expect(across).toBeGreaterThan(a.widthMeters / 2 + radius);
      }
    }
    // And it is well away from the junction centre itself.
    expect(Math.hypot(APEC_PARK_DOME.x - NGA6_CENTRE.x, APEC_PARK_DOME.z - NGA6_CENTRE.z)).toBeGreaterThan(90);
  });

  it('built junction has signal heads and non-mirrored double-face signs', () => {
    const scope = new ResourceScope();
    try {
      const { group } = buildNga6Junction(scope);
      let heads = 0;
      let lamps = 0;
      const signFaces = new Map<string, number>();
      group.traverse((object) => {
        if (object.name.startsWith('nga6-signal-head-')) heads++;
        if (object.name.startsWith('nga6-signal-lamp-')) lamps++;
        if (object.name.startsWith('nga6-sign-') || object.name.startsWith('nga6-barrier-sign-')) {
          signFaces.set(object.name, (signFaces.get(object.name) ?? 0) + 1);
          const material = (object as { material?: { side?: number } }).material;
          expect(material?.side).not.toBe(2); // THREE.DoubleSide = mirrored text
        }
      });
      expect(heads).toBe(12); // pole + arm-end head per branch
      expect(lamps).toBe(36);
      expect(signFaces.size).toBeGreaterThanOrEqual(8);
      for (const faces of signFaces.values()) expect(faces).toBe(2);
    } finally {
      scope.dispose();
    }
  });
});

describe('west corridor fixes (owner QA)', () => {
  it('coming-soon signs stand roadside, not across the carriageway', () => {
    const scope = new ResourceScope();
    try {
      const { group } = buildNga6Junction(scope);
      const names = new Map<string, { x: number; z: number }[]>();
      group.traverse((object) => {
        if (object.name.startsWith('nga6-barrier-sign-')) {
          const list = names.get(object.name) ?? [];
          list.push({ x: object.position.x, z: object.position.z });
          names.set(object.name, list);
        }
      });
      expect(names.size).toBe(4); // 3 coming-soon arms + NVL stub end
      for (const [name, faces] of names) {
        const armId = name.replace('nga6-barrier-sign-', '');
        const a = NGA6_ARMS.find((arm) => arm.id === armId)!;
        for (const face of faces) {
          const relX = face.x - NGA6_CENTRE.x;
          const relZ = face.z - NGA6_CENTRE.z;
          const across = Math.abs(relX * a.dz - relZ * a.dx);
          expect(across).toBeGreaterThan(a.widthMeters / 2 + 1.5);
        }
      }
      // Islands, crossings, frontage shops and tunnel dressing exist.
      const counts = new Map<string, number>();
      group.traverse((object) => counts.set(object.name, (counts.get(object.name) ?? 0) + 1));
      expect(counts.get('nga6-traffic-island')).toBe(6);
      expect(counts.get('nga6-island-kerb-ring')).toBe(6);
      expect(counts.get('nga6-frontage-building')).toBe(10);
      expect(counts.get('nga6-frontage-shopfront')).toBe(10);
      expect(counts.get('tunnel-ceiling-soffit')).toBe(1);
      expect(counts.get('tunnel-ceiling-light-strip')).toBe(3);
      expect(counts.get('tunnel-portal-shadow-frame')).toBe(2);
      expect(counts.get('tunnel-plaza-railing')).toBeGreaterThanOrEqual(8);
      for (const a of NGA6_ARMS) {
        expect(counts.get(`nga6-crossing-${a.id}`) ?? 0).toBeGreaterThan(4);
      }
      // Portal height/access signs sit outside the opening width.
      group.traverse((object) => {
        if (object.name === 'tunnel-height-sign' || object.name === 'tunnel-access-sign') {
          expect(Math.abs(object.position.x - BACH_DANG_TUNNEL.centreX)).toBeGreaterThan(
            BACH_DANG_TUNNEL.halfWidthMeters
          );
        }
      });
      // Frontage buildings clear every arm carriageway + APEC dome.
      group.traverse((object) => {
        if (object.name !== 'nga6-frontage-building') return;
        for (const a of NGA6_ARMS) {
          const relX = object.position.x - NGA6_CENTRE.x;
          const relZ = object.position.z - NGA6_CENTRE.z;
          const along = relX * a.dx + relZ * a.dz;
          const across = Math.abs(relX * a.dz - relZ * a.dx);
          if (along > 0 && along < a.lengthMeters) expect(across).toBeGreaterThan(a.widthMeters / 2 + 6);
        }
        expect(Math.hypot(object.position.x - APEC_PARK_DOME.x, object.position.z - APEC_PARK_DOME.z)).toBeGreaterThan(
          34
        );
      });
    } finally {
      scope.dispose();
    }
  });
});
