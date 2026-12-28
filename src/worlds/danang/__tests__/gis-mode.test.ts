import { describe, expect, it } from 'vitest';
import { resolveGisMode } from '../gis-mode';

describe('GIS mode selection (real default since 2026-12-28)', () => {
  it('defaults to real GIS for an empty or missing query', () => {
    expect(resolveGisMode('')).toBe('real');
    expect(resolveGisMode('?foo=bar')).toBe('real');
    expect(resolveGisMode('?landmark=cau-rong')).toBe('real');
  });

  it('keeps ?gis=real working and opts out only for the exact ?gis=off value', () => {
    expect(resolveGisMode('?gis=real')).toBe('real');
    expect(resolveGisMode('?terrain=dem&gis=real')).toBe('real');
    expect(resolveGisMode('?gis=off')).toBe('off');
    expect(resolveGisMode('?terrain=dem&gis=off')).toBe('off');
    expect(resolveGisMode('?gis=REAL')).toBe('real');
    expect(resolveGisMode('?gis=')).toBe('real');
  });

  it('keeps GIS quiet for the explicit synthetic opt-out unless explicitly requested', () => {
    expect(resolveGisMode('?terrain=synthetic')).toBe('off');
    expect(resolveGisMode('?terrain=synthetic&gis=real')).toBe('real');
    expect(resolveGisMode('?terrain=synthetic&gis=off')).toBe('off');
  });
});
