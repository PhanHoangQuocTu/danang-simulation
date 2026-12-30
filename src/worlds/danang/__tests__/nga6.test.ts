import { describe, expect, it } from 'vitest';
import { DRAGON_BRIDGE_SPEC } from '@/engine/gis/bridge';
import { resolveStaticColliders } from '@/engine/character/colliders';
import {
  BACH_DANG_TUNNEL,
  DRAGON_DECK_Y,
  isInBachDangTunnel,
  NGA6_ARMS,
  NGA6_CENTRE,
  nga6BarrierSegment,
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
});
