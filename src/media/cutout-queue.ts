/**
 * Cut out one photo at a time, as the web's collage-maker.tsx does (`runCutouts`): Vision is
 * heavy, and doing several at once would only make each slower and use more memory.
 *
 * Plain TypeScript with the cutter injected, so it's unit-tested with fakes
 * (cutout-queue.test.ts); the app passes `visionCutter` from ./cutout.
 *
 * - Photos added while it runs join the end of the queue.
 * - A cutter that *throws* (an unexpected error: file unreadable, disk full) is retried
 *   automatically, `autoRetries` times, each a new attempt with a new file name. A cutter that
 *   *returns* a failure (no subject, unsupported phone) isn't: trying again wouldn't help.
 * - `retry(id)` queues a failed (or finished) photo again, by hand, as the web's Retry button does.
 * - Removing a photo while it's being cut out lets the native call finish (it can't be stopped),
 *   then reports `discarded` with the file it wrote, so the caller can delete it.
 */
import type { CutoutResult, SubjectCutter } from './cutout';

export type QueuedPhoto = { itemId: string; sourceUri: string };

export type CutoutQueueEvent =
  /** `position` of `total` counts this run of the queue, for "Cutting out 2 of 5…". */
  | { type: 'started'; itemId: string; position: number; total: number }
  | { type: 'done'; itemId: string; attempt: number; result: Extract<CutoutResult, { ok: true }> }
  | { type: 'failed'; itemId: string; attempt: number; reason: string; retryable: boolean }
  /** The photo was removed while it was being cut out; `uri` is the orphaned file, if one was written. */
  | { type: 'discarded'; itemId: string; uri: string | null }
  /** The queue is empty again. Counts are for the run that just ended. */
  | { type: 'idle'; done: number; failed: number };

export class CutoutQueue {
  private pending: QueuedPhoto[] = [];
  private attempts = new Map<string, number>();
  private current: string | null = null;
  private running = false;
  /** Ids removed while being cut out: their result is discarded when it arrives. */
  private dropped = new Set<string>();
  private disposed = false;

  constructor(
    private readonly cutter: SubjectCutter,
    private readonly onEvent: (event: CutoutQueueEvent) => void,
    private readonly autoRetries = 1,
  ) {}

  /** The photo being cut out right now, or null. */
  get cuttingId(): string | null {
    return this.current;
  }

  /** Ids waiting their turn, in order. */
  get waitingIds(): string[] {
    return this.pending.map((p) => p.itemId);
  }

  /** Queue photos, in order. Ones already waiting or being cut out are ignored. */
  add(photos: QueuedPhoto[]): void {
    if (this.disposed) return;
    for (const photo of photos) {
      if (photo.itemId === this.current || this.pending.some((p) => p.itemId === photo.itemId)) continue;
      this.dropped.delete(photo.itemId);
      this.pending.push(photo);
    }
    void this.run();
  }

  /** Queue a photo again by hand (after a failure, or to redo a cutout). */
  retry(photo: QueuedPhoto): void {
    this.add([photo]);
  }

  /** Forget a photo: take it out of the queue, and discard its result if it's being cut out. */
  remove(itemId: string): void {
    this.pending = this.pending.filter((p) => p.itemId !== itemId);
    if (this.current === itemId) this.dropped.add(itemId);
    this.attempts.delete(itemId);
  }

  /** Forget every photo (start over). */
  clear(): void {
    for (const p of [...this.pending]) this.remove(p.itemId);
    if (this.current) this.remove(this.current);
  }

  /**
   * For when the screen goes away: forget everything, and from now on only report `discarded`
   * (so a cutout still being made gets its file deleted).
   */
  dispose(): void {
    this.clear();
    this.disposed = true;
  }

  private emit(event: CutoutQueueEvent): void {
    if (this.disposed && event.type !== 'discarded') return;
    this.onEvent(event);
  }

  private nextAttempt(itemId: string): number {
    const attempt = (this.attempts.get(itemId) ?? 0) + 1;
    this.attempts.set(itemId, attempt);
    return attempt;
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    let done = 0;
    let failed = 0;
    try {
      while (this.pending.length) {
        const photo = this.pending.shift()!;
        this.current = photo.itemId;
        this.emit({ type: 'started', itemId: photo.itemId, position: done + failed + 1, total: done + failed + 1 + this.pending.length });

        let attempt = 0;
        let outcome: CutoutResult | null = null;
        let lastError = '';
        for (let tries = 0; tries <= this.autoRetries && !outcome; tries++) {
          attempt = this.nextAttempt(photo.itemId);
          try {
            outcome = await this.cutter({ itemId: photo.itemId, sourceUri: photo.sourceUri, attempt });
          } catch (e) {
            lastError = e instanceof Error ? e.message : String(e);
          }
          if (this.dropped.has(photo.itemId)) break;
        }

        this.current = null;
        if (this.dropped.has(photo.itemId)) {
          this.dropped.delete(photo.itemId);
          this.emit({ type: 'discarded', itemId: photo.itemId, uri: outcome?.ok ? outcome.uri : null });
          continue;
        }
        if (outcome?.ok) {
          done++;
          this.emit({ type: 'done', itemId: photo.itemId, attempt, result: outcome });
        } else {
          failed++;
          this.emit({
            type: 'failed',
            itemId: photo.itemId,
            attempt,
            reason: outcome ? outcome.reason : `The cutout failed (${lastError || 'unknown error'}). Try again`,
            retryable: outcome ? outcome.retryable : true,
          });
        }
      }
    } finally {
      this.current = null;
      this.running = false;
    }
    this.emit({ type: 'idle', done, failed });
  }
}
