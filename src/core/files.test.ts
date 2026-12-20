import {
  cleanupPlan,
  exportReducer,
  extensionOf,
  importCopyPath,
  isAppOwned,
  isReadableFile,
  joinPath,
  newJobId,
  outputPath,
  retryExport,
  safeName,
  spaceProblem,
  startExport,
  type ExportEvent,
  type ExportJob,
  type MediaRef,
} from './files';

const CACHE = 'file:///var/mobile/Containers/Data/Application/ABC/Library/Caches/';
const run = (job: ExportJob, ...events: ExportEvent[]) => events.reduce(exportReducer, job);

describe('MediaRef kinds', () => {
  const refs: MediaRef[] = [
    { kind: 'library-asset', id: 'a', assetId: 'PH-1', uri: 'ph://PH-1' },
    { kind: 'app-copy', id: 'b', uri: 'file:///c/imports/b.heic', sourceAssetId: 'PH-1' },
    { kind: 'temp-output', id: 'c', uri: 'file:///c/exports/j/slide-01.jpg', jobId: 'j' },
    { kind: 'completed', id: 'd', uri: 'file:///c/exports/j/slide-01.jpg', jobId: 'j', savedAssetId: 'PH-2' },
  ];

  it('never treats a Photos library asset as a readable or deletable file', () => {
    expect(refs.map(isReadableFile)).toEqual([false, true, true, true]);
    expect(refs.map(isAppOwned)).toEqual([false, true, true, true]);
  });
});

describe('paths', () => {
  it('joins with single slashes and keeps file://', () => {
    expect(joinPath(CACHE, '/exports/', 'job')).toBe(
      'file:///var/mobile/Containers/Data/Application/ABC/Library/Caches/exports/job',
    );
  });

  it('normalizes extensions, including iPhone HEIC and uppercase names', () => {
    expect(extensionOf('IMG_0001.HEIC')).toBe('heic');
    expect(extensionOf('photo.JPEG')).toBe('jpg');
    expect(extensionOf('clip.mov')).toBe('mov');
    expect(extensionOf('no-extension')).toBe('bin');
    expect(extensionOf('weird.exe')).toBe('bin');
  });

  it('makes any name safe for a file path', () => {
    expect(safeName('Café trip / day 1?')).toBe('Cafe-trip-day-1');
    expect(safeName('../../etc/passwd')).toBe('etc-passwd');
    expect(safeName('   ')).toBe('file');
  });

  it('puts imports and exports in separate, predictable folders', () => {
    expect(importCopyPath(CACHE, 'abc', 'IMG_1.HEIC')).toMatch(/\/Caches\/imports\/abc\.heic$/);
    expect(outputPath(CACHE, 'job-1', 'slide-01_r1_c2.jpg')).toMatch(/\/Caches\/exports\/job-1\/slide-01_r1_c2\.jpg$/);
  });

  it('gives every export attempt a unique, time-sorted job id', () => {
    const at = new Date(2026, 11, 20, 10, 14, 3);
    expect(newJobId(at, () => 'k3f9')).toBe('20261220-101403-k3f9');
    const a = newJobId(at, () => 'aaaa');
    const b = newJobId(at, () => 'bbbb');
    expect(a).not.toBe(b);
    expect(outputPath(CACHE, a, 'slide-01.jpg')).not.toBe(outputPath(CACHE, b, 'slide-01.jpg'));
  });
});

describe('export lifecycle', () => {
  const job = () => startExport(CACHE, 'job-1');
  const file = (name: string) => outputPath(CACHE, 'job-1', name);

  it('records files written into its own folder, once each', () => {
    const j = run(job(), { type: 'file-written', uri: file('slide-01.jpg') }, { type: 'file-written', uri: file('slide-01.jpg') });
    expect(j.files).toEqual([file('slide-01.jpg')]);
    expect(() => run(job(), { type: 'file-written', uri: 'file:///somewhere/else.jpg' })).toThrow(/outside its folder/);
  });

  it('deletes nothing while running, and the whole folder on cancel', () => {
    const running = run(job(), { type: 'file-written', uri: file('slide-01.jpg') });
    expect(cleanupPlan(running).deleteDir).toBeNull();
    const cancelled = run(running, { type: 'cancelled' });
    expect(cleanupPlan(cancelled).deleteDir).toBe(job().dir);
  });

  it('ignores late events after the job ended (e.g. a file finishing after cancel)', () => {
    const cancelled = run(job(), { type: 'cancelled' }, { type: 'file-written', uri: file('late.jpg') }, { type: 'finished' });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.files).toEqual([]);
  });

  it('keeps files while the share sheet is open, then cleans up', () => {
    const shared = run(
      job(),
      { type: 'file-written', uri: file('photo-in-photo.mp4') },
      { type: 'rendered' },
      { type: 'share-opened' },
      { type: 'finished' },
    );
    expect(shared.status).toBe('done');
    expect(cleanupPlan(shared).deleteDir).toBeNull();
    expect(cleanupPlan(exportReducer(shared, { type: 'share-closed' })).deleteDir).toBe(shared.dir);
  });

  it('never lists saved Photos assets for deletion: they outlive temp cleanup', () => {
    const saved = run(
      job(),
      { type: 'file-written', uri: file('slide-01.jpg') },
      { type: 'rendered' },
      { type: 'saved-to-photos', assetId: 'PH-NEW-1' },
      { type: 'finished' },
    );
    const plan = cleanupPlan(saved);
    expect(plan.deleteDir).toBe(saved.dir);
    expect(plan.keepAssetIds).toEqual(['PH-NEW-1']);
    expect(plan.deleteDir).not.toContain('PH-NEW-1');
  });

  it('retries with a fresh folder and cleans up the failed attempt', () => {
    const failed = run(job(), { type: 'file-written', uri: file('slide-01.jpg') }, { type: 'failed', error: 'Disk full' });
    expect(failed.error).toBe('Disk full');
    const { job: next, deleteDir } = retryExport(CACHE, failed, 'job-2');
    expect(deleteDir).toBe(failed.dir);
    expect(next.dir).not.toBe(failed.dir);
    expect(next.files).toEqual([]);
    expect(() => retryExport(CACHE, failed, 'job-1')).toThrow(/new job id/);
    expect(() => retryExport(CACHE, job(), 'job-3')).toThrow(/running/);
  });
});

describe('free space', () => {
  const MB = 1024 * 1024;
  it('allows an export with room to spare', () => {
    expect(spaceProblem(5000 * MB, 10 * MB)).toBeNull();
  });
  it('explains, in MB, when the phone is too full', () => {
    expect(spaceProblem(150 * MB, 10 * MB)).toBe(
      'Not enough free space: this export needs about 220 MB and the iPhone has 150 MB free. Free up some space and try again',
    );
  });
  it("doesn't block when free space is unknown", () => {
    expect(spaceProblem(NaN, 10 * MB)).toBeNull();
  });
});
