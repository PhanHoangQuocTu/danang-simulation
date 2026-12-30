import * as THREE from 'three';
import type { PlayerRuntimeState } from '@/engine/core/type';
import type { SolarAstronomicalData } from '@/worlds/danang/environment/type';
import type { NormalizedWeatherState, WeatherEffectConfig } from '@/integrations/weather/type';
import { resolveSkyMapping } from '@/worlds/danang/environment/sky-mapping';
import type { createDaNangScene } from '@/worlds/danang/scene';

export function createEnvironmentSystem(world: ReturnType<typeof createDaNangScene>) {
  const {
    scene,
    fog,
    skyUniforms,
    skyDomeMesh,
    starField,
    starMat,
    sunOrb,
    sunOrbMat,
    moonOrb,
    moonOrbMat,
    cloudMat,
    cloudClusters,
    rainGeo,
    rainDropMeta,
    splashMesh,
    splashMat,
    splashSeeds,
    ambientLight,
    hemiLight,
    mainDirLight,
    terrainMat,
    lanternBulbMat,
    lanternLights,
    treeCrownGroups,
    grassBaseData,
    instancedGrass,
    dummy,
  } = world;
  const targetTopColor = new THREE.Color();
  const targetHorizonColor = new THREE.Color();
  const targetSunGlowColor = new THREE.Color();
  const targetSunLightColor = new THREE.Color();
  const targetHemiSkyColor = new THREE.Color();
  const targetHemiGroundColor = new THREE.Color();
  const targetFogColor = new THREE.Color();
  const targetCloudColor = new THREE.Color();

  // Sky/fog/cloud colours and light intensities come from the pure
  // resolveSkyMapping (sky-mapping.ts): bright tropical day, light
  // grey-blue overcast dome, dark night. Only light *tints* that the
  // mapping does not own stay here.
  const colorMoonlight = new THREE.Color(0x93c5fd);
  const colorNoonSun = new THREE.Color(0xfffbeb);
  const colorGoldenSun = new THREE.Color(0xfdba74);
  const colorHemiNightGround = new THREE.Color(0x0f172a);
  const colorHemiDayGround = new THREE.Color(0x4d7c0f);
  const colorLightningFlash = new THREE.Color(0xe0f2fe);

  const neutralUnavailableEffects: WeatherEffectConfig = {
    cloudCoverFloor: 42,
    cloudDarkness: 0.22,
    sunAttenuation: 0.78,
    fogMultiplier: 1.15,
    rainParticleCount: 0,
    rainFallSpeed: 0,
    groundWetness: 0.0,
    hasLightning: false,
  };

  // Base fog density comes from the scene (synthetic 0.0055, DEM
  // 0.00025). QA rendered 2026-12-28: this system used to hard-code
  // the synthetic density, fully fogging the 7.2 km DEM window a few
  // hundred metres out and hiding bridges/terminals at a distance.
  const baseFogDensity = fog.density;

  let lightningTimer = 6;
  let lightningFlashIntensity = 0;
  let grassBatchToggle = 0;
  // First update snaps straight to the mapped sky/light targets instead
  // of lerping from the scene seed colours, so the first rendered frame
  // (and every reload) already shows the correct time-of-day sky.
  let hasSnappedToEnvironment = false;

  return {
    update(
      dt: number,
      now: number,
      state: PlayerRuntimeState,
      solar: SolarAstronomicalData,
      weather: NormalizedWeatherState | null,
      rainQualityMultiplier = 1
    ) {
      // PART II: DYNAMIC ASTRONOMICAL DAY/NIGHT SKY & LIGHTING INTERPOLATION
      // ======================================================================
      const dayFactor = solar.daylightFactor;
      const twilight = solar.twilightFactor;

      const fx: WeatherEffectConfig = weather?.mapped.effects ?? neutralUnavailableEffects;

      const rawCloudCover = weather ? weather.cloudCover : neutralUnavailableEffects.cloudCoverFloor;
      const effectiveCloudPct = Math.max(rawCloudCover, fx.cloudCoverFloor);
      const cloudRatio = THREE.MathUtils.clamp(effectiveCloudPct / 100, 0, 1);

      const sky = resolveSkyMapping({
        daylightFactor: dayFactor,
        twilightFactor: twilight,
        cloudCoverPct: effectiveCloudPct,
        cloudDarkness: fx.cloudDarkness,
        sunAttenuation: fx.sunAttenuation,
        altitudeDeg: solar.altitudeDeg,
      });

      targetTopColor.setHex(sky.topHex);
      targetHorizonColor.setHex(sky.horizonHex);

      targetSunGlowColor.setHex(solar.phase === 'DAWN' ? 0xfdba74 : 0xf97316);

      const envLerp = hasSnappedToEnvironment ? 1 - Math.exp(-3.5 * dt) : 1;
      hasSnappedToEnvironment = true;
      skyUniforms.uTopColor.value.lerp(targetTopColor, envLerp);
      skyUniforms.uHorizonColor.value.lerp(targetHorizonColor, envLerp);
      skyUniforms.uSunGlowColor.value.lerp(targetSunGlowColor, envLerp);
      skyUniforms.uSunDirection.value.lerp(solar.sunDirection, envLerp);
      skyUniforms.uTwilightWeight.value = THREE.MathUtils.lerp(
        skyUniforms.uTwilightWeight.value,
        twilight * (1.0 - fx.cloudDarkness * 0.75),
        envLerp
      );

      skyDomeMesh.position.set(state.position.x, 0, state.position.z);
      starField.position.set(state.position.x, 0, state.position.z);

      const nightVisibility = (1.0 - dayFactor) * (1.0 - cloudRatio * 0.85);
      starMat.opacity = THREE.MathUtils.lerp(starMat.opacity, THREE.MathUtils.clamp(nightVisibility, 0, 0.9), envLerp);

      const celestialRadius = 185;
      sunOrb.position.set(
        state.position.x + solar.sunDirection.x * celestialRadius,
        solar.sunDirection.y * celestialRadius,
        state.position.z + solar.sunDirection.z * celestialRadius
      );
      sunOrb.visible = solar.altitudeDeg > -3.0 && cloudRatio < 0.92;
      sunOrbMat.color.setHex(twilight > 0.35 ? 0xfb923c : 0xfef08a);

      const moonDirX = -solar.sunDirection.x;
      const moonDirY = Math.max(0.38, -solar.sunDirection.y);
      const moonDirZ = -solar.sunDirection.z;
      moonOrb.position.set(
        state.position.x + moonDirX * celestialRadius,
        moonDirY * celestialRadius,
        state.position.z + moonDirZ * celestialRadius
      );
      moonOrbMat.opacity = THREE.MathUtils.lerp(
        moonOrbMat.opacity,
        (1.0 - dayFactor) * (1.0 - cloudRatio * 0.7),
        envLerp
      );

      const lightDist = 85;
      if (solar.altitudeDeg >= -1.5) {
        const clampedSunY = Math.max(0.14, solar.sunDirection.y);
        mainDirLight.position.set(
          state.position.x + solar.sunDirection.x * lightDist,
          state.position.y + clampedSunY * lightDist,
          state.position.z + solar.sunDirection.z * lightDist
        );
      } else {
        mainDirLight.position.set(
          state.position.x + moonDirX * lightDist,
          state.position.y + moonDirY * lightDist,
          state.position.z + moonDirZ * lightDist
        );
      }
      mainDirLight.target.position.copy(state.position);
      mainDirLight.target.updateMatrixWorld();

      if (fx.hasLightning) {
        lightningTimer -= dt;
        if (lightningTimer <= 0) {
          lightningFlashIntensity = 2.8 + Math.random() * 1.8;
          lightningTimer = 5.5 + Math.random() * 9.0;
        }
      }
      if (lightningFlashIntensity > 0) {
        lightningFlashIntensity = Math.max(0, lightningFlashIntensity - dt * 11.0);
      }

      // Lightning flashes add on top of the mapped daylight, never replace it.
      const targetDirIntensity = sky.dirIntensity + lightningFlashIntensity;

      mainDirLight.intensity = THREE.MathUtils.lerp(mainDirLight.intensity, targetDirIntensity, envLerp);

      targetSunLightColor
        .copy(colorMoonlight)
        .lerp(colorNoonSun, dayFactor)
        .lerp(colorGoldenSun, twilight * 0.75);
      mainDirLight.color.lerp(targetSunLightColor, envLerp);

      // Hemisphere sky tint follows the mapped horizon (pale blue clear,
      // light grey-blue overcast, warm twilight, dark night).
      targetHemiSkyColor.setHex(sky.horizonHex);
      targetHemiGroundColor.copy(colorHemiNightGround).lerp(colorHemiDayGround, dayFactor);

      hemiLight.color.lerp(targetHemiSkyColor, envLerp);
      hemiLight.groundColor.lerp(targetHemiGroundColor, envLerp);
      hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, sky.hemiIntensity, envLerp);

      ambientLight.intensity = THREE.MathUtils.lerp(
        ambientLight.intensity,
        sky.ambientIntensity + lightningFlashIntensity * 0.4,
        envLerp
      );

      targetFogColor.setHex(sky.fogHex);
      if (lightningFlashIntensity > 0.2) {
        targetFogColor.lerp(colorLightningFlash, 0.5);
      }
      fog.color.lerp(targetFogColor, envLerp);
      scene.background = fog.color;

      const targetFogDensity = baseFogDensity * fx.fogMultiplier;
      fog.density = THREE.MathUtils.lerp(fog.density, targetFogDensity, envLerp);

      // Same curve as the old 1 - smoothstep(altitude, -2, 6), now shared
      // with the bridge night palette via sky.nightFactor.
      const lanternActiveFactor = sky.nightFactor;
      lanternBulbMat.emissiveIntensity = THREE.MathUtils.lerp(
        lanternBulbMat.emissiveIntensity,
        lanternActiveFactor * 2.4,
        envLerp
      );
      lanternLights.forEach((ptLight) => {
        ptLight.intensity = THREE.MathUtils.lerp(ptLight.intensity, lanternActiveFactor * 2.2, envLerp);
      });

      const targetTerrainRoughness = THREE.MathUtils.lerp(0.88, 0.32, fx.groundWetness);
      const targetTerrainMetalness = THREE.MathUtils.lerp(0.04, 0.22, fx.groundWetness);
      terrainMat.roughness = THREE.MathUtils.lerp(terrainMat.roughness, targetTerrainRoughness, envLerp);
      terrainMat.metalness = THREE.MathUtils.lerp(terrainMat.metalness, targetTerrainMetalness, envLerp);

      // ======================================================================
      // PART III: REAL-TIME WIND, CLOUDS & RAIN PARTICLE SIMULATION
      // ======================================================================
      const windSpeedKmh = weather ? weather.windSpeed : 10.0;
      const windGustsKmh = weather ? weather.windGusts : 14.0;
      const windDirDeg = weather ? weather.windDirection : 90.0;

      const windTravelRad = ((windDirDeg + 180) * Math.PI) / 180;
      const windDirX = Math.sin(windTravelRad);
      const windDirZ = -Math.cos(windTravelRad);
      const windSpeedMs = windSpeedKmh / 3.6;

      targetCloudColor.setHex(sky.cloudHex);
      cloudMat.color.lerp(targetCloudColor, envLerp);

      cloudMat.opacity = THREE.MathUtils.lerp(cloudMat.opacity, sky.cloudOpacity, envLerp);

      const cloudDriftSpeed = Math.max(0.45, windSpeedMs * 0.45);
      const cloudScaleMultiplier = THREE.MathUtils.lerp(0.45, 0.9, cloudRatio);

      for (const item of cloudClusters) {
        const cGroup = item.group;
        cGroup.position.x += windDirX * cloudDriftSpeed * dt;
        cGroup.position.z += windDirZ * cloudDriftSpeed * dt;

        if (cGroup.position.x - state.position.x > 130) cGroup.position.x -= 260;
        if (cGroup.position.x - state.position.x < -130) cGroup.position.x += 260;
        if (cGroup.position.z - state.position.z > 130) cGroup.position.z -= 260;
        if (cGroup.position.z - state.position.z < -130) cGroup.position.z += 260;

        const desiredScale = item.baseScale * cloudScaleMultiplier;
        cGroup.scale.setScalar(THREE.MathUtils.lerp(cGroup.scale.x, desiredScale, envLerp));
      }

      let baseRainCount = fx.rainParticleCount;
      if (baseRainCount === 0 && weather && (weather.precipitation > 0 || weather.rain > 0 || weather.showers > 0)) {
        baseRainCount = 1400;
      }
      const activeRainDrops = Math.floor(baseRainCount * rainQualityMultiplier);

      rainGeo.setDrawRange(0, activeRainDrops * 2);
      if (activeRainDrops > 0) {
        const fallSpeed = fx.rainFallSpeed > 0 ? fx.rainFallSpeed : 18.0;
        const windDriftX = windDirX * windSpeedMs * 0.55;
        const windDriftZ = windDirZ * windSpeedMs * 0.55;
        const streakLen = 0.85;
        const streakTiltX = windDriftX * 0.045;
        const streakTiltZ = windDriftZ * 0.045;

        const posArray = (rainGeo.attributes.position as THREE.BufferAttribute).array as Float32Array;

        for (let i = 0; i < activeRainDrops; i++) {
          const drop = rainDropMeta[i];
          drop.y -= fallSpeed * drop.speedMult * dt;
          drop.x += windDriftX * dt;
          drop.z += windDriftZ * dt;

          if (drop.y < 0) {
            drop.y = 24 + Math.random() * 5;
            drop.x = (Math.random() - 0.5) * 52;
            drop.z = (Math.random() - 0.5) * 52;
          }
          if (drop.x > 26) drop.x -= 52;
          if (drop.x < -26) drop.x += 52;
          if (drop.z > 26) drop.z -= 52;
          if (drop.z < -26) drop.z += 52;

          const wx = state.position.x + drop.x;
          const wy = state.position.y + drop.y;
          const wz = state.position.z + drop.z;

          const baseIdx = i * 6;
          posArray[baseIdx] = wx;
          posArray[baseIdx + 1] = wy;
          posArray[baseIdx + 2] = wz;
          posArray[baseIdx + 3] = wx - streakTiltX;
          posArray[baseIdx + 4] = wy - streakLen;
          posArray[baseIdx + 5] = wz - streakTiltZ;
        }
        rainGeo.attributes.position.needsUpdate = true;
      }

      // Splash rings: expand/fade cycles on the ground while
      // raining, invisible otherwise (wet sheen handled above).
      const splashActive = activeRainDrops > 0;
      splashMat.opacity = THREE.MathUtils.lerp(splashMat.opacity, splashActive ? 0.55 : 0, envLerp);
      if (splashMat.opacity > 0.01) {
        const tSec = now / 1000;
        splashSeeds.forEach((seed, index) => {
          const cycle = (tSec * 1.6 + seed.phase) % 1;
          dummy.position.set(state.position.x + seed.dx, state.position.y + 0.06, state.position.z + seed.dz);
          dummy.rotation.set(0, 0, 0);
          const scale = 0.5 + cycle * 1.9;
          dummy.scale.set(scale, 1, scale);
          dummy.updateMatrix();
          splashMesh.setMatrixAt(index, dummy.matrix);
        });
        splashMesh.instanceMatrix.needsUpdate = true;
        dummy.scale.set(1, 1, 1);
      }

      const effectiveWindKmh = windSpeedKmh * 0.7 + windGustsKmh * 0.3;
      const windFreq = 1.6 + Math.min(effectiveWindKmh * 0.06, 2.8);
      const windTime = now * 0.001 * windFreq;
      const treeSwayAmp = THREE.MathUtils.clamp(0.015 + effectiveWindKmh * 0.0028, 0.015, 0.16);
      const grassSwayAmp = THREE.MathUtils.clamp(0.08 + effectiveWindKmh * 0.009, 0.08, 0.42);

      for (const tc of treeCrownGroups) {
        const wave = Math.sin(windTime + tc.phaseOffset + tc.x * 0.1 + tc.z * 0.1) * 0.7 + 0.3;
        tc.crown.rotation.z = -windDirX * treeSwayAmp * wave;
        tc.crown.rotation.x = windDirZ * treeSwayAmp * wave;
      }

      grassBatchToggle = (grassBatchToggle + 1) & 1;
      let grassMatrixMutated = false;
      for (let i = grassBatchToggle; i < grassBaseData.length; i += 2) {
        const g = grassBaseData[i];
        const dx = g.x - state.position.x;
        const dz = g.z - state.position.z;
        if (dx * dx + dz * dz < 1024) {
          const gustWave = Math.sin(windTime * 1.4 + g.x * 0.35 + g.z * 0.25) * 0.65 + 0.35;
          const swayX = windDirZ * grassSwayAmp * gustWave;
          const swayZ = -windDirX * grassSwayAmp * gustWave;
          dummy.position.set(g.x, g.y, g.z);
          dummy.rotation.set(swayX, g.rotY, swayZ);
          dummy.scale.set(1, g.scaleY, 1);
          dummy.updateMatrix();
          instancedGrass.setMatrixAt(i, dummy.matrix);
          grassMatrixMutated = true;
        }
      }
      if (grassMatrixMutated) {
        instancedGrass.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
