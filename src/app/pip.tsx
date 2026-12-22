/**
 * Photo in Photo (`/pip`): photos nested in windows, zoomed through, exported as an MP4 (#8).
 *
 * All the timing, camera and drawing math is in src/core (pip.ts, ported from the web, and
 * pip-frame.ts, the web's drawPipFrame as data). This screen holds the choices, plays the
 * preview frame by frame from the same plan the exporter renders, and hands the export to
 * src/media/encode-video.ts.
 *
 * RN notes for web devs:
 * - No <input type="range"> in React Native core. The scrubber below is a plain <View> using the
 *   "responder" system (onResponderGrant/Move ≈ pointerdown/pointermove with capture).
 * - requestAnimationFrame exists and works like the browser's. The preview re-renders only when
 *   the frame number changes (at most `fps` times a second), and setState with the same value is
 *   skipped by React.
 * - `__DEV__` is true only in development builds (like process.env.NODE_ENV !== 'production').
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';

import { DevFixtures } from '@/components/dev-fixtures';
import { PipPreview } from '@/components/pip-preview';
import { pipFileName } from '@/core/files';
import { FORMAT_PRESETS } from '@/core/formats';
import {
  applyInsetToAll,
  aspectPresetFor,
  createPipDoc,
  exportBlocker,
  INSET_PLACEMENTS,
  INSET_PRESETS,
  moveItem,
  PIP_PACES,
  pipFrameTimes,
  pipPaceFor,
  placeWindows,
  removeItem,
  resizeDoc,
  sizeFor,
  type InsetPlacement,
  type PipDoc,
} from '@/core/pip';
import { pipFramePlan, pipVideoSpec } from '@/core/pip-frame';
import { makePipItem, photosLeft, PIP_MAX_PHOTOS, PIP_MIN_PHOTOS } from '@/core/pip-items';
import { ENCODER_UNAVAILABLE, exportVideo, nativeVideoEncoder, type CancelToken, type VideoProgress } from '@/media/encode-video';
import { importFile, type ImportedPhoto, type ImportResult } from '@/media/import-photo';
import { pickPhotos } from '@/media/pick-photos';

/** Window sizes, smallest first (the web's Quick presets, all centered before placement). */
const SIZES = [...INSET_PRESETS].sort((a, b) => a.inset.scale - b.inset.scale);
const PLACEMENTS: { id: InsetPlacement; label: string }[] = [{ id: 'varied', label: 'Varied' }, ...INSET_PLACEMENTS.map((p) => ({ id: p.id, label: p.label }))];

/** Every window at `scale`, then placed. Same as the web: size presets reset, placement re-applies. */
function setWindows(doc: PipDoc, scale: number, placement: InsetPlacement): PipDoc {
  const sized = applyInsetToAll(doc, { x: 0.5, y: 0.5, scale });
  return placeWindows(sized, sized.items.map((i) => i.id), placement);
}

export default function PipScreen() {
  const { width: screenWidth } = useWindowDimensions();
  const viewWidth = Math.min(screenWidth - 48, 430);

  const [doc, setDoc] = useState<PipDoc>(createPipDoc);
  const [photos, setPhotos] = useState<Record<string, ImportedPhoto>>({});
  const [windowScale, setWindowScale] = useState(0.14); // the web's first-import window ("Tiny")
  const [placement, setPlacement] = useState<InsetPlacement>('varied');
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState<VideoProgress | null>(null);
  const [message, setMessage] = useState(`Pick ${PIP_MIN_PHOTOS}–${PIP_MAX_PHOTOS} photos. Each one opens a window onto the next.`);
  const [needsSettings, setNeedsSettings] = useState(false);
  const [failed, setFailed] = useState(false);
  // Refs, not state: read by loops (export, animation) without causing re-renders.
  const cancel = useRef<CancelToken>({ cancelled: false });
  const frameRef = useRef(0);
  const [barWidth, setBarWidth] = useState(1);

  const times = useMemo(() => pipFrameTimes(doc), [doc]);
  const frameCount = times.length;
  const shown = Math.min(frame, frameCount - 1);
  const uris = useMemo(() => Object.fromEntries(Object.entries(photos).map(([id, p]) => [id, p.ref.uri])), [photos]);
  const ops = useMemo(() => pipFramePlan(doc, times[shown] ?? 0, (id) => id in uris), [doc, times, shown, uris]);

  const blocker = exportBlocker(doc, (id) => id in uris) ?? (nativeVideoEncoder ? null : ENCODER_UNAVAILABLE);
  const format = aspectPresetFor(doc.width, doc.height);
  const pace = pipPaceFor(doc);

  // Playback: advance by wall-clock time, one export frame at a time.
  useEffect(() => {
    if (!playing) return;
    const origin = Date.now() - (frameRef.current * 1000) / doc.fps;
    let raf = 0;
    const tick = () => {
      const i = Math.floor(((Date.now() - origin) * doc.fps) / 1000);
      if (i >= frameCount && !doc.loop) {
        frameRef.current = frameCount - 1;
        setFrame(frameCount - 1);
        setPlaying(false);
        return;
      }
      frameRef.current = i % frameCount;
      setFrame(frameRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, doc, frameCount]);

  // Leaving the screen mid-export cancels it (and the export cleans up its temp folder).
  useEffect(() => () => void (cancel.current.cancelled = true), []);

  function seek(i: number) {
    const next = Math.max(0, Math.min(frameCount - 1, i));
    frameRef.current = next;
    setFrame(next);
  }

  function togglePlay() {
    if (!playing && shown >= frameCount - 1) seek(0);
    setPlaying(!playing);
  }

  function edit(change: (d: PipDoc) => PipDoc) {
    setDoc(change);
    setFailed(false);
  }

  function addImported(imported: ImportedPhoto[], problems: string[]) {
    const room = photosLeft(doc.items.length);
    const added = imported.slice(0, room);
    if (added.length) {
      setPhotos((p) => ({ ...p, ...Object.fromEntries(added.map((photo) => [photo.ref.id, photo])) }));
      edit((d) => ({
        ...d,
        items: [
          ...d.items,
          ...added.map((photo) =>
            makePipItem({ id: photo.ref.id, name: photo.name, width: photo.size.width, height: photo.size.height }, { scale: windowScale, placement }),
          ),
        ],
      }));
      seek(0);
    }
    const downscaled = added.filter((p) => p.downscaled).length;
    const notes = [
      ...problems,
      ...(imported.length > added.length ? [`Only ${PIP_MAX_PHOTOS} photos fit, so ${imported.length - added.length} weren't added.`] : []),
      ...(downscaled ? [`${downscaled} very large ${downscaled === 1 ? 'photo was' : 'photos were'} reduced to 50 MP.`] : []),
    ];
    if (notes.length) setMessage(notes.join('\n'));
    else if (added.length) setMessage('Press play to preview, then save the video.');
  }

  async function onAdd() {
    setImporting(true);
    try {
      const result = await pickPhotos(photosLeft(doc.items.length));
      if (!result.cancelled) addImported(result.photos, result.problems);
    } catch {
      setMessage("Couldn't open the photo picker. Try again.");
    } finally {
      setImporting(false);
    }
  }

  function onFixture(result: ImportResult) {
    if (result.ok) addImported([result.photo], []);
    else if (!('cancelled' in result)) setMessage(result.reason);
  }

  async function onExport() {
    if (blocker) return;
    setPlaying(false);
    setNeedsSettings(false);
    setFailed(false);
    cancel.current = { cancelled: false };
    let spec;
    try {
      const sources = Object.fromEntries(
        Object.entries(photos).map(([id, p]) => [id, { uri: p.ref.uri, naturalWidth: p.size.width, naturalHeight: p.size.height }]),
      );
      spec = pipVideoSpec(doc, sources);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
      return;
    }
    setBusy({ phase: 'encoding', done: 0, total: spec.frameCount });
    const outcome = await exportVideo(spec, pipFileName(), setBusy, cancel.current);
    setBusy(null);
    if (outcome.status === 'saved') setMessage(`Video saved to Photos (${outcome.frameCount} frames, ${(outcome.frameCount / doc.fps).toFixed(1)} s).`);
    else if (outcome.status === 'cancelled') setMessage('Export cancelled. Nothing was saved.');
    else if (outcome.status === 'no-permission') {
      setNeedsSettings(true);
      setMessage('Stitcher needs permission to add videos to Photos. Allow it in Settings, then save again.');
    } else {
      setFailed(outcome.status === 'failed');
      setMessage(outcome.reason);
    }
  }

  const seconds = (frames: number) => (frames / doc.fps).toFixed(1);
  const canAdd = photosLeft(doc.items.length) > 0 && !busy && !importing;

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={[styles.body, { width: viewWidth }]}>
        <View style={styles.header}>
          <Text style={styles.logo}>
            stitcher<Text style={{ color: '#ff6935' }}> /</Text>
          </Text>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to tools">
            <Text style={styles.badge}>← TOOLS</Text>
          </Pressable>
        </View>
        <Text style={styles.title}>Photo in Photo.</Text>
        <Text style={styles.subtitle}>Each photo hides the next one in a window. Zoom through them all.</Text>

        {doc.items.length ? (
          <>
            <PipPreview ops={ops} width={doc.width} height={doc.height} viewWidth={viewWidth} uris={uris} />
            <View style={styles.transport}>
              <Pressable onPress={togglePlay} style={styles.play} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'}>
                <Text style={styles.control}>{playing ? '❚❚' : '▶'}</Text>
              </Pressable>
              <View
                style={styles.scrub}
                onLayout={(e) => setBarWidth(Math.max(1, e.nativeEvent.layout.width))}
                accessibilityRole="adjustable"
                accessibilityLabel="Scrub"
                accessibilityValue={{ min: 0, max: frameCount - 1, now: shown }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={(e) => seek(shown + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
                // Responder system: claim the touch, keep it from the ScrollView, follow the finger.
                onStartShouldSetResponder={() => true}
                onMoveShouldSetResponder={() => true}
                onResponderTerminationRequest={() => false}
                onResponderGrant={(e) => {
                  setPlaying(false);
                  seek(Math.round((e.nativeEvent.locationX / barWidth) * (frameCount - 1)));
                }}
                onResponderMove={(e) => seek(Math.round((e.nativeEvent.locationX / barWidth) * (frameCount - 1)))}>
                <View pointerEvents="none" style={[styles.scrubFill, { width: `${(frameCount > 1 ? shown / (frameCount - 1) : 1) * 100}%` }]} />
              </View>
              <Text style={styles.muted}>
                {seconds(shown)} / {seconds(frameCount)} s
              </Text>
            </View>
          </>
        ) : (
          <Pressable style={styles.empty} disabled={!canAdd} onPress={onAdd} accessibilityRole="button">
            {importing ? <ActivityIndicator color="#ff6935" /> : <Text style={styles.emptyText}>＋ Add photos</Text>}
            <Text style={styles.muted}>
              {PIP_MIN_PHOTOS}–{PIP_MAX_PHOTOS} photos, in the order you tap them
            </Text>
          </Pressable>
        )}

        {doc.items.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
            {doc.items.map((item, i) => (
              <View key={item.id} style={styles.card}>
                <Image source={{ uri: uris[item.imageId] }} contentFit="cover" style={styles.thumb} accessibilityLabel={`Photo ${i + 1}, ${item.name}`} />
                <Text style={styles.cardIndex}>{i + 1}</Text>
                <View style={styles.cardButtons}>
                  <SmallButton label="‹" hint="Move earlier" disabled={i === 0 || !!busy} onPress={() => edit((d) => moveItem(d, i, i - 1))} />
                  <SmallButton label="✕" hint="Remove" disabled={!!busy} onPress={() => edit((d) => removeItem(d, item.id))} />
                  <SmallButton label="›" hint="Move later" disabled={i === doc.items.length - 1 || !!busy} onPress={() => edit((d) => moveItem(d, i, i + 1))} />
                </View>
              </View>
            ))}
            {canAdd && (
              <Pressable style={[styles.card, styles.addCard]} onPress={onAdd} accessibilityRole="button" accessibilityLabel="Add photos">
                {importing ? <ActivityIndicator color="#ff6935" /> : <Text style={styles.emptyText}>＋</Text>}
              </Pressable>
            )}
          </ScrollView>
        )}

        <View style={styles.panel}>
          <Option
            label="Direction"
            values={['out', 'in'] as const}
            selected={doc.direction}
            render={(d) => (d === 'out' ? 'Zoom out' : 'Zoom in')}
            onSelect={(direction) => edit((d) => setWindows({ ...d, direction }, windowScale, placement))}
          />
          <Option
            label={`Pace${pace ? ` · ${PIP_PACES.find((p) => p.id === pace)!.hint}` : ''}`}
            values={PIP_PACES}
            selected={PIP_PACES.find((p) => p.id === pace)}
            render={(p) => p.label}
            onSelect={(p) => edit((d) => ({ ...d, ...p.pace }))}
          />
          <Option
            label="Window size"
            values={SIZES.map((s) => s.inset.scale)}
            selected={windowScale}
            render={(s) => `${Math.round(s * 100)}%`}
            onSelect={(scale) => {
              setWindowScale(scale);
              edit((d) => setWindows(d, scale, placement));
            }}
          />
          <Option
            label="Window placement"
            values={PLACEMENTS.map((p) => p.id)}
            selected={placement}
            render={(id) => PLACEMENTS.find((p) => p.id === id)!.label}
            onSelect={(id) => {
              setPlacement(id);
              edit((d) => setWindows(d, windowScale, id));
            }}
          />
          <Option label="Loop" values={[false, true]} selected={doc.loop} render={(l) => (l ? 'On' : 'Off')} onSelect={(loop) => edit((d) => setWindows({ ...d, loop }, windowScale, placement))} />
          <Option label="Shadow" values={[true, false]} selected={doc.insetShadow === true} render={(s) => (s ? 'On' : 'Off')} onSelect={(insetShadow) => edit((d) => ({ ...d, insetShadow }))} />
          <Option
            label="Format"
            values={FORMAT_PRESETS.map((f) => f.id)}
            selected={format?.id ?? ''}
            render={(id) => FORMAT_PRESETS.find((f) => f.id === id)!.label}
            onSelect={(id) => {
              const preset = FORMAT_PRESETS.find((f) => f.id === id)!;
              const size = sizeFor(preset, Math.max(doc.width, doc.height));
              edit((d) => resizeDoc(d, size.width, size.height));
            }}
          />
          <Text style={styles.muted}>
            {doc.width} × {doc.height} · {doc.fps} fps · {seconds(frameCount)} s · MP4
          </Text>
        </View>

        {busy ? (
          <View style={styles.progress}>
            <ActivityIndicator color="#ff6935" />
            <Text style={styles.control}>{busy.phase === 'encoding' ? `Making video ${Math.round((busy.done / Math.max(1, busy.total)) * 100)}%` : 'Saving to Photos…'}</Text>
            <Pressable onPress={() => (cancel.current.cancelled = true)} accessibilityRole="button">
              <Text style={styles.cancel}>Cancel</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable disabled={!!blocker} style={[styles.export, !!blocker && { opacity: 0.4 }]} onPress={onExport} accessibilityRole="button">
            <Text style={styles.exportText}>{failed ? 'Try again ↻' : 'Save video to Photos ↗'}</Text>
          </Pressable>
        )}

        {/* accessibilityLiveRegion: VoiceOver/TalkBack read this out when it changes. */}
        <Text accessibilityLiveRegion="polite" style={styles.caption}>
          {doc.items.length && blocker ? blocker : message}
        </Text>
        {needsSettings && (
          <Pressable onPress={() => Linking.openSettings()}>
            <Text style={[styles.caption, { color: '#ff8b60' }]}>Open Settings</Text>
          </Pressable>
        )}

        {__DEV__ && <DevFixtures onPick={(uri, name) => importFile(uri, name).then(onFixture)} />}

        <Text style={styles.footer}>Made on your phone. Kept on your phone.{'\n'}No account. No uploads.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function SmallButton({ label, hint, disabled, onPress }: { label: string; hint: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} accessibilityRole="button" accessibilityLabel={hint} style={[styles.small, disabled && { opacity: 0.3 }]}>
      <Text style={styles.control}>{label}</Text>
    </Pressable>
  );
}

/** A labelled row of choice chips (same as the Carousel screen's). */
function Option<T>({ label, values, selected, render, onSelect }: { label: string; values: readonly T[]; selected: T | undefined; render: (v: T) => string; onSelect: (v: T) => void }) {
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
  muted: { color: '#92867b', fontSize: 12 },
  empty: { height: 260, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: '#5b4f45', alignItems: 'center', justifyContent: 'center', gap: 8 },
  emptyText: { color: '#f3e9df', fontSize: 18 },
  transport: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  play: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#332c26', alignItems: 'center', justifyContent: 'center' },
  scrub: { flex: 1, height: 28, justifyContent: 'center', borderRadius: 14, backgroundColor: '#24201c', overflow: 'hidden' },
  scrubFill: { height: '100%', backgroundColor: '#8c4028' },
  strip: { gap: 8, paddingVertical: 14 },
  card: { width: 84, borderRadius: 12, backgroundColor: '#24201c', padding: 6, alignItems: 'center' },
  addCard: { justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: '#5b4f45', backgroundColor: 'transparent', minHeight: 110 },
  thumb: { width: 72, height: 72, borderRadius: 8 },
  cardIndex: { position: 'absolute', top: 8, left: 10, color: '#fff', fontWeight: '700', fontSize: 12, textShadowColor: '#000', textShadowRadius: 3 },
  cardButtons: { flexDirection: 'row', justifyContent: 'space-between', alignSelf: 'stretch', marginTop: 6 },
  small: { paddingHorizontal: 6, paddingVertical: 2 },
  panel: { padding: 16, backgroundColor: '#24201c', borderRadius: 18, marginTop: 4, gap: 14 },
  option: { gap: 8 },
  chips: { gap: 6 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: '#332c26' },
  active: { backgroundColor: '#8c4028' },
  control: { color: '#f3e9df', fontSize: 14 },
  export: { backgroundColor: '#ff6935', padding: 19, alignItems: 'center', borderRadius: 15, marginTop: 14 },
  exportText: { color: '#20140e', fontWeight: '700', fontSize: 16 },
  progress: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, marginTop: 14, borderRadius: 15, backgroundColor: '#24201c' },
  cancel: { color: '#ff8b60', fontSize: 14, fontWeight: '600' },
  caption: { color: '#a99c90', fontSize: 12, textAlign: 'center', marginVertical: 14, lineHeight: 18 },
  footer: { color: '#786f65', fontSize: 11, textAlign: 'center', lineHeight: 19, marginTop: 28 },
});
