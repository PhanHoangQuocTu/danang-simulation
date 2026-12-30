import { describe, expect, it, vi } from 'vitest';
import { applyAssetManifestOverrides, DANANG_ASSET_MANIFEST_URL, fetchDaNangAssetManifest } from '../asset-manifest';
import { createDaNangAssetRegistry } from '../assets';

describe('Da Nang runtime asset manifest', () => {
  it('validates and applies glTF overrides while rejecting unknown asset ids honestly', () => {
    const registry = createDaNangAssetRegistry();
    const result = applyAssetManifestOverrides(registry, {
      version: 1,
      worldId: 'danang',
      overrides: [
        {
          assetId: 'danang.bridge.dragon',
          uri: '/assets/danang/models/dragon-bridge.glb',
          draco: true,
          scale: 1,
          offsetMeters: [0, 0.2, 0],
          provenance: 'In-house CAD model (MIT)',
        },
        {
          assetId: 'danang.nonexistent',
          uri: '/assets/danang/models/unknown.glb',
          provenance: 'Test',
        },
      ],
    });

    expect(result.applied).toHaveLength(1);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]?.assetId).toBe('danang.nonexistent');

    const upgraded = registry.require('danang.bridge.dragon');
    expect(upgraded.visual.kind).toBe('gltf');
    expect(upgraded.fallbackVisual?.kind).toBe('procedural');
  });

  it('rejects malformed manifests (bad URI extension or missing provenance)', () => {
    const registry = createDaNangAssetRegistry();
    expect(() =>
      applyAssetManifestOverrides(registry, {
        version: 1,
        worldId: 'danang',
        overrides: [
          {
            assetId: 'danang.bridge.dragon',
            uri: '/assets/danang/models/dragon-bridge.fbx',
            provenance: 'Test',
          },
        ],
      })
    ).toThrow();

    expect(() =>
      applyAssetManifestOverrides(registry, {
        version: 1,
        worldId: 'danang',
        overrides: [
          {
            assetId: 'danang.bridge.dragon',
            uri: '/assets/danang/models/dragon-bridge.glb',
            provenance: '   ',
          },
        ],
      })
    ).toThrow();
  });

  it('fetches manifest cleanly and returns null on 404 or network failure', async () => {
    const okFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ version: 1, worldId: 'danang', overrides: [] }),
    })) as unknown as typeof fetch;

    const manifest = await fetchDaNangAssetManifest(okFetch);
    expect(manifest).toEqual({ version: 1, worldId: 'danang', overrides: [] });
    expect(okFetch).toHaveBeenCalledWith(DANANG_ASSET_MANIFEST_URL, { cache: 'no-cache' });

    const notFoundFetch = vi.fn(async () => ({ ok: false, status: 404 })) as unknown as typeof fetch;
    expect(await fetchDaNangAssetManifest(notFoundFetch)).toBeNull();

    const failingFetch = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await fetchDaNangAssetManifest(failingFetch)).toBeNull();
  });
});
