import { z } from 'zod';
import { gltfAssetSourceSchema, type AssetSwapRegistry } from '@/world-core/contracts/asset';

export const DANANG_ASSET_MANIFEST_URL = '/assets/danang/manifest.json';

export const assetManifestOverrideSchema = z.strictObject({
  assetId: z.string().trim().min(1).max(120),
  uri: gltfAssetSourceSchema.shape.uri,
  draco: z.boolean().optional(),
  ktx2: z.boolean().optional(),
  scale: z.number().positive().finite().optional(),
  /** Optional local anchor offset (meters) to fine-tune model pivot alignment. */
  offsetMeters: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]).optional(),
  /** Optional Y-axis rotation adjustment (radians). */
  rotationYRad: z.number().finite().optional(),
  /** Mandatory provenance/license note for any external 3D model. */
  provenance: z.string().trim().min(1).max(300),
});

export const assetManifestSchema = z.strictObject({
  version: z.literal(1),
  worldId: z.literal('danang'),
  overrides: z.array(assetManifestOverrideSchema),
});

export type AssetManifestOverride = z.infer<typeof assetManifestOverrideSchema>;
export type DaNangAssetManifest = z.infer<typeof assetManifestSchema>;

export interface ManifestApplyResult {
  readonly applied: readonly AssetManifestOverride[];
  readonly rejected: readonly { readonly assetId: string; readonly reason: string }[];
}

/**
 * Validates a static asset manifest and applies its glTF visual overrides to
 * the given `AssetSwapRegistry`. Unknown asset ids are rejected honestly
 * instead of silently ignored or throwing away valid sibling overrides.
 */
export function applyAssetManifestOverrides(registry: AssetSwapRegistry, rawManifest: unknown): ManifestApplyResult {
  const manifest = assetManifestSchema.parse(rawManifest);
  const applied: AssetManifestOverride[] = [];
  const rejected: { readonly assetId: string; readonly reason: string }[] = [];

  for (const entry of manifest.overrides) {
    if (!registry.get(entry.assetId)) {
      rejected.push({ assetId: entry.assetId, reason: `Unknown AssetSpec id: ${entry.assetId}` });
      continue;
    }
    registry.overrideVisual(entry.assetId, {
      kind: 'gltf',
      uri: entry.uri,
      draco: entry.draco,
      ktx2: entry.ktx2,
      scale: entry.scale,
    });
    applied.push(entry);
  }

  return { applied, rejected };
}

function canFetchAssetManifest(): boolean {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  return true;
}

/**
 * Fetches `/assets/danang/manifest.json` in browser sessions. Returns `null`
 * cleanly when running in non-HTTP environments (SSR/jsdom) or when absent.
 */
export async function fetchDaNangAssetManifest(
  fetchImpl?: typeof fetch,
  url: string = DANANG_ASSET_MANIFEST_URL
): Promise<DaNangAssetManifest | null> {
  if (!fetchImpl && !canFetchAssetManifest()) return null;
  const activeFetch = fetchImpl ?? fetch;
  try {
    const response = await activeFetch(url, { cache: 'no-cache' });
    if (!response.ok) return null;
    const raw: unknown = await response.json();
    return assetManifestSchema.parse(raw);
  } catch {
    return null;
  }
}
