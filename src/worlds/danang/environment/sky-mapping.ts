/**
 * Pure sky / weather / bridge-night colour mapping for the Da Nang scene.
 *
 * No THREE, no DOM: plain hex numbers in, plain hex numbers out, so the
 * daytime-realism guarantees below are unit-testable without a renderer.
 *
 * Why this exists (live check 2026-12-29 11:04, fair 25°C in Da Nang, panel
 * 24°C / cloud 81% / WMO 3 overcast): the scene rendered a dark navy sky
 * with heavy grey clouds at midday. The old inline mapping stacked four
 * darkenings on top of each other — a saturated navy day zenith
 * (0x1d4ed8), a 0.65–0.7 lerp toward slate grey for overcast, a second
 * storm-slate lerp driven by cloudDarkness even in daytime, and sun
 * attenuation multiplied by a further cloud-cover factor — while
 * hemisphere/ambient stayed low. Real tropical overcast at noon is the
 * opposite: a bright, near-white grey-blue dome with soft diffuse light
 * from everywhere and only a weakened directional key.
 *
 * Guarantees (asserted in __tests__/sky-mapping.test.ts):
 * - Clear noon zenith is light blue, never navy (red channel >= 0x2e).
 * - Overcast noon horizon is light grey-blue (luminance > 0.55) and the
 *   top stays light too; storm daytime greys further but never to navy.
 * - Directional intensity: clear noon >= 2.0, overcast noon >= 0.9
 *   (diffuse dome light via hemi/ambient rises as the key weakens).
 * - Night top is dark and nightFactor is 1 once the sun is below -2°.
 */

export interface SkyMappingInput {
  /** 0 at night .. 1 in full daylight (solar.daylightFactor). */
  daylightFactor: number;
  /** 0 .. 1, peaking with the sun near the horizon (solar.twilightFactor). */
  twilightFactor: number;
  /** Effective cloud cover, percent 0..100 (already floored by weather fx). */
  cloudCoverPct: number;
  /** Weather-effect cloud darkness 0..1 (WMO 3 overcast = 0.38, storm = 0.78). */
  cloudDarkness: number;
  /** Weather-effect sun attenuation 0..1 (clear = 1, WMO 3 overcast = 0.56). */
  sunAttenuation: number;
  /** Solar altitude in degrees; drives nightFactor. */
  altitudeDeg: number;
}

export interface SkyMapping {
  topHex: number;
  horizonHex: number;
  fogHex: number;
  cloudHex: number;
  dirIntensity: number;
  hemiIntensity: number;
  ambientIntensity: number;
  cloudOpacity: number;
  /** 0 in daytime .. 1 at night (sun below -2°); bridge/lantern lights key off this. */
  nightFactor: number;
}

/**
 * Night bridge light palette, in cycle order: gold, blue, green, pink/red,
 * purple — the colour-changing LED wash seen on Da Nang's Han River bridges
 * (Dragon Bridge / Han River Bridge) after dark.
 */
export const BRIDGE_NIGHT_PALETTE: readonly number[] = [0xffb340, 0x3399ff, 0x2ee66b, 0xff4d6d, 0x9b5cff];

/** Seconds for one full pass through BRIDGE_NIGHT_PALETTE. */
export const BRIDGE_NIGHT_CYCLE_SECONDS = 40;

/**
 * 0 while the sun is up (>= 6°), ramping smoothly through twilight to 1
 * once it is below -2°. Same curve the lantern system already used, so
 * bridge lights and lanterns come on together at dusk.
 */
export function nightFactorFromAltitude(altitudeDeg: number): number {
  const alt = Number.isFinite(altitudeDeg) ? altitudeDeg : -90;
  return smoothstep(clamp01((6 - alt) / 8));
}

/**
 * Bridge LED colour at a point in the palette cycle, smoothly interpolated
 * (smoothstep-eased) between adjacent palette entries. `offsetSeconds`
 * phase-shifts a bridge/segment so neighbouring spans are not in lockstep.
 * At elapsed+offset = 0 the colour is exactly palette[0] (gold); halfway
 * through the first segment it is the exact gold/blue midpoint.
 */
export function bridgeNightColorHex(elapsedSeconds: number, offsetSeconds = 0): number {
  const total =
    (Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0) + (Number.isFinite(offsetSeconds) ? offsetSeconds : 0);
  const cycle = BRIDGE_NIGHT_CYCLE_SECONDS;
  const wrapped = ((total % cycle) + cycle) % cycle;
  const segmentSeconds = cycle / BRIDGE_NIGHT_PALETTE.length;
  const segment = Math.floor(wrapped / segmentSeconds);
  const frac = smoothstep((wrapped - segment * segmentSeconds) / segmentSeconds);
  const from = BRIDGE_NIGHT_PALETTE[segment];
  const to = BRIDGE_NIGHT_PALETTE[(segment + 1) % BRIDGE_NIGHT_PALETTE.length];
  return lerpHex(from, to, frac);
}

export function resolveSkyMapping(input: SkyMappingInput): SkyMapping {
  // Solar altitude is authoritative for daylight: a caller passing a
  // stale/zero daylightFactor while the sun is high (live-weather race,
  // reload ordering) must never produce a night-dark noon sky. Mirrors
  // solar.ts daylightFactor = smoothstep(altitude, -6, 18), so consistent
  // inputs are unchanged; at altitude > 18° daylight is forced to 1.
  const altitudeDaylight = Number.isFinite(input.altitudeDeg) ? smoothstep(clamp01((input.altitudeDeg + 6) / 24)) : 0;
  // Sunset floor: with the sun at the horizon (altitude ~0-2°,
  // twilight ~1) daylightFactor is only ~0.16-0.25, which lerped
  // the dome almost to night navy while the real sky is still
  // bright orange/blue. Twilight warmth therefore floors the
  // effective daylight so sunset never reads night-dark; true
  // night (altitude < -6°, twilight ~0) is unaffected.
  const twilightDaylightFloor = clamp01(finiteOr(input.twilightFactor, 0)) * 0.55;
  const daylight = Math.max(clamp01(finiteOr(input.daylightFactor, 0)), altitudeDaylight, twilightDaylightFloor);
  // Likewise twilight warmth cannot darken/tint a high-sun sky.
  const twilight =
    clamp01(finiteOr(input.twilightFactor, 0)) * (1 - smoothstep(clamp01((finiteOr(input.altitudeDeg, -90) - 12) / 8)));
  const cloudRatio = clamp01(finiteOr(input.cloudCoverPct, 0) / 100);
  const cloudDarkness = clamp01(finiteOr(input.cloudDarkness, 0));
  const sunAttenuation = clamp01(finiteOr(input.sunAttenuation, 1));
  const nightFactor = nightFactorFromAltitude(input.altitudeDeg);

  // Overcast greying only bites once cover is genuinely heavy: scattered
  // cloud (WMO 2, ~48%) keeps a blue sky, 81–88% (WMO 3) is a grey dome.
  const overcast = smoothstep(clamp01((cloudRatio - 0.45) / 0.5));
  // Storm greying is separate and stronger, but capped well short of navy:
  // WMO 3 darkness (0.38) contributes nothing here, thunderstorm (0.78) most.
  const storm = smoothstep(clamp01((cloudDarkness - 0.45) / 0.4)) * overcast;
  // Cloud mutes sunset warmth instead of letting orange punch through grey.
  const twilightWarmth = twilight * (1 - 0.55 * overcast);

  // --- Colours -------------------------------------------------------------
  // Day palettes are deliberately light: tropical midday zenith is a bright
  // blue, and an overcast noon dome is light grey-blue, brightest at the
  // horizon. Overcast/storm blends are scaled by daylight so a cloudy night
  // stays night-dark instead of being lightened toward the day greys.
  let topHex = lerpHex(PALETTE.nightTop, PALETTE.clearTop, daylight);
  topHex = lerpHex(topHex, PALETTE.overcastTop, overcast * daylight * 0.92);
  topHex = lerpHex(topHex, PALETTE.stormTop, storm * daylight * 0.85);
  topHex = lerpHex(topHex, PALETTE.twilightTop, twilightWarmth * 0.45);

  let horizonHex = lerpHex(PALETTE.nightHorizon, PALETTE.clearHorizon, daylight);
  horizonHex = lerpHex(horizonHex, PALETTE.overcastHorizon, overcast * daylight * 0.92);
  horizonHex = lerpHex(horizonHex, PALETTE.stormHorizon, storm * daylight * 0.85);
  horizonHex = lerpHex(horizonHex, PALETTE.twilightHorizon, twilightWarmth * 0.75);

  // Fog tracks the horizon so distant geometry melts into the sky, a touch
  // deeper than the horizon itself to keep some aerial perspective.
  let fogHex = lerpHex(PALETTE.nightFog, PALETTE.clearFog, daylight);
  fogHex = lerpHex(fogHex, PALETTE.overcastFog, overcast * daylight * 0.92);
  fogHex = lerpHex(fogHex, PALETTE.stormFog, storm * daylight * 0.85);
  fogHex = lerpHex(fogHex, PALETTE.twilightFog, twilightWarmth * 0.55);

  // Clouds are lit from above: white in sun, light grey under overcast,
  // mid grey only in a real storm — never the old slate at midday.
  let cloudHex = lerpHex(PALETTE.nightCloud, PALETTE.clearCloud, daylight);
  cloudHex = lerpHex(cloudHex, PALETTE.overcastCloud, overcast * daylight * 0.9);
  cloudHex = lerpHex(cloudHex, PALETTE.stormCloud, storm * daylight * 0.85);
  cloudHex = lerpHex(cloudHex, PALETTE.twilightCloud, twilightWarmth * 0.4);

  // --- Light intensities ----------------------------------------------------
  // One attenuation curve, not stacked multipliers: sunAttenuation is bent
  // (power > 1) so overcast keeps a soft key light while a thunderstorm
  // genuinely dims. The 0.25 floor is the diffuse daylight that remains
  // even when the sun disc is fully hidden.
  const dayDir = 2.5 * (0.25 + 0.75 * sunAttenuation ** 2.2) * (1 - 0.12 * overcast);
  const moonDir = 0.38 * (1 - 0.5 * cloudRatio * (0.4 + 0.6 * cloudDarkness));
  const dirIntensity = lerp(moonDir, dayDir, daylight);

  // As the directional key weakens under cloud, dome light takes over:
  // hemi/ambient rise with overcast so the scene stays bright and flat
  // like real overcast instead of just getting darker.
  const dayHemi = 0.92 + 0.28 * overcast - 0.25 * storm;
  const hemiIntensity = lerp(0.3, dayHemi, daylight) + twilightWarmth * 0.08;

  const dayAmbient = 0.36 + 0.22 * overcast - 0.1 * storm;
  const ambientIntensity = lerp(0.18, dayAmbient, daylight);

  return {
    topHex,
    horizonHex,
    fogHex,
    cloudHex,
    dirIntensity,
    hemiIntensity,
    ambientIntensity,
    // Strictly monotonic in cover: barely-there wisps to a near-solid deck.
    cloudOpacity: 0.14 + 0.78 * cloudRatio,
    nightFactor,
  };
}

const PALETTE = {
  nightTop: 0x070d1a,
  nightHorizon: 0x1c2b45,
  nightFog: 0x131e30,
  nightCloud: 0x2a3648,

  clearTop: 0x4f9be0,
  clearHorizon: 0xd9f0fb,
  clearFog: 0xcfe9f7,
  clearCloud: 0xffffff,

  overcastTop: 0x93aec2,
  overcastHorizon: 0xc7d5df,
  overcastFog: 0xbfcfdb,
  overcastCloud: 0xe6ebef,

  stormTop: 0x71859a,
  stormHorizon: 0xaebfca,
  stormFog: 0xa3b4c0,
  stormCloud: 0x9fb0bd,

  twilightTop: 0x46508a,
  twilightHorizon: 0xf59a56,
  twilightFog: 0xd9a37e,
  twilightCloud: 0xf2b28a,
} as const;

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpHex(fromHex: number, toHex: number, t: number): number {
  const k = clamp01(t);
  const r = Math.round(lerp((fromHex >> 16) & 0xff, (toHex >> 16) & 0xff, k));
  const g = Math.round(lerp((fromHex >> 8) & 0xff, (toHex >> 8) & 0xff, k));
  const b = Math.round(lerp(fromHex & 0xff, toHex & 0xff, k));
  return (r << 16) | (g << 8) | b;
}
