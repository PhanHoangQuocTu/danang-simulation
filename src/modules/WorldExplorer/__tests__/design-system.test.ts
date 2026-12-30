import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoFile = (relativePath: string) => readFileSync(resolve(process.cwd(), relativePath), 'utf8');

describe('WorldExplorer unified design system guardrails', () => {
  it('enforces zero hardcoded hex colors in src/styles/world-explorer.css', () => {
    const css = repoFile('src/styles/world-explorer.css');
    const hexMatches = css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    expect(hexMatches).toEqual([]);
  });

  it('bridges canonical shadcn/ui semantic variables inside .world-explorer in world-tokens.css', () => {
    const tokens = repoFile('src/styles/world-tokens.css');
    const requiredShadcnVars = [
      '--background:',
      '--foreground:',
      '--card:',
      '--card-foreground:',
      '--popover:',
      '--popover-foreground:',
      '--primary:',
      '--primary-foreground:',
      '--secondary:',
      '--secondary-foreground:',
      '--muted:',
      '--muted-foreground:',
      '--accent:',
      '--accent-foreground:',
      '--destructive:',
      '--border:',
      '--input:',
      '--ring:',
    ];
    for (const variable of requiredShadcnVars) {
      expect(tokens).toContain(variable);
    }
  });

  it('re-exports icons from lucide-react instead of duplicating raw inline SVG factories', () => {
    const icons = repoFile('src/modules/WorldExplorer/components/Icons.tsx');
    expect(icons).toContain("from 'lucide-react'");
    expect(icons).not.toContain('<svg');
    expect(icons).not.toContain('createSvgIcon');
  });

  it('builds HUD primitives on top of shared shadcn/ui components', () => {
    const primitives = repoFile('src/modules/WorldExplorer/components/hud/HudPrimitives.tsx');
    expect(primitives).toContain("from '@/components/ui/button'");
    expect(primitives).toContain("from '@/components/ui/badge'");
    expect(primitives).toContain("from '@/components/ui/dialog'");
    expect(primitives).toContain("from '@/components/ui/kbd'");
  });
});
