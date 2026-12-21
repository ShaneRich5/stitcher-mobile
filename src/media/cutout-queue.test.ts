/**
 * The cutout queue with fake cutters: one photo at a time, in order, automatic retries for
 * errors, manual retries, and removal while a cutout is running.
 */
import type { CutoutJob, CutoutResult } from './cutout';
import { CutoutQueue, type CutoutQueueEvent } from './cutout-queue';

const ok = (job: CutoutJob): CutoutResult => ({
  ok: true,
  uri: `file:///cache/cutouts/${job.itemId}-${job.attempt}.png`,
  anchor: { x: 0.5, y: 0.5 },
  size: { width: 10, height: 20 },
});

const photo = (id: string) => ({ itemId: id, sourceUri: `file:///cache/imports/${id}.jpg` });

/** A queue that records its events and resolves `idle` as a promise. */
function setup(cutter: (job: CutoutJob) => Promise<CutoutResult>, autoRetries = 1) {
  const events: CutoutQueueEvent[] = [];
  let resolveIdle: () => void = () => {};
  let idle = new Promise<void>((r) => (resolveIdle = r));
  const queue = new CutoutQueue(
    cutter,
    (e) => {
      events.push(e);
      if (e.type === 'idle') {
        resolveIdle();
        idle = new Promise<void>((r) => (resolveIdle = r));
      }
    },
    autoRetries,
  );
  return { queue, events, idle: () => idle };
}

/** A cutter whose calls wait until released, to inspect the queue mid-run. */
function gatedCutter() {
  const calls: { job: CutoutJob; release: (r?: CutoutResult) => void; fail: (e: Error) => void }[] = [];
  const cutter = (job: CutoutJob) =>
    new Promise<CutoutResult>((resolve, reject) => {
      calls.push({ job, release: (r) => resolve(r ?? ok(job)), fail: reject });
    });
  return { cutter, calls };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('CutoutQueue', () => {
  it('cuts out photos one at a time, in the order they were added', async () => {
    const { cutter, calls } = gatedCutter();
    const { queue, events, idle } = setup(cutter);
    queue.add([photo('a'), photo('b')]);
    await flush();
    expect(calls.map((c) => c.job.itemId)).toEqual(['a']);
    expect(queue.cuttingId).toBe('a');
    expect(queue.waitingIds).toEqual(['b']);

    calls[0]!.release();
    await flush();
    expect(calls.map((c) => c.job.itemId)).toEqual(['a', 'b']);
    calls[1]!.release();
    const done = idle();
    await done;

    expect(events.map((e) => `${e.type}:${'itemId' in e ? e.itemId : ''}`)).toEqual([
      'started:a',
      'done:a',
      'started:b',
      'done:b',
      'idle:',
    ]);
    expect(events[0]).toMatchObject({ position: 1, total: 2 });
    expect(events.at(-1)).toEqual({ type: 'idle', done: 2, failed: 0 });
    expect(queue.cuttingId).toBeNull();
  });

  it('takes photos added while it runs at the end of the same run', async () => {
    const { cutter, calls } = gatedCutter();
    const { queue, events, idle } = setup(cutter);
    queue.add([photo('a')]);
    await flush();
    queue.add([photo('b'), photo('a')]); // 'a' is being cut out already: ignored
    calls[0]!.release();
    await flush();
    calls[1]!.release();
    await idle();
    expect(calls.map((c) => c.job.itemId)).toEqual(['a', 'b']);
    expect(events.find((e) => e.type === 'started' && e.itemId === 'b')).toMatchObject({ position: 2, total: 2 });
  });

  it('retries an unexpected error automatically, with a new attempt and file name', async () => {
    let calls = 0;
    const { queue, events, idle } = setup(async (job) => {
      calls++;
      if (job.attempt === 1) throw new Error('disk hiccup');
      return ok(job);
    });
    queue.add([photo('a')]);
    await idle();
    expect(calls).toBe(2);
    expect(events.find((e) => e.type === 'done')).toMatchObject({ attempt: 2, result: { uri: 'file:///cache/cutouts/a-2.png' } });
  });

  it('reports a retryable failure once the automatic retries run out', async () => {
    const { queue, events, idle } = setup(async () => {
      throw new Error('unreadable');
    }, 2);
    queue.add([photo('a')]);
    await idle();
    const failed = events.find((e) => e.type === 'failed');
    expect(failed).toMatchObject({ attempt: 3, retryable: true });
    expect(failed && 'reason' in failed && failed.reason).toContain('unreadable');
    expect(events.at(-1)).toEqual({ type: 'idle', done: 0, failed: 1 });
  });

  it('does not retry a failure the cutter reports (no subject), and passes its reason on', async () => {
    let calls = 0;
    const { queue, events, idle } = setup(async () => {
      calls++;
      return { ok: false, reason: 'No subject found', retryable: false };
    });
    queue.add([photo('a')]);
    await idle();
    expect(calls).toBe(1);
    expect(events.find((e) => e.type === 'failed')).toMatchObject({ reason: 'No subject found', retryable: false });
  });

  it('cuts a photo out again on a manual retry, as a new attempt', async () => {
    let fail = true;
    const { queue, events, idle } = setup(async (job) => (fail ? { ok: false, reason: 'nope', retryable: true } : ok(job)), 0);
    queue.add([photo('a')]);
    await idle();
    fail = false;
    queue.retry(photo('a'));
    await idle();
    expect(events.filter((e) => e.type === 'done')).toEqual([
      expect.objectContaining({ itemId: 'a', attempt: 2, result: expect.objectContaining({ uri: 'file:///cache/cutouts/a-2.png' }) }),
    ]);
  });

  it('drops a waiting photo that is removed', async () => {
    const { cutter, calls } = gatedCutter();
    const { queue, events, idle } = setup(cutter);
    queue.add([photo('a'), photo('b')]);
    await flush();
    queue.remove('b');
    calls[0]!.release();
    await idle();
    expect(calls.map((c) => c.job.itemId)).toEqual(['a']);
    expect(events.some((e) => 'itemId' in e && e.itemId === 'b')).toBe(false);
  });

  it('discards the result of a photo removed mid-cutout, handing back its file to delete', async () => {
    const { cutter, calls } = gatedCutter();
    const { queue, events, idle } = setup(cutter);
    queue.add([photo('a')]);
    await flush();
    queue.remove('a');
    calls[0]!.release();
    await idle();
    expect(events).toEqual([
      { type: 'started', itemId: 'a', position: 1, total: 1 },
      { type: 'discarded', itemId: 'a', uri: 'file:///cache/cutouts/a-1.png' },
      { type: 'idle', done: 0, failed: 0 },
    ]);
  });

  it('after dispose, reports only discarded files', async () => {
    const { cutter, calls } = gatedCutter();
    const { queue, events } = setup(cutter);
    queue.add([photo('a'), photo('b')]);
    await flush();
    queue.dispose();
    calls[0]!.release();
    await flush();
    await flush();
    expect(calls).toHaveLength(1);
    expect(events.map((e) => e.type)).toEqual(['started', 'discarded']);
    queue.add([photo('c')]);
    await flush();
    expect(calls).toHaveLength(1);
  });
});
