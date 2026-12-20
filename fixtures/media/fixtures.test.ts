/**
 * @jest-environment node
 *
 * The media harness: every fixture is checked against manifest.json, using the same header
 * reader and import policy the app uses (src/core/image-header.ts). If a fixture is
 * regenerated or the import rules change, this is where it shows.
 */
/// <reference types="node" />
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

import { importDecision, sniffImage } from '@/core/image-header';

type Entry = {
  file: string;
  type: string;
  stored?: { width: number; height: number };
  orientation?: number;
  display?: { width: number; height: number };
  import: 'accept' | 'downscale' | 'reject';
};

const DIR = __dirname;
const manifest: { fixtures: Entry[] } = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8'));
const bytes = (file: string) => new Uint8Array(readFileSync(join(DIR, file)));

describe('fixture set', () => {
  it('lists every media file in the folder, and nothing that is missing', () => {
    const onDisk = readdirSync(DIR).filter((f) => !f.endsWith('.json') && !f.endsWith('.ts')).sort();
    expect(manifest.fixtures.map((f) => f.file).sort()).toEqual(onDisk);
  });

  it('stays small enough to commit and to copy onto a phone (under 100 KB each)', () => {
    manifest.fixtures.forEach((f) => expect(statSync(join(DIR, f.file)).size).toBeLessThan(100 * 1024));
  });
});

describe.each(manifest.fixtures)('$file', (f) => {
  const header = sniffImage(bytes(f.file));

  it(`is a ${f.type} file`, () => {
    expect(header.type).toBe(f.type);
  });

  if (f.stored) {
    it(`is stored at ${f.stored.width} × ${f.stored.height}`, () => {
      expect({ width: header.width, height: header.height }).toEqual(f.stored);
    });
  }

  if (f.orientation) {
    it(`has EXIF orientation ${f.orientation}`, () => {
      expect(header.orientation).toBe(f.orientation);
    });
  }

  if (f.display) {
    it(`displays at ${f.display.width} × ${f.display.height}`, () => {
      expect(header.display).toEqual(f.display);
    });
  }

  it(`is ${f.import === 'accept' ? 'accepted' : f.import === 'downscale' ? 'downscaled' : 'rejected'} on import`, () => {
    const decision = importDecision(header);
    expect(decision.action).toBe(f.import);
    if (decision.action === 'downscale') {
      expect(decision.to.width * decision.to.height).toBeLessThanOrEqual(50_000_000);
      expect(decision.to.width / decision.to.height).toBeCloseTo(decision.from.width / decision.from.height, 2);
    }
    if (decision.action === 'reject') expect(decision.reason.length).toBeGreaterThan(10);
  });
});
