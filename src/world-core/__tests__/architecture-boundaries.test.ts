import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const IMPORT_PATTERN =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function walkSourceFiles(relativeDir: string): string[] {
  const fullDir = path.join(REPO_ROOT, relativeDir);
  if (!fs.existsSync(fullDir)) return [];
  const results: string[] = [];
  const visit = (currentDir: string) => {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const nextPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        visit(nextPath);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        results.push(path.relative(REPO_ROOT, nextPath).split(path.sep).join('/'));
      }
    }
  };
  visit(fullDir);
  return results.sort();
}

function isTestOrStory(relativeFile: string): boolean {
  return relativeFile.includes('/__tests__/') || /\.(test|spec|stories)\.(ts|tsx)$/.test(relativeFile);
}

function extractImports(relativeFile: string): string[] {
  const source = fs.readFileSync(path.join(REPO_ROOT, relativeFile), 'utf8');
  const specifiers: string[] = [];
  for (const match of source.matchAll(IMPORT_PATTERN)) {
    const specifier = match[1] ?? match[2];
    if (specifier) specifiers.push(specifier);
  }
  return specifiers;
}

function collectViolations(relativeDir: string, mode: 'prod' | 'test', forbidden: RegExp): string[] {
  const violations: string[] = [];
  for (const file of walkSourceFiles(relativeDir)) {
    const testOrStory = isTestOrStory(file);
    if (mode === 'prod' && testOrStory) continue;
    if (mode === 'test' && !testOrStory) continue;
    if (file.endsWith('architecture-boundaries.test.ts')) continue;
    for (const specifier of extractImports(file)) {
      if (forbidden.test(specifier)) {
        violations.push(`${file} -> ${specifier}`);
      }
    }
  }
  return violations;
}

/**
 * Architecture guardrails enforcing the 5-layer dependency matrix documented in
 * `docs/architecture/BASE_ARCHITECTURE_BLUEPRINT.md`.
 *
 * - Hard rules MUST stay at 0 violations.
 * - Ratchet rules freeze pre-Phase-B coupling so legacy debt can only shrink.
 */
describe('Architecture layer boundaries', () => {
  it('hard rule: src/engine production code never imports React, Next, world-core, worlds, or modules', () => {
    const forbidden = /^(react|react-dom|next(\/|$)|@\/world-core(\/|$)|@\/worlds(\/|$)|@\/modules(\/|$))/;
    expect(collectViolations('src/engine', 'prod', forbidden)).toEqual([]);
  });

  it('hard rule: src/world-core production code never imports React, Next, Three.js, worlds, or modules', () => {
    const forbidden = /^(react|react-dom|next(\/|$)|three(\/|$)|@\/worlds(\/|$)|@\/modules(\/|$))/;
    expect(collectViolations('src/world-core', 'prod', forbidden)).toEqual([]);
  });

  it('hard rule: src/world-assets production code never imports React, Next, worlds, or modules', () => {
    const forbidden = /^(react|react-dom|next(\/|$)|@\/worlds(\/|$)|@\/modules(\/|$))/;
    expect(collectViolations('src/world-assets', 'prod', forbidden)).toEqual([]);
  });

  it('hard rule: src/worlds production code never imports React, Next, or UI modules', () => {
    const forbidden = /^(react|react-dom|next(\/|$)|@\/modules(\/|$))/;
    expect(collectViolations('src/worlds', 'prod', forbidden)).toEqual([]);
  });

  it('hard rule: WorldExplorer never deep-imports internal files under worlds/danang/* (only the @/worlds/danang facade)', () => {
    const deepDanangImports = collectViolations('src/modules/WorldExplorer', 'prod', /^@\/worlds\/danang\/.+/);
    expect(deepDanangImports).toEqual([]);
  });

  it('ratchet: engine and world-core unit tests must not add new cross-layer imports into worlds or modules', () => {
    const engineTestLeaks = collectViolations('src/engine', 'test', /^@\/(worlds|modules)(\/|$)/);
    const worldCoreTestLeaks = collectViolations('src/world-core', 'test', /^@\/(worlds|modules)(\/|$)/);
    expect(engineTestLeaks.length).toBeLessThanOrEqual(5);
    expect(worldCoreTestLeaks.length).toBeLessThanOrEqual(6);
  });
});
