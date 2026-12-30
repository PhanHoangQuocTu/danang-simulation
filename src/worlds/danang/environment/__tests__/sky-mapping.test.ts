import { describe, expect, it } from 'vitest';
import {
  BRIDGE_NIGHT_CYCLE_SECONDS,
  BRIDGE_NIGHT_PALETTE,
  bridgeNightColorHex,
  nightFactorFromAltitude,
  resolveSkyMapping,
  type SkyMappingInput,
} from '../sky-mapping';

// WMO-code effect values mirror src/integrations/weather/mapper.ts.
const clearNoon: SkyMappingInput = {
  daylightFactor: 1,
  twilightFactor: 0,
  cloudCoverPct: 5,
  cloudDarkness: 0,
  sunAttenuation: 1,
  altitudeDeg: 55,
};

// The 2026-12-29 11:04 regression case: panel 81% cloud, WMO 3 overcast
// (floor 88%, darkness 0.38, attenuation 0.56) under a fair midday sky.
const overcastNoon: SkyMappingInput = {
  daylightFactor: 1,
  twilightFactor: 0,
  cloudCoverPct: 88,
  cloudDarkness: 0.38,
  sunAttenuation: 0.56,
  altitudeDeg: 48,
};

const night: SkyMappingInput = {
  daylightFactor: 0,
  twilightFactor: 0,
  cloudCoverPct: 20,
  cloudDarkness: 0.1,
  sunAttenuation: 0.8,
  altitudeDeg: -25,
};

function channels(hex: number): { r: number; g: number; b: number } {
  return { r: (hex >> 16) & 0xff, g: (hex >> 8) & 0xff, b: hex & 0xff };
}

/** Rec. 709 luma on sRGB channels, 0..1. */
function luminance(hex: number): number {
  const { r, g, b } = channels(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

describe('resolveSkyMapping daytime realism', () => {
  it('clear noon is bright light blue, not navy', () => {
    const sky = resolveSkyMapping(clearNoon);
    const top = channels(sky.topHex);
    expect(top.r).toBeGreaterThanOrEqual(0x2e);
    expect(top.b).toBeGreaterThan(0xc0);
    expect(top.b).toBeGreaterThan(top.g);
    expect(top.g).toBeGreaterThan(top.r);
    expect(luminance(sky.topHex)).toBeGreaterThan(0.45);
    expect(luminance(sky.horizonHex)).toBeGreaterThan(0.8);
    expect(sky.dirIntensity).toBeGreaterThanOrEqual(2.0);
    expect(sky.nightFactor).toBe(0);
  });

  it('overcast noon (WMO 3, 88% cover) is a light grey-blue dome, not navy-dark', () => {
    const sky = resolveSkyMapping(overcastNoon);
    expect(luminance(sky.horizonHex)).toBeGreaterThan(0.55);
    expect(luminance(sky.topHex)).toBeGreaterThan(0.55);
    expect(luminance(sky.fogHex)).toBeGreaterThan(0.55);
    expect(luminance(sky.cloudHex)).toBeGreaterThan(0.8);
    // Grey-blue, not saturated navy: channels stay close together.
    const top = channels(sky.topHex);
    expect(top.b - top.r).toBeLessThan(0x50);
    expect(top.r).toBeGreaterThanOrEqual(0x70);
    // Diffuse daylight survives: soft key plus a brighter dome.
    expect(sky.dirIntensity).toBeGreaterThanOrEqual(0.9);
    expect(sky.hemiIntensity).toBeGreaterThan(resolveSkyMapping(clearNoon).hemiIntensity);
    expect(sky.ambientIntensity).toBeGreaterThan(resolveSkyMapping(clearNoon).ambientIntensity);
    expect(sky.nightFactor).toBe(0);
  });

  it('the reported 81% panel cover at midday is likewise bright', () => {
    const sky = resolveSkyMapping({ ...overcastNoon, cloudCoverPct: 81 });
    expect(luminance(sky.horizonHex)).toBeGreaterThan(0.55);
    expect(luminance(sky.topHex)).toBeGreaterThan(0.55);
    expect(sky.dirIntensity).toBeGreaterThanOrEqual(0.9);
  });

  it('thunderstorm noon greys further than overcast but never to navy or night', () => {
    const storm = resolveSkyMapping({
      daylightFactor: 1,
      twilightFactor: 0,
      cloudCoverPct: 98,
      cloudDarkness: 0.78,
      sunAttenuation: 0.24,
      altitudeDeg: 50,
    });
    const overcast = resolveSkyMapping(overcastNoon);
    expect(luminance(storm.topHex)).toBeLessThan(luminance(overcast.topHex));
    expect(luminance(storm.horizonHex)).toBeGreaterThan(0.55);
    expect(storm.dirIntensity).toBeLessThan(overcast.dirIntensity);
    expect(storm.dirIntensity).toBeGreaterThan(0.4);
    expect(storm.nightFactor).toBe(0);
  });

  // Live defect 2026-12-29 13:12: 100% cloud overcast, upper sky rendered
  // dark steel/navy-blue in the spawn view instead of bright grey-blue
  // daylight. Bounds below pin every daytime weather at high sun.
  it('100% overcast at 13:12 (altitude 45°) is bright grey-blue daylight', () => {
    const sky = resolveSkyMapping({
      daylightFactor: 1,
      twilightFactor: 0,
      cloudCoverPct: 100,
      cloudDarkness: 0.38,
      sunAttenuation: 0.56,
      altitudeDeg: 45,
    });
    expect(luminance(sky.topHex)).toBeGreaterThan(0.6);
    expect(luminance(sky.horizonHex)).toBeGreaterThan(0.75);
    expect(luminance(sky.fogHex)).toBeGreaterThan(0.7);
    const top = channels(sky.topHex);
    expect(top.r).toBeGreaterThanOrEqual(0x80);
    expect(top.b - top.r).toBeLessThan(0x50);
    expect(sky.nightFactor).toBe(0);
    expect(sky.dirIntensity).toBeGreaterThanOrEqual(0.9);
  });

  it('noon rain (WMO 63, 100% cover) stays daylight-bright, never navy', () => {
    const sky = resolveSkyMapping({
      daylightFactor: 1,
      twilightFactor: 0,
      cloudCoverPct: 100,
      cloudDarkness: 0.48,
      sunAttenuation: 0.45,
      altitudeDeg: 48,
    });
    expect(luminance(sky.topHex)).toBeGreaterThan(0.55);
    expect(luminance(sky.horizonHex)).toBeGreaterThan(0.7);
    expect(channels(sky.topHex).r).toBeGreaterThanOrEqual(0x70);
    expect(sky.nightFactor).toBe(0);
  });

  it('high sun overrides a stale zero daylightFactor (reload/weather race)', () => {
    const sky = resolveSkyMapping({ ...overcastNoon, daylightFactor: 0, twilightFactor: 1, altitudeDeg: 45 });
    expect(luminance(sky.topHex)).toBeGreaterThan(0.6);
    expect(luminance(sky.horizonHex)).toBeGreaterThan(0.75);
    expect(sky.nightFactor).toBe(0);
  });

  it('every daytime weather at altitude > 20° has a bright top and horizon', () => {
    const weathers = [
      { cloudCoverPct: 4, cloudDarkness: 0, sunAttenuation: 1 },
      { cloudCoverPct: 42, cloudDarkness: 0.14, sunAttenuation: 0.84 },
      { cloudCoverPct: 100, cloudDarkness: 0.38, sunAttenuation: 0.56 },
      { cloudCoverPct: 100, cloudDarkness: 0.48, sunAttenuation: 0.45 },
      { cloudCoverPct: 98, cloudDarkness: 0.78, sunAttenuation: 0.24 },
    ];
    for (const weather of weathers) {
      const sky = resolveSkyMapping({ daylightFactor: 1, twilightFactor: 0, altitudeDeg: 30, ...weather });
      expect(luminance(sky.topHex)).toBeGreaterThan(0.45);
      expect(luminance(sky.horizonHex)).toBeGreaterThan(0.65);
      expect(sky.nightFactor).toBe(0);
    }
  });

  it('partly cloudy noon keeps a blue sky', () => {
    const sky = resolveSkyMapping({
      daylightFactor: 1,
      twilightFactor: 0,
      cloudCoverPct: 48,
      cloudDarkness: 0.14,
      sunAttenuation: 0.84,
      altitudeDeg: 50,
    });
    const top = channels(sky.topHex);
    expect(top.b).toBeGreaterThan(top.g + 0x30);
    expect(sky.dirIntensity).toBeGreaterThan(1.5);
  });
});

describe('resolveSkyMapping night and twilight', () => {
  it('night top is dark and nightFactor is 1', () => {
    const sky = resolveSkyMapping(night);
    expect(luminance(sky.topHex)).toBeLessThan(0.1);
    expect(luminance(sky.horizonHex)).toBeLessThan(0.25);
    expect(sky.nightFactor).toBe(1);
    expect(sky.dirIntensity).toBeLessThan(0.5);
  });

  it('a cloudy night stays night-dark (overcast greys do not lighten it)', () => {
    const sky = resolveSkyMapping({ ...night, cloudCoverPct: 95, cloudDarkness: 0.5, sunAttenuation: 0.4 });
    expect(luminance(sky.topHex)).toBeLessThan(0.1);
    expect(sky.nightFactor).toBe(1);
  });

  it('dawn (altitude 1.5°) is dimmer than noon but brighter than night', () => {
    const dawn = resolveSkyMapping({
      daylightFactor: 0.28,
      twilightFactor: 1,
      cloudCoverPct: 20,
      cloudDarkness: 0.05,
      sunAttenuation: 0.9,
      altitudeDeg: 1.5,
    });
    expect(luminance(dawn.topHex)).toBeGreaterThan(luminance(resolveSkyMapping(night).topHex));
    expect(luminance(dawn.topHex)).toBeLessThan(luminance(resolveSkyMapping(clearNoon).topHex));
    expect(luminance(dawn.horizonHex)).toBeGreaterThan(0.35);
    expect(dawn.nightFactor).toBeGreaterThan(0);
    expect(dawn.nightFactor).toBeLessThan(1);
  });

  it('twilight horizon is warm', () => {
    const sky = resolveSkyMapping({
      daylightFactor: 0.28,
      twilightFactor: 1,
      cloudCoverPct: 20,
      cloudDarkness: 0.05,
      sunAttenuation: 0.9,
      altitudeDeg: 1.5,
    });
    const horizon = channels(sky.horizonHex);
    expect(horizon.r).toBeGreaterThan(horizon.g);
    expect(horizon.g).toBeGreaterThan(horizon.b);
    expect(horizon.r - horizon.b).toBeGreaterThan(0x40);
  });

  it('nightFactorFromAltitude ramps through twilight and saturates below -2 degrees', () => {
    expect(nightFactorFromAltitude(30)).toBe(0);
    expect(nightFactorFromAltitude(6)).toBe(0);
    expect(nightFactorFromAltitude(2)).toBeCloseTo(0.5, 5);
    expect(nightFactorFromAltitude(0)).toBeGreaterThan(0.5);
    expect(nightFactorFromAltitude(-2)).toBe(1);
    expect(nightFactorFromAltitude(-20)).toBe(1);
    // Monotonic as the sun sets.
    const samples = [10, 6, 4, 2, 0, -2, -6].map(nightFactorFromAltitude);
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]).toBeGreaterThanOrEqual(samples[i - 1]);
    }
  });
});

describe('cloud opacity', () => {
  it('is strictly monotonic with cover', () => {
    const covers = [0, 10, 25, 48, 65, 81, 88, 100];
    const opacities = covers.map((cloudCoverPct) => resolveSkyMapping({ ...clearNoon, cloudCoverPct }).cloudOpacity);
    for (let i = 1; i < opacities.length; i++) {
      expect(opacities[i]).toBeGreaterThan(opacities[i - 1]);
    }
    expect(opacities[0]).toBeGreaterThan(0);
    expect(opacities[opacities.length - 1]).toBeLessThanOrEqual(1);
  });
});

describe('bridge night palette', () => {
  it('is gold, blue, green, pink/red, purple in cycle order', () => {
    expect(BRIDGE_NIGHT_PALETTE).toHaveLength(5);
    const [gold, blue, green, pink, purple] = BRIDGE_NIGHT_PALETTE.map(channels);
    expect(gold.r).toBeGreaterThan(gold.g);
    expect(gold.g).toBeGreaterThan(gold.b);
    expect(blue.b).toBeGreaterThan(blue.r);
    expect(green.g).toBeGreaterThan(green.r);
    expect(green.g).toBeGreaterThan(green.b);
    expect(pink.r).toBeGreaterThan(pink.g);
    expect(pink.r).toBeGreaterThan(pink.b);
    expect(purple.b).toBeGreaterThan(purple.g);
    expect(purple.r).toBeGreaterThan(purple.g);
  });

  it('hits each palette entry at its segment start and wraps after one cycle', () => {
    const segment = BRIDGE_NIGHT_CYCLE_SECONDS / BRIDGE_NIGHT_PALETTE.length;
    BRIDGE_NIGHT_PALETTE.forEach((hex, i) => {
      expect(bridgeNightColorHex(i * segment)).toBe(hex);
    });
    expect(bridgeNightColorHex(BRIDGE_NIGHT_CYCLE_SECONDS)).toBe(BRIDGE_NIGHT_PALETTE[0]);
    expect(bridgeNightColorHex(0)).not.toBe(bridgeNightColorHex(segment));
  });

  it('interpolates smoothly: segment midpoint is the channel midpoint of its entries', () => {
    const segment = BRIDGE_NIGHT_CYCLE_SECONDS / BRIDGE_NIGHT_PALETTE.length;
    const mid = channels(bridgeNightColorHex(segment / 2));
    const a = channels(BRIDGE_NIGHT_PALETTE[0]);
    const b = channels(BRIDGE_NIGHT_PALETTE[1]);
    // Within one channel step of the exact midpoint (hex channels round).
    expect(Math.abs(mid.r - (a.r + b.r) / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(mid.g - (a.g + b.g) / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(mid.b - (a.b + b.b) / 2)).toBeLessThanOrEqual(1);
    // Quarter-way sits between the start entry and the midpoint, not on either.
    const quarter = bridgeNightColorHex(segment / 4);
    expect(quarter).not.toBe(BRIDGE_NIGHT_PALETTE[0]);
    expect(quarter).not.toBe(bridgeNightColorHex(segment / 2));
  });

  it('changes over time and honours phase offsets (including negative elapsed)', () => {
    const segment = BRIDGE_NIGHT_CYCLE_SECONDS / BRIDGE_NIGHT_PALETTE.length;
    expect(bridgeNightColorHex(0, segment)).toBe(BRIDGE_NIGHT_PALETTE[1]);
    expect(bridgeNightColorHex(2)).not.toBe(bridgeNightColorHex(6));
    expect(bridgeNightColorHex(-segment)).toBe(BRIDGE_NIGHT_PALETTE[BRIDGE_NIGHT_PALETTE.length - 1]);
  });
});

describe('sunset is not night-dark', () => {
  it('sun at the horizon keeps a bright warm dome and working light', () => {
    const sunset = resolveSkyMapping({
      daylightFactor: 0.2,
      twilightFactor: 0.95,
      cloudCoverPct: 10,
      cloudDarkness: 0.1,
      sunAttenuation: 0.9,
      altitudeDeg: 1,
    });
    const nightSky = resolveSkyMapping(night);
    expect(luminance(sunset.topHex)).toBeGreaterThan(luminance(nightSky.topHex) + 0.15);
    expect(luminance(sunset.horizonHex)).toBeGreaterThan(0.45);
    expect(sunset.dirIntensity).toBeGreaterThan(0.8);
    expect(sunset.hemiIntensity).toBeGreaterThan(nightSky.hemiIntensity + 0.2);
    // Warm horizon (red channel dominant) at sunset.
    expect(channels(sunset.horizonHex).r).toBeGreaterThan(channels(sunset.horizonHex).b);
  });
});
