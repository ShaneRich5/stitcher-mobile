/**
 * GIF Maker (`/gif`): photos in, a looping GIF out, saved to Photos (ticket #1).
 *
 * The rules (timing, order, output size) are the web's, ported to src/core/gif-doc.ts; the export
 * plan and pixel work are in src/core/gif-frame.ts and gif-encode.ts; src/media/export-gif.ts runs
 * it. This screen holds the doc and the playback.
 *
 * RN notes for web devs:
 * - <View>/<Text>/<Pressable> instead of div/span/button; every string must be inside <Text>.
 * - There's no drag-and-drop in RN without a gesture library, so frames move with ◀ ▶ buttons.
 * - Playback is a plain `setTimeout` per frame, like the web: each frame waits exactly its
 *   `playbackDurations` entry, the same numbers the export writes into the GIF.
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DevFixtures } from '@/components/dev-fixtures';
import { GifPreview } from '@/components/gif-preview';
import {
  clearFrameDuration,
  createGifDoc,
  delayFromFps,
  duplicateFrame,
  fpsLabel,
  frameDuration,
  GIF_BACKGROUNDS,
  hasCustomTiming,
  letterboxedFrames,
  loopDurationMs,
  MAX_DELAY_MS,
  MIN_DELAY_MS,
  moveFrame,
  OUTPUT_SIZE_PRESETS,
  outputSize,
  playbackDurations,
  removeFrame,
  setFrameDuration,
  softFrames,
  SPEED_PRESETS,
  speedPresetFor,
  applyDurationToAll,
  type GifDoc,
  type GifFrame,
} from '@/core/gif-doc';
import { isSlowGif, MAX_GIF_FRAMES, planGifExport } from '@/core/gif-frame';
import { exportGif, type CancelToken, type GifExportProgress } from '@/media/export-gif';
import { pickFrames } from '@/media/gif-pick';
import { importFile, type ImportedPhoto, type ImportResult } from '@/media/import-photo';

const HOLD_STEP_MS = 100;
const LAST_HOLDS = [0, 500, 1000, 2000];
const randomId = () => Math.random().toString(36).slice(2, 8);

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(2).replace(/0$/, '')} s`;
}

function toFrame(photo: ImportedPhoto): GifFrame {
  return { id: photo.ref.id, name: photo.name, imageId: photo.ref.id, naturalWidth: photo.size.width, naturalHeight: photo.size.height };
}

export default function GifScreen() {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const columnWidth = Math.min(screenWidth - 48, 430);

  const [doc, setDoc] = useState<GifDoc>(createGifDoc);
  /** imageId → the app-copy file. Kept beside the doc so the doc stays plain, portable data. */
  const [uris, setUris] = useState<Record<string, string>>({});
  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [adding, setAdding] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState<GifExportProgress | null>(null);
  const [message, setMessage] = useState('Add photos in the order they should play.');
  const [needsSettings, setNeedsSettings] = useState(false);
  // A ref, not state: the export loop reads it between frames, and changing it shouldn't re-render.
  const cancel = useRef<CancelToken>({ cancelled: false });

  const count = doc.frames.length;
  const activeIndex = count ? Math.min(frameIndex, count - 1) : 0;
  const active = doc.frames[activeIndex] ?? null;
  const out = outputSize(doc.frames, doc.maxSize);
  const speed = speedPresetFor(doc.delayMs);
  const patch = (next: Partial<GifDoc>) => setDoc((d) => ({ ...d, ...next }));

  // Advance the preview, holding each frame for exactly as long as the export will (web parity:
  // gif-maker.tsx). Reverse plays the strip backwards, like the file.
  useEffect(() => {
    if (!playing || count < 2 || busy) return;
    const delay = Math.max(MIN_DELAY_MS, playbackDurations(doc)[activeIndex] ?? doc.delayMs);
    const id = setTimeout(() => {
      setFrameIndex((i) => {
        const at = Math.min(i, count - 1);
        return doc.reverse ? (at - 1 + count) % count : (at + 1) % count;
      });
    }, delay);
    return () => clearTimeout(id);
  }, [playing, count, activeIndex, doc, busy]);

  function addPhotos(photos: ImportedPhoto[]) {
    if (!photos.length) return;
    setUris((u) => ({ ...u, ...Object.fromEntries(photos.map((p) => [p.ref.id, p.ref.uri])) }));
    setDoc((d) => ({ ...d, frames: [...d.frames, ...photos.map(toFrame)].slice(0, MAX_GIF_FRAMES) }));
  }

  async function onAdd() {
    const room = MAX_GIF_FRAMES - count;
    if (room <= 0) {
      setMessage(`A GIF takes up to ${MAX_GIF_FRAMES} frames.`);
      return;
    }
    setAdding({ done: 0, total: 0 });
    try {
      const result = await pickFrames(room, (done, total) => setAdding({ done, total }));
      addPhotos(result.photos);
      if (result.failures.length) setMessage(`Skipped ${result.failures.length}: ${result.failures.join('; ')}`);
      else if (result.photos.length) setMessage(result.photos.some((p) => p.downscaled) ? 'Very large photos were reduced to 50 MP for editing.' : 'Tap a frame to change it.');
    } catch (e) {
      setMessage(`The photos couldn't be opened (${e instanceof Error ? e.message : 'unknown error'})`);
    } finally {
      setAdding(null);
    }
  }

  function onFixture(result: ImportResult) {
    if (result.ok) addPhotos([result.photo]);
    else if (!('cancelled' in result)) setMessage(result.reason);
  }

  const select = (i: number) => {
    setFrameIndex(i);
    setPlaying(false);
  };

  const move = (dir: -1 | 1) => {
    if (!active) return;
    setDoc((d) => moveFrame(d, active.id, dir));
    setFrameIndex(Math.max(0, Math.min(count - 1, activeIndex + dir)));
    setPlaying(false);
  };

  const remove = () => {
    if (!active) return;
    setDoc((d) => removeFrame(d, active.id));
    setFrameIndex(Math.max(0, Math.min(activeIndex, count - 2)));
  };

  const duplicate = () => {
    if (!active || count >= MAX_GIF_FRAMES) return;
    setDoc((d) => duplicateFrame(d, active.id, `${active.id}-${randomId()}`));
    setFrameIndex(activeIndex + 1);
    setPlaying(false);
  };

  const startOver = () => {
    setDoc(createGifDoc());
    setUris({});
    setFrameIndex(0);
    setPlaying(true);
    setMessage('Add photos in the order they should play.');
  };

  async function onExport() {
    if (!count || busy) return;
    cancel.current = { cancelled: false };
    setNeedsSettings(false);
    setPlaying(false);
    setBusy({ done: 0, total: count, phase: 'rendering' });
    const outcome = await exportGif(doc, uris, setBusy, cancel.current);
    setBusy(null);
    if (outcome.status === 'saved') setMessage(`GIF saved to Photos: ${outcome.frames} frames, ${(outcome.bytes / 1e6).toFixed(1)} MB.`);
    else if (outcome.status === 'cancelled') setMessage('Export cancelled. Nothing was saved.');
    else if (outcome.status === 'no-permission') {
      setNeedsSettings(true);
      setMessage('Stitcher needs permission to add photos. Allow it in Settings, then export again.');
    } else setMessage(outcome.reason);
  }

  const plan = count ? planGifExport(doc) : null;
  const bars = count ? letterboxedFrames(doc).length : 0;
  const soft = count ? softFrames(doc).length : 0;
  const hold = active ? frameDuration(doc, active) : doc.delayMs;
  const locked = !!busy || !!adding;

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={[styles.body, { width: columnWidth }]}>
        <View style={styles.header}>
          <Text style={styles.logo}>
            stitcher<Text style={{ color: '#ff6935' }}> /</Text>
          </Text>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to tools">
            <Text style={styles.badge}>← TOOLS</Text>
          </Pressable>
        </View>
        <Text style={styles.title}>Photos in.{'\n'}A loop out.</Text>
        <Text style={styles.subtitle}>Turn a handful of photos into a GIF.</Text>

        {count ? (
          <>
            <View style={styles.row}>
              <Text style={styles.label}>PREVIEW</Text>
              <Text style={styles.muted}>
                {out.width} × {out.height} · {seconds(loopDurationMs(doc))} loop
              </Text>
            </View>
            <GifPreview
              frames={doc.frames}
              uris={uris}
              activeIndex={activeIndex}
              out={out}
              background={doc.background}
              maxWidth={columnWidth}
              maxHeight={Math.max(240, screenHeight * 0.45)}
            />
            <View style={styles.transport}>
              <Pressable style={styles.round} disabled={count < 2} onPress={() => select((activeIndex - 1 + count) % count)} accessibilityLabel="Previous frame">
                <Text style={styles.control}>‹</Text>
              </Pressable>
              <Pressable style={[styles.round, styles.play]} disabled={count < 2} onPress={() => setPlaying(!playing)} accessibilityLabel={playing ? 'Pause' : 'Play'}>
                <Text style={styles.control}>{playing ? '❚❚' : '▶'}</Text>
              </Pressable>
              <Pressable style={styles.round} disabled={count < 2} onPress={() => select((activeIndex + 1) % count)} accessibilityLabel="Next frame">
                <Text style={styles.control}>›</Text>
              </Pressable>
              <Text style={styles.muted}>
                {activeIndex + 1} / {count}
              </Text>
            </View>
          </>
        ) : (
          <Pressable style={styles.empty} onPress={onAdd} disabled={locked} accessibilityRole="button">
            <Text style={styles.emptyText}>＋ Add photos</Text>
            <Text style={styles.muted}>Tap them in the order they should play</Text>
          </Pressable>
        )}

        {count > 0 && (
          <>
            <View style={styles.row}>
              <Text style={styles.label}>FRAMES</Text>
              <Pressable onPress={onAdd} disabled={locked || count >= MAX_GIF_FRAMES} accessibilityRole="button">
                <Text style={styles.link}>＋ Add</Text>
              </Pressable>
            </View>
            {/* A horizontal ScrollView is RN's overflow-x: auto. */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
              {doc.frames.map((f, i) => (
                <Pressable
                  key={f.id}
                  onPress={() => select(i)}
                  style={[styles.thumb, i === activeIndex && styles.thumbOn]}
                  accessibilityRole="button"
                  accessibilityLabel={`Frame ${i + 1}, ${seconds(frameDuration(doc, f))}`}
                  accessibilityState={{ selected: i === activeIndex }}>
                  <Image source={{ uri: uris[f.imageId] }} contentFit="cover" style={styles.thumbImage} />
                  <Text style={styles.thumbText}>
                    {i + 1}
                    {f.holdMs !== undefined ? ' ·' : ''}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {active && (
              <View style={styles.panel}>
                <View style={styles.frameRow}>
                  <Text style={styles.control}>Frame {activeIndex + 1}</Text>
                  <View style={styles.chips}>
                    <Chip label="◀" disabled={activeIndex === 0} onPress={() => move(-1)} a11y="Move frame earlier" />
                    <Chip label="▶" disabled={activeIndex === count - 1} onPress={() => move(1)} a11y="Move frame later" />
                    <Chip label="Copy" disabled={count >= MAX_GIF_FRAMES} onPress={duplicate} a11y="Duplicate frame" />
                    <Chip label="Remove" onPress={remove} a11y="Remove frame" />
                  </View>
                </View>
                <View style={styles.frameRow}>
                  <Text style={styles.muted}>
                    Hold {seconds(hold)}
                    {active.holdMs === undefined ? ' (speed)' : ''}
                  </Text>
                  <View style={styles.chips}>
                    <Chip label="−" disabled={hold <= MIN_DELAY_MS} onPress={() => setDoc((d) => setFrameDuration(d, active.id, hold - HOLD_STEP_MS))} a11y="Shorter hold" />
                    <Chip label="+" disabled={hold >= MAX_DELAY_MS} onPress={() => setDoc((d) => setFrameDuration(d, active.id, hold + HOLD_STEP_MS))} a11y="Longer hold" />
                    {active.holdMs !== undefined && <Chip label="Follow speed" onPress={() => setDoc((d) => clearFrameDuration(d, active.id))} />}
                  </View>
                </View>
              </View>
            )}
          </>
        )}

        <View style={styles.panel}>
          <Option
            label={`Speed · ${fpsLabel(doc.delayMs)}${hasCustomTiming(doc) ? ' · some frames hold longer' : ''}`}
            values={SPEED_PRESETS.map((p) => p.id)}
            selected={speed}
            render={(id) => SPEED_PRESETS.find((p) => p.id === id)!.label}
            // Like the web's speed tiles: picking a speed applies it to every frame.
            onSelect={(id) => setDoc((d) => applyDurationToAll(d, delayFromFps(SPEED_PRESETS.find((p) => p.id === id)!.fps)))}
          />
          <Option label="Hold last frame" values={LAST_HOLDS} selected={doc.holdLastMs} render={(ms) => (ms ? seconds(ms) : 'Off')} onSelect={(ms) => patch({ holdLastMs: ms })} />
          <Option label="Direction" values={[false, true]} selected={doc.reverse} render={(r) => (r ? 'Reverse' : 'Forward')} onSelect={(r) => patch({ reverse: r })} />
          <Option label="Loop" values={[false, true]} selected={doc.loopOnce} render={(once) => (once ? 'Play once' : 'Forever')} onSelect={(once) => patch({ loopOnce: once })} />
          <Option label="Size (long edge)" values={[...OUTPUT_SIZE_PRESETS]} selected={doc.maxSize} render={(n) => `${n}px`} onSelect={(n) => patch({ maxSize: n })} />
          <View style={styles.option}>
            <Text style={styles.control}>Background{bars ? ` · shows behind ${bars} ${bars === 1 ? 'frame' : 'frames'}` : ''}</Text>
            <View style={styles.chips}>
              {GIF_BACKGROUNDS.map((b) => (
                <Pressable
                  key={b.value}
                  onPress={() => patch({ background: b.value })}
                  style={[styles.swatch, { backgroundColor: b.value }, doc.background === b.value && styles.swatchOn]}
                  accessibilityRole="button"
                  accessibilityLabel={b.label}
                  accessibilityState={{ selected: doc.background === b.value }}
                />
              ))}
            </View>
          </View>
        </View>

        {soft > 0 && <Text style={styles.warning}>{soft === 1 ? 'One photo is' : `${soft} photos are`} smaller than the GIF, so they may look soft.</Text>}
        {plan && isSlowGif(plan) && <Text style={styles.warning}>A long, large GIF takes a while to make on a phone. A smaller size is quicker.</Text>}

        {adding ? (
          <View style={styles.progress}>
            <ActivityIndicator color="#ff6935" />
            <Text style={styles.control}>{adding.total ? `Adding ${Math.min(adding.done + 1, adding.total)} of ${adding.total}…` : 'Opening Photos…'}</Text>
          </View>
        ) : busy ? (
          <View style={styles.progress}>
            <ActivityIndicator color="#ff6935" />
            <Text style={styles.control}>{busy.phase === 'rendering' ? `Making frame ${Math.min(busy.done + 1, busy.total)} of ${busy.total}…` : 'Saving to Photos…'}</Text>
            {busy.phase === 'rendering' && (
              <Pressable onPress={() => (cancel.current.cancelled = true)} accessibilityRole="button">
                <Text style={styles.cancel}>Cancel</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <Pressable disabled={!count} style={[styles.export, !count && { opacity: 0.4 }]} onPress={onExport} accessibilityRole="button">
            <Text style={styles.exportText}>Save GIF to Photos ↗</Text>
          </Pressable>
        )}

        {/* accessibilityLiveRegion: VoiceOver/TalkBack read this out when it changes. */}
        <Text accessibilityLiveRegion="polite" style={styles.caption}>
          {message}
        </Text>
        {needsSettings && (
          <Pressable onPress={() => Linking.openSettings()}>
            <Text style={[styles.caption, { color: '#ff8b60' }]}>Open Settings</Text>
          </Pressable>
        )}
        {count > 0 && !locked && (
          <Pressable onPress={startOver} accessibilityRole="button">
            <Text style={[styles.caption, { color: '#ff8b60' }]}>Start over</Text>
          </Pressable>
        )}

        {__DEV__ && <DevFixtures onPick={(uri, name) => importFile(uri, name).then(onFixture)} />}

        <Text style={styles.footer}>Made on your phone. Kept on your phone.{'\n'}No account. No uploads.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Chip({ label, onPress, disabled, a11y }: { label: string; onPress: () => void; disabled?: boolean; a11y?: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.chip, disabled && { opacity: 0.35 }]} accessibilityRole="button" accessibilityLabel={a11y ?? label}>
      <Text style={styles.control}>{label}</Text>
    </Pressable>
  );
}

/** A labelled row of choice chips (the Carousel screen's pattern). `selected` may match none. */
function Option<T>({ label, values, selected, render, onSelect }: { label: string; values: T[]; selected: T | null; render: (v: T) => string; onSelect: (v: T) => void }) {
  return (
    <View style={styles.option}>
      <Text style={styles.control}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {values.map((v) => (
          <Pressable
            key={render(v)}
            onPress={() => onSelect(v)}
            style={[styles.chip, v === selected && styles.active]}
            accessibilityRole="button"
            accessibilityState={{ selected: v === selected }}>
            <Text style={styles.control}>{render(v)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#171512' },
  body: { alignSelf: 'center', paddingVertical: 24, paddingBottom: 48 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 36 },
  logo: { fontSize: 30, fontWeight: '800', color: '#f6f0e8', letterSpacing: -1.5 },
  badge: { color: '#a79b8f', fontSize: 10, letterSpacing: 2, borderWidth: 1, borderColor: '#494039', padding: 8, borderRadius: 20 },
  title: { color: '#f6f0e8', fontSize: 40, lineHeight: 43, fontWeight: '600', letterSpacing: -2 },
  subtitle: { color: '#aaa096', fontSize: 15, marginTop: 12, marginBottom: 28 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, marginTop: 4 },
  label: { color: '#b8ada2', fontSize: 10, letterSpacing: 2 },
  muted: { color: '#92867b', fontSize: 12 },
  link: { color: '#ff8b60', fontSize: 14, fontWeight: '600' },
  warning: { color: '#ffb38f', fontSize: 12, marginTop: 10 },
  empty: { height: 260, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: '#5b4f45', alignItems: 'center', justifyContent: 'center', gap: 8 },
  emptyText: { color: '#f3e9df', fontSize: 18 },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginVertical: 14 },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: '#494039', alignItems: 'center', justifyContent: 'center' },
  play: { backgroundColor: '#332c26' },
  strip: { gap: 8, paddingBottom: 4 },
  thumb: { width: 64, borderRadius: 10, borderWidth: 2, borderColor: 'transparent', overflow: 'hidden', backgroundColor: '#24201c' },
  thumbOn: { borderColor: '#ff6935' },
  thumbImage: { width: 60, height: 60 },
  thumbText: { color: '#d8cdc2', fontSize: 11, textAlign: 'center', paddingVertical: 3 },
  panel: { padding: 16, backgroundColor: '#24201c', borderRadius: 18, marginTop: 16, gap: 14 },
  frameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  option: { gap: 8 },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: '#332c26' },
  active: { backgroundColor: '#8c4028' },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: '#494039' },
  swatchOn: { borderColor: '#ff6935' },
  control: { color: '#f3e9df', fontSize: 14 },
  progress: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 16, marginTop: 14, borderRadius: 15, backgroundColor: '#24201c' },
  cancel: { color: '#ff8b60', fontSize: 14, fontWeight: '600' },
  export: { backgroundColor: '#ff6935', padding: 19, alignItems: 'center', borderRadius: 15, marginTop: 14 },
  exportText: { color: '#20140e', fontWeight: '700', fontSize: 16 },
  caption: { color: '#a99c90', fontSize: 12, textAlign: 'center', marginVertical: 14, lineHeight: 18 },
  footer: { color: '#786f65', fontSize: 11, textAlign: 'center', lineHeight: 19, marginTop: 28 },
});
