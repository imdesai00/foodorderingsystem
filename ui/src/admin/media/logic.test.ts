import { describe, expect, it } from 'vitest';
import { clampArea, formatBytes, frameAspect, MAX_BYTES, outputSize, RATIOS, ratioLabel, validateImageFile } from './logic';

describe('validateImageFile', () => {
  it('accepts jpeg, png and webp up to 5 MB', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) expect(validateImageFile({ type, size: 1000 })).toBeNull();
    expect(validateImageFile({ type: 'image/png', size: MAX_BYTES })).toBeNull();
  });
  it('rejects other types, oversize and empty files', () => {
    expect(validateImageFile({ type: 'image/gif', size: 10 })).toMatch(/JPEG, PNG or WebP/);
    expect(validateImageFile({ type: 'application/pdf', size: 10 })).toBeTruthy();
    expect(validateImageFile({ type: 'image/png', size: MAX_BYTES + 1 })).toMatch(/5 MB/);
    expect(validateImageFile({ type: 'image/png', size: 0 })).toBeTruthy();
  });
});

describe('crop math', () => {
  const free = RATIOS[0]!;
  it('frameAspect uses the chosen ratio, or the image own ratio for Original', () => {
    expect(frameAspect(RATIOS.find((r) => r.id === '16:9')!, { width: 100, height: 100 })).toBeCloseTo(16 / 9);
    expect(frameAspect(free, { width: 300, height: 200 })).toBeCloseTo(1.5);
    expect(frameAspect(free, null)).toBeCloseTo(4 / 3);
  });
  it('ratioLabel names known ratios', () => {
    expect(ratioLabel(4 / 3)).toBe('4:3');
    expect(ratioLabel(1)).toBe('1:1');
    expect(ratioLabel(2.5)).toBe('2.5:1');
  });
  it('clampArea keeps the rectangle inside the image in whole pixels', () => {
    expect(clampArea({ x: -3.2, y: 10.6, width: 500.4, height: 50 }, { width: 400, height: 300 })).toEqual({ x: 0, y: 11, width: 400, height: 50 });
    expect(clampArea({ x: 399.6, y: 0, width: 10, height: 10 }, { width: 400, height: 300 })).toEqual({ x: 399, y: 0, width: 1, height: 10 });
  });
  it('outputSize scales down to the max edge, never up, keeping the ratio', () => {
    expect(outputSize({ width: 1000, height: 500 })).toEqual({ width: 1000, height: 500 });
    expect(outputSize({ width: 4800, height: 2400 }, 2400)).toEqual({ width: 2400, height: 1200 });
    expect(outputSize({ width: 1, height: 1 }, 2400)).toEqual({ width: 1, height: 1 });
  });
  it('formatBytes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
