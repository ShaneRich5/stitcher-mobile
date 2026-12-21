/**
 * Carousel (`/carousel`): split one photo across slides and save them to Photos (ticket #7).
 *
 * All the math is in src/core (planCarouselSplit, tested); this screen holds the choices
 * (photo, format, slide count, grid) and hands the plan to src/media to export.
 *
 * RN notes for web devs:
 * - <View>/<Text>/<Pressable> instead of div/span/button; every string must be inside <Text>.
 * - Styles are objects from StyleSheet.create; layout is flexbox with column as the default.
 * - `useWindowDimensions` replaces media queries.
 */
import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CarouselPreview } from '@/components/carousel-preview';
import { DevFixtures } from '@/components/dev-fixtures';
import { carouselSplitError, planCarouselSplit, type ImageFormat } from '@/core/carousel-split';
import { FORMAT_PRESETS } from '@/core/formats';
import { exportCarousel, type CancelToken, type ExportProgress } from '@/media/export-carousel';
import { importFile, pickPhoto, type ImportedPhoto, type ImportResult } from '@/media/import-photo';

const COUNTS = [2, 3, 4, 5, 6, 8, 10];
const GRIDS = [
  { label: 'Off', cols: 1, rows: 1 },
  { label: '3 across', cols: 3, rows: 1 },
  { label: '3 × 3', cols: 3, rows: 3 },
];

export default function CarouselScreen() {
  const { width: screenWidth } = useWindowDimensions();
  const slideWidth = Math.min(screenWidth - 48, 430);

  const [photo, setPhoto] = useState<ImportedPhoto | null>(null);
  const [count, setCount] = useState(3);
  const [formatId, setFormatId] = useState('portrait');
  const [grid, setGrid] = useState(GRIDS[0]!);
  const [imageFormat, setImageFormat] = useState<ImageFormat>('jpeg');
  const [swipe, setSwipe] = useState(false);
  const [busy, setBusy] = useState<ExportProgress | null>(null);
  const [message, setMessage] = useState('Pick a photo to split across slides.');
  const [needsSettings, setNeedsSettings] = useState(false);
  // A ref, not state: the export loop reads it between tiles, and changing it shouldn't re-render.
  const cancel = useRef<CancelToken>({ cancelled: false });

  const format = FORMAT_PRESETS.find((f) => f.id === formatId) ?? FORMAT_PRESETS[0]!;
  const input = photo ? { source: photo.size, slide: format, count, grid, format: imageFormat } : null;
  const error = input ? carouselSplitError(input) : null;
  // useMemo: only re-plan when an input changes, not on every render.
  const plan = useMemo(() => {
    if (!input || error) return null;
    try {
      return planCarouselSplit(input);
    } catch {
      return null;
    }
  }, [photo, format, count, grid, imageFormat]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleImport(result: ImportResult) {
    if (!result.ok) {
      if (!('cancelled' in result)) setMessage(result.reason);
      return;
    }
    setPhoto(result.photo);
    setSwipe(false);
    setMessage(result.photo.downscaled ? 'That photo was very large, so it was reduced to 50 MP for editing.' : 'Scroll across your canvas, then export.');
  }

  async function onExport() {
    if (!photo || !plan) return;
    cancel.current = { cancelled: false };
    setNeedsSettings(false);
    setBusy({ done: 0, total: plan.tiles.length, phase: 'rendering' });
    const outcome = await exportCarousel(photo.ref.uri, plan, imageFormat, setBusy, cancel.current);
    setBusy(null);
    if (outcome.status === 'saved') setMessage(`${outcome.count} ${outcome.count === 1 ? 'image' : 'images'} saved to Photos, in order.`);
    else if (outcome.status === 'cancelled') setMessage('Export cancelled. Nothing was saved.');
    else if (outcome.status === 'no-permission') {
      setNeedsSettings(true);
      setMessage('Stitcher needs permission to add photos. Allow it in Settings, then export again.');
    } else setMessage(outcome.reason);
  }

  const files = plan?.tiles.length ?? 0;
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={[styles.body, { width: slideWidth }]}>
        <View style={styles.header}>
          <Text style={styles.logo}>
            stitcher<Text style={{ color: '#ff6935' }}> /</Text>
          </Text>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to tools">
            <Text style={styles.badge}>← TOOLS</Text>
          </Pressable>
        </View>
        <Text style={styles.title}>One moment.{'\n'}Beyond the frame.</Text>
        <Text style={styles.subtitle}>Turn a photo into a seamless swipe.</Text>

        {photo && plan ? (
          <>
            <View style={styles.row}>
              <Text style={styles.label}>{swipe ? 'SWIPE PREVIEW' : 'YOUR CANVAS'}</Text>
              <Text style={styles.muted}>
                {count} slides · {format.label}
              </Text>
            </View>
            <CarouselPreview
              uri={photo.ref.uri}
              source={photo.size}
              plan={plan}
              count={count}
              grid={grid}
              slideWidth={slideWidth}
              ratio={format.height / format.width}
              swipe={swipe}
            />
            {plan.lowRes && (
              <Text style={styles.warning}>This photo is small for {count} slides, so they may look soft. Try fewer slides.</Text>
            )}
          </>
        ) : (
          <Pressable style={styles.empty} onPress={() => pickPhoto().then(handleImport)} accessibilityRole="button">
            <Text style={styles.emptyText}>＋ Add a photo</Text>
            <Text style={styles.muted}>Panoramas and wide shots work best</Text>
          </Pressable>
        )}

        <View style={styles.panel}>
          <Option label="Slides" values={COUNTS} selected={count} render={String} onSelect={setCount} />
          <Option label="Format" values={FORMAT_PRESETS.map((f) => f.id)} selected={formatId} render={(id) => FORMAT_PRESETS.find((f) => f.id === id)!.label} onSelect={setFormatId} />
          <Option label="Grid cut" values={GRIDS} selected={grid} render={(g) => g.label} onSelect={setGrid} />
          <Option label="File type" values={['jpeg', 'png'] as ImageFormat[]} selected={imageFormat} render={(f) => f.toUpperCase()} onSelect={setImageFormat} />
        </View>

        <View style={styles.actions}>
          <Pressable style={styles.secondary} disabled={!!busy} onPress={() => pickPhoto().then(handleImport)}>
            <Text style={styles.control}>{photo ? 'Change photo' : 'Add photo'}</Text>
          </Pressable>
          <Pressable style={styles.secondary} disabled={!plan} onPress={() => setSwipe(!swipe)}>
            <Text style={styles.control}>{swipe ? 'Edit canvas' : '▷ Preview'}</Text>
          </Pressable>
        </View>

        {busy ? (
          <View style={styles.progress}>
            <ActivityIndicator color="#ff6935" />
            <Text style={styles.control}>
              {busy.phase === 'rendering' ? 'Preparing' : 'Saving'} {Math.min(busy.done + 1, busy.total)} of {busy.total}…
            </Text>
            <Pressable onPress={() => (cancel.current.cancelled = true)} accessibilityRole="button">
              <Text style={styles.cancel}>Cancel</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable disabled={!plan} style={[styles.export, !plan && { opacity: 0.4 }]} onPress={onExport} accessibilityRole="button">
            <Text style={styles.exportText}>
              Save {files} {files === 1 ? 'image' : 'images'} to Photos ↗
            </Text>
          </Pressable>
        )}

        {/* accessibilityLiveRegion: VoiceOver/TalkBack read this out when it changes. */}
        <Text accessibilityLiveRegion="polite" style={styles.caption}>
          {error ?? message}
        </Text>
        {needsSettings && (
          <Pressable onPress={() => Linking.openSettings()}>
            <Text style={[styles.caption, { color: '#ff8b60' }]}>Open Settings</Text>
          </Pressable>
        )}

        {__DEV__ && <DevFixtures onPick={(uri, name) => importFile(uri, name).then(handleImport)} />}

        <Text style={styles.footer}>Made on your phone. Kept on your phone.{'\n'}No account. No uploads.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

/** A labelled row of choice chips. Generic so it works for numbers, ids and objects. */
function Option<T>({ label, values, selected, render, onSelect }: { label: string; values: T[]; selected: T; render: (v: T) => string; onSelect: (v: T) => void }) {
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
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  label: { color: '#b8ada2', fontSize: 10, letterSpacing: 2 },
  muted: { color: '#92867b', fontSize: 12 },
  warning: { color: '#ffb38f', fontSize: 12, marginTop: 10 },
  empty: { height: 260, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: '#5b4f45', alignItems: 'center', justifyContent: 'center', gap: 8 },
  emptyText: { color: '#f3e9df', fontSize: 18 },
  panel: { padding: 16, backgroundColor: '#24201c', borderRadius: 18, marginTop: 16, gap: 14 },
  option: { gap: 8 },
  chips: { gap: 6 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: '#332c26' },
  active: { backgroundColor: '#8c4028' },
  control: { color: '#f3e9df', fontSize: 14 },
  actions: { flexDirection: 'row', gap: 12, marginTop: 16 },
  secondary: { flex: 1, alignItems: 'center', padding: 16, borderWidth: 1, borderColor: '#494039', borderRadius: 14 },
  export: { backgroundColor: '#ff6935', padding: 19, alignItems: 'center', borderRadius: 15, marginTop: 14 },
  exportText: { color: '#20140e', fontWeight: '700', fontSize: 16 },
  progress: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, marginTop: 14, borderRadius: 15, backgroundColor: '#24201c' },
  cancel: { color: '#ff8b60', fontSize: 14, fontWeight: '600' },
  caption: { color: '#a99c90', fontSize: 12, textAlign: 'center', marginVertical: 14, lineHeight: 18 },
  footer: { color: '#786f65', fontSize: 11, textAlign: 'center', lineHeight: 19, marginTop: 28 },
});
