import { z } from 'zod';

const identifierSchema = z.string().trim().min(1).max(120);

export const proceduralAssetSourceSchema = z.strictObject({
  kind: z.literal('procedural'),
  factoryId: identifierSchema,
  params: z.record(z.string(), z.union([z.string(), z.number().finite(), z.boolean()])).optional(),
});

export const gltfAssetSourceSchema = z.strictObject({
  kind: z.literal('gltf'),
  uri: z
    .string()
    .startsWith('/assets/')
    .refine((value) => value.endsWith('.glb') || value.endsWith('.gltf'), 'glTF URI must end with .glb or .gltf'),
  draco: z.boolean().optional(),
  ktx2: z.boolean().optional(),
  scale: z.number().positive().finite().optional(),
});

export const assetSourceSchema = z.discriminatedUnion('kind', [proceduralAssetSourceSchema, gltfAssetSourceSchema]);

export const assetCategorySchema = z.enum([
  'landmark',
  'bridge',
  'building',
  'prop',
  'vegetation',
  'vehicle',
  'character',
  'water',
]);

export const colliderProfileSchema = z.enum(['none', 'box', 'cylinder', 'segment', 'mesh-bounds']);

export const assetSpecSchema = z.strictObject({
  id: identifierSchema,
  version: z.number().int().positive(),
  category: assetCategorySchema,
  sourceId: identifierSchema,
  visual: assetSourceSchema,
  fallbackVisual: proceduralAssetSourceSchema.optional(),
  colliderProfile: colliderProfileSchema,
  lodDistancesMeters: z
    .array(z.number().positive().finite())
    .refine(
      (distances) => distances.every((value, index) => index === 0 || value > distances[index - 1]!),
      'LOD distances must be strictly increasing'
    )
    .optional(),
});

export type ProceduralAssetSource = z.infer<typeof proceduralAssetSourceSchema>;
export type GltfAssetSource = z.infer<typeof gltfAssetSourceSchema>;
export type AssetSource = z.infer<typeof assetSourceSchema>;
export type AssetCategory = z.infer<typeof assetCategorySchema>;
export type ColliderProfile = z.infer<typeof colliderProfileSchema>;
export type AssetSpec = z.infer<typeof assetSpecSchema>;

/**
 * Decouples visual representation (procedural placeholder vs real .glb model)
 * from placement, collision and gameplay logic. Any registered asset can be
 * upgraded to a real glTF visual at runtime/config time without modifying
 * zone builders or collision geometry.
 */
export class AssetSwapRegistry {
  private readonly specs = new Map<string, AssetSpec>();
  private readonly visualOverrides = new Map<string, AssetSource>();

  register(rawSpec: AssetSpec): AssetSpec {
    const spec = assetSpecSchema.parse(rawSpec);
    if (this.specs.has(spec.id)) {
      throw new Error(`Duplicate AssetSpec id: ${spec.id}`);
    }
    this.specs.set(spec.id, spec);
    return spec;
  }

  overrideVisual(assetId: string, rawVisual: AssetSource): AssetSpec {
    const base = this.specs.get(assetId);
    if (!base) throw new Error(`Cannot override unknown AssetSpec: ${assetId}`);
    const visual = assetSourceSchema.parse(rawVisual);
    this.visualOverrides.set(assetId, visual);
    return this.require(assetId);
  }

  clearVisualOverride(assetId: string): boolean {
    return this.visualOverrides.delete(assetId);
  }

  get(assetId: string): AssetSpec | null {
    const base = this.specs.get(assetId);
    if (!base) return null;
    const override = this.visualOverrides.get(assetId);
    if (!override) return base;
    return {
      ...base,
      visual: override,
      fallbackVisual: base.fallbackVisual ?? (base.visual.kind === 'procedural' ? base.visual : undefined),
    };
  }

  require(assetId: string): AssetSpec {
    const resolved = this.get(assetId);
    if (!resolved) throw new Error(`Unknown AssetSpec: ${assetId}`);
    return resolved;
  }

  list(): AssetSpec[] {
    return Array.from(this.specs.keys()).map((id) => this.require(id));
  }

  listByCategory(category: AssetCategory): AssetSpec[] {
    return this.list().filter((spec) => spec.category === category);
  }
}
