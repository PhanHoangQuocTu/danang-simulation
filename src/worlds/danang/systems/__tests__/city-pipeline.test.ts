import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ResourceScope } from '@/engine/core/resources';
import { createDaNangAssetRegistry, createDaNangCityPipeline, createDaNangWorldDefinition } from '@/worlds/danang';
import type { GisLayerResult } from '../../gis-layer';

describe('Da Nang city pipeline and composition root', () => {
  it('registers all four city systems in deterministic priority order and steps them cleanly', () => {
    const scene = new THREE.Scene();
    const scope = new ResourceScope();
    const sprite = scope.own(new THREE.Texture());
    const terrainMat = scope.own(new THREE.MeshStandardMaterial({ color: 0xffffff }));
    const dragonMat = scope.own(new THREE.MeshStandardMaterial());
    const hanMat = scope.own(new THREE.MeshStandardMaterial());
    const hanSwingGroup = new THREE.Group();
    const barrierArm = new THREE.Group();
    const trafficUpdate = vi.fn();

    const gisLayer = {
      traffic: { update: trafficUpdate, positions: () => [] },
      bachDang: null,
      eastBank: null,
      bridgeDeckSurfaces: [],
      routeColliders: [],
      nga6Colliders: [],
      bridgeNight: {
        dragonMaterial: dragonMat,
        hanMaterial: hanMat,
        dragonReflection: null,
        hanReflection: null,
        dragonHead: { x: 2790, y: 38, z: -365 },
        hanSwing: hanSwingGroup,
        hanSwingBaseRotationY: 0,
        hanSwingPivot: { x: 2600, z: -1500, deckY: 16 },
        hanBarriers: [barrierArm],
      },
    } as unknown as GisLayerResult;

    const player = { position: { x: 2610, y: 16, z: -1500 }, rotationY: 0, cameraYaw: 0 };
    const params = new URLSearchParams('show=swing&swing=0.5');

    const city = createDaNangCityPipeline({
      scene,
      scope,
      spriteTexture: sprite,
      terrainMat,
      gisLayer,
      rideables: [],
      player,
      showOverride: 'fire',
      getClock: () => ({ dayOfWeek: 6, fractionalHours: 23 }),
      getLightingState: () => ({ nightFactor: 1, duskFactor: 1, wetness: 0.5 }),
      getUrlParams: () => params,
    });

    expect(city.pipeline.listIds()).toEqual([
      'danang:dragon-show',
      'danang:traffic',
      'danang:han-swing',
      'danang:night-lighting',
    ]);

    city.pipeline.update(0.016, 1000);

    expect(city.getShowPhase()).toBe('fire');
    expect(trafficUpdate).toHaveBeenCalledTimes(1);
    expect(city.getHanSwingAngleRad()).toBeGreaterThan(0);
    expect(hanSwingGroup.rotation.y).toBeCloseTo(city.getHanSwingAngleRad(), 5);
    expect(player.rotationY).toBeCloseTo(city.getHanSwingAngleRad(), 5);
    expect(dragonMat.emissiveIntensity).toBeCloseTo(0.5, 5);
    expect(terrainMat.color.r).toBeCloseTo(1 - 0.5 * 0.38, 5);

    city.pipeline.dispose();
    scope.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('exposes WorldDefinition and AssetSwapRegistry ready for glTF landmark upgrades', () => {
    const worldDef = createDaNangWorldDefinition();
    expect(worldDef.id).toBe('danang');
    expect(worldDef.defaultSpawnId).toBe('bach-dang-promenade');
    expect(worldDef.spawns.length).toBeGreaterThanOrEqual(2);

    const assets = createDaNangAssetRegistry();
    expect(assets.require('danang.bridge.dragon').visual.kind).toBe('procedural');
    const upgraded = assets.overrideVisual('danang.bridge.dragon', {
      kind: 'gltf',
      uri: '/assets/danang/dragon-bridge.glb',
      draco: true,
    });
    expect(upgraded.visual.kind).toBe('gltf');
    expect(upgraded.fallbackVisual?.kind).toBe('procedural');
  });

  it('keeps Dragon Bridge warm gold during sunset dusk instead of tinting it green before night', () => {
    const scene = new THREE.Scene();
    const scope = new ResourceScope();
    const sprite = scope.own(new THREE.Texture());
    const terrainMat = scope.own(new THREE.MeshStandardMaterial({ color: 0xffffff }));
    const dragonMat = scope.own(new THREE.MeshStandardMaterial({ emissive: 0x000000 }));
    const hanMat = scope.own(new THREE.MeshStandardMaterial({ emissive: 0x000000 }));
    const waterUpdate = vi.fn();

    const gisLayer = {
      traffic: null,
      bachDang: null,
      eastBank: null,
      bridgeDeckSurfaces: [],
      routeColliders: [],
      nga6Colliders: [],
      bridgeNight: {
        dragonMaterial: dragonMat,
        hanMaterial: hanMat,
        dragonReflection: null,
        hanReflection: null,
        dragonHead: null,
        hanSwing: null,
        hanSwingBaseRotationY: 0,
        hanSwingPivot: null,
        hanBarriers: [],
      },
    } as unknown as GisLayerResult;

    const city = createDaNangCityPipeline({
      scene,
      scope,
      spriteTexture: sprite,
      terrainMat,
      gisLayer,
      pbrWater: {
        material: scope.own(new THREE.MeshStandardMaterial()),
        update: waterUpdate,
        dispose: () => undefined,
      },
      rideables: [],
      player: { position: { x: 0, y: 0, z: 0 }, rotationY: 0, cameraYaw: 0 },
      showOverride: null,
      getClock: () => ({ dayOfWeek: 3, fractionalHours: 16.9 }),
      getLightingState: () => ({ nightFactor: 0, duskFactor: 0.85, wetness: 0 }),
      getUrlParams: () => null,
    });

    city.pipeline.update(0.016, 16_000);
    // Warm gold has stronger red channel than green/blue; never neon green at sunset.
    expect(dragonMat.emissive.r).toBeGreaterThan(dragonMat.emissive.b * 2);
    expect(dragonMat.emissiveIntensity).toBeCloseTo(0.85 * 0.12, 4);
    expect(hanMat.emissiveIntensity).toBe(0);
    expect(waterUpdate).toHaveBeenCalledTimes(1);

    city.pipeline.dispose();
    scope.dispose();
  });
});
