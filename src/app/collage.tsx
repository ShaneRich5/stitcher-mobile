/**
 * Collage Maker (`/collage`): cut the subject out of each photo and play them as a short
 * animated collage (ticket #2). The web app's Collage Maker is the reference.
 *
 * All the timing is in src/core/collage.ts (ported from the web, tested); this screen holds the
 * photos and choices, runs the cutout queue (src/media/cutout-queue.ts, one photo at a time, with
 * Apple Vision behind src/media/cutout.ts), and plays the frame plan (CollagePreview).
 * MP4 export waits for the shared native video encoder from Photo in Photo (#8).
 *
 * RN notes for web devs:
 * - <View>/<Text>/<Pressable> instead of div/span/button; every string must be inside <Text>.
 * - Styles are objects from StyleSheet.create; layout is flexbox with column as the default.
 * - The cutout queue lives in a ref, not state: it's a long-lived object whose changes are
 *   reported through events (which do set state), and it must survive re-renders.
 * - Photos and cutouts are files in the app's cache. They're deleted when a photo is removed or
 *   the screen closes; the originals in Photos are never touched.
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CollagePhotoRow } from '@/components/collage-photo-row';
import { CollagePreview } from '@/components/collage-preview';
import { DevFixtures } from '@/components/dev-fixtures';
import {
  COLLAGE_STYLES,
  collageDurationMs,
  collageExportBlocker,
  collageStyleFor,
  createCollageDoc,
  cutoutState,
  moveItem,
  PACE_PRESETS,
  pacePresetFor,
  patchItem,
  removeItem,
  type CollageDoc,
  type CollageItem,
} from '@/core/collage';
import { CutoutQueue, type CutoutQueueEvent } from '@/media/cutout-queue';
import { cutoutSupport, deleteFiles, visionCutter } from '@/media/cutout';
import { importFile, type ImportedPhoto } from '@/media/import-photo';
import { pickPhotos } from '@/media/pick-photos';

/** Enough for a reel; more makes each photo's turn too short to see. */
const MAX_PHOTOS = 12;

export default function CollageScreen() {
  const { width: screenWidth } = useWindowDimensions();
  const contentWidth = Math.min(screenWidth - 48, 430);
  // A 9:16 frame as wide as fits without pushing the controls off screen.
  const previewWidth = Math.min(contentWidth, 300);

  const [doc, setDoc] = useState<CollageDoc>(createCollageDoc);
  /** MediaRef id (photo or cutout) → its file. Like the web's image registry. */
  const [files, setFiles] = useState<Record<string, string>>({});
  const [cuttingId, setCuttingId] = useState<string | null>(null);
  const [cutoutStatus, setCutoutStatus] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState('Add a few photos of the same person, pet or thing.');
  const queue = useRef<CutoutQueue | null>(null);
  /** Every file this screen made, so closing it can clean up. */
  const owned = useRef(new Set<string>());
  // Checked once: whether this phone and build can make cutouts at all.
  const [support] = useState(cutoutSupport);

  // Create the queue when the screen opens; on close, stop it and delete our files.
  useEffect(() => {
    const ownedFiles = owned.current;
    const onEvent = (event: CutoutQueueEvent) => {
      switch (event.type) {
        case 'started':
          setCuttingId(event.itemId);
          setCutoutStatus(`Cutting out ${event.position} of ${event.total}…`);
          return;
        case 'done': {
          const cutoutId = `${event.itemId}-cutout-${event.attempt}`;
          ownedFiles.add(event.result.uri);
          setFiles((f) => ({ ...f, [cutoutId]: event.result.uri }));
          setDoc((d) => patchItem(d, event.itemId, { cutoutId, anchor: event.result.anchor, failed: false, failure: null }));
          return;
        }
        case 'failed':
          setDoc((d) => patchItem(d, event.itemId, { failed: true, failure: event.reason }));
          return;
        case 'discarded':
          if (event.uri) {
            deleteFiles([event.uri]);
            ownedFiles.delete(event.uri);
          }
          return;
        case 'idle':
          setCuttingId(null);
          setCutoutStatus(null);
          if (event.failed) {
            setMessage(`Couldn't cut out ${event.failed} ${event.failed === 1 ? 'photo' : 'photos'}. Retry from the list.`);
          } else if (event.done) {
            setMessage('Tap the preview to pause. Reorder photos, or try another style.');
            setPlaying(true);
          }
      }
    };
    const q = new CutoutQueue(visionCutter, onEvent);
    queue.current = q;
    return () => {
      q.dispose();
      queue.current = null;
      deleteFiles([...ownedFiles]);
      ownedFiles.clear();
    };
  }, []);

  const fileFor = (itemId: string, kind: 'photo' | 'cutout') => {
    const item = doc.items.find((i) => i.id === itemId);
    const id = kind === 'photo' ? item?.imageId : item?.cutoutId;
    return id ? files[id] : undefined;
  };

  function addPhotos(photos: ImportedPhoto[], problems: string[] = []) {
    const room = MAX_PHOTOS - doc.items.length;
    const added = photos.slice(0, Math.max(0, room));
    // Photos past the limit were imported already; their copies go straight away.
    deleteFiles(photos.slice(added.length).map((p) => p.ref.uri));
    if (!added.length) {
      if (problems.length) setMessage(problems.join('\n'));
      return;
    }
    const items: CollageItem[] = added.map((p) => ({
      id: p.ref.id,
      name: p.name,
      imageId: p.ref.id,
      naturalWidth: p.size.width,
      naturalHeight: p.size.height,
      cutoutId: null,
      // Without cutout support the collage still plays, with photos only.
      failed: !support.ok,
      failure: support.ok ? null : support.reason,
    }));
    for (const p of added) owned.current.add(p.ref.uri);
    setFiles((f) => ({ ...f, ...Object.fromEntries(added.map((p) => [p.ref.id, p.ref.uri])) }));
    setDoc((d) => ({ ...d, items: [...d.items, ...items] }));
    if (support.ok) queue.current?.add(added.map((p) => ({ itemId: p.ref.id, sourceUri: p.ref.uri })));
    else setPlaying(true);

    const notes = [...problems];
    if (added.some((p) => p.downscaled)) notes.push('Very large photos were reduced to 50 MP for editing.');
    if (added.length < photos.length) notes.push(`The collage holds up to ${MAX_PHOTOS} photos, so ${photos.length - added.length} weren't added.`);
    setMessage(notes.length ? notes.join('\n') : support.ok ? 'Cutting out the subjects, on your phone.' : support.reason);
  }

  async function onAdd() {
    const room = MAX_PHOTOS - doc.items.length;
    if (room <= 0) {
      setMessage(`The collage holds up to ${MAX_PHOTOS} photos. Remove one to add another.`);
      return;
    }
    const result = await pickPhotos(room);
    if (!result.cancelled) addPhotos(result.photos, result.problems);
  }

  function onRemove(item: CollageItem) {
    queue.current?.remove(item.id);
    const uris = [files[item.imageId], item.cutoutId ? files[item.cutoutId] : undefined];
    deleteFiles(uris);
    for (const uri of uris) if (uri) owned.current.delete(uri);
    setDoc((d) => removeItem(d, item.id));
  }

  function onRetry(item: CollageItem) {
    const source = files[item.imageId];
    if (!source || !support.ok) return;
    if (item.cutoutId) deleteFiles([files[item.cutoutId]]);
    setDoc((d) => patchItem(d, item.id, { failed: false, failure: null, cutoutId: null }));
    queue.current?.retry({ itemId: item.id, sourceUri: source });
  }

  const count = doc.items.length;
  const styleId = collageStyleFor(doc);
  const paceId = pacePresetFor(doc);
  const blocker = collageExportBlocker(doc);
  const seconds = (collageDurationMs(doc) / 1000).toFixed(1);

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={[styles.body, { width: contentWidth }]}>
        <View style={styles.header}>
          <Text style={styles.logo}>
            stitcher<Text style={{ color: '#ff6935' }}> /</Text>
          </Text>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to tools">
            <Text style={styles.badge}>← TOOLS</Text>
          </Pressable>
        </View>
        <Text style={styles.title}>Every subject.{'\n'}One reel.</Text>
        <Text style={styles.subtitle}>Cut out the people in your photos and stack them in a short video.</Text>

        {count ? (
          <>
            <View style={styles.row}>
              <Text style={styles.label}>PREVIEW</Text>
              <Text style={styles.muted}>
                {count} {count === 1 ? 'photo' : 'photos'} · {seconds} s · 9:16
              </Text>
            </View>
            <CollagePreview doc={doc} fileFor={fileFor} width={previewWidth} playing={playing} onTogglePlay={() => setPlaying(!playing)} />
          </>
        ) : (
          <Pressable style={styles.empty} onPress={onAdd} accessibilityRole="button">
            <Text style={styles.emptyText}>＋ Add photos</Text>
            <Text style={styles.muted}>Pick them in the order they should play</Text>
          </Pressable>
        )}

        {!support.ok && (
          <Text style={styles.warning} accessibilityRole="alert">
            {support.reason} The preview plays with photos only.
          </Text>
        )}

        {count > 0 && (
          <View style={styles.panel}>
            <View style={styles.row}>
              <Text style={styles.label}>PHOTOS, IN ORDER</Text>
              {/* accessibilityLiveRegion: VoiceOver reads this out when it changes. */}
              <Text accessibilityLiveRegion="polite" style={styles.muted}>
                {cutoutStatus ?? ''}
              </Text>
            </View>
            {doc.items.map((item, i) => (
              <CollagePhotoRow
                key={item.id}
                item={item}
                index={i}
                count={count}
                uri={files[item.imageId]}
                state={cutoutState(item, cuttingId)}
                canRetry={support.ok}
                onMove={(to) => setDoc((d) => moveItem(d, i, to))}
                onRemove={() => onRemove(item)}
                onRetry={() => onRetry(item)}
              />
            ))}
          </View>
        )}

        <View style={styles.panel}>
          <Option
            label="Style"
            values={COLLAGE_STYLES.map((s) => s.id)}
            selected={styleId}
            render={(id) => COLLAGE_STYLES.find((s) => s.id === id)!.short}
            onSelect={(id) => setDoc((d) => ({ ...d, ...COLLAGE_STYLES.find((s) => s.id === id)!.patch }))}
          />
          <Text style={styles.hint}>{COLLAGE_STYLES.find((s) => s.id === styleId)!.hint}</Text>
          <Option
            label="Pace"
            values={PACE_PRESETS.map((p) => p.id)}
            selected={paceId}
            render={(id) => PACE_PRESETS.find((p) => p.id === id)!.label}
            onSelect={(id) => setDoc((d) => ({ ...d, ...PACE_PRESETS.find((p) => p.id === id)!.pace }))}
          />
          <Text style={styles.hint}>{paceId ? PACE_PRESETS.find((p) => p.id === paceId)!.hint : ''}</Text>
        </View>

        <View style={styles.actions}>
          <Pressable style={styles.secondary} onPress={onAdd} accessibilityRole="button">
            <Text style={styles.control}>{count ? 'Add more' : 'Add photos'}</Text>
          </Pressable>
          <Pressable style={styles.secondary} disabled={!count} onPress={() => setPlaying(!playing)} accessibilityRole="button">
            <Text style={[styles.control, !count && { opacity: 0.4 }]}>{playing ? '❚❚ Pause' : '▷ Play'}</Text>
          </Pressable>
        </View>

        {/* Export needs the shared native video encoder that Photo in Photo (#8) is building. */}
        <View style={[styles.export, { opacity: 0.4 }]} accessibilityState={{ disabled: true }}>
          <Text style={styles.exportText}>Export MP4</Text>
          <Text style={styles.exportNote}>Coming with the shared video encoder (#8){blocker ? ` · ${blocker}` : ''}</Text>
        </View>

        <Text accessibilityLiveRegion="polite" style={styles.caption}>
          {message}
        </Text>

        {__DEV__ && (
          <DevFixtures
            onPick={(uri, name) =>
              importFile(uri, name).then((r) => (r.ok ? addPhotos([r.photo]) : 'reason' in r && setMessage(r.reason)))
            }
          />
        )}

        <Text style={styles.footer}>Cut out on your phone. Kept on your phone.{'\n'}No account. No uploads.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

/** A labelled row of choice chips. `selected` may be null (e.g. a pace tuned by hand). */
function Option<T extends string>({
  label,
  values,
  selected,
  render,
  onSelect,
}: {
  label: string;
  values: T[];
  selected: T | null;
  render: (v: T) => string;
  onSelect: (v: T) => void;
}) {
  return (
    <View style={styles.option}>
      <Text style={styles.control}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {values.map((v) => (
          <Pressable
            key={v}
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
  hint: { color: '#92867b', fontSize: 12, marginTop: -6 },
  warning: { color: '#ffb38f', fontSize: 12, marginTop: 10, lineHeight: 18 },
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
  export: { backgroundColor: '#ff6935', padding: 16, alignItems: 'center', borderRadius: 15, marginTop: 14, gap: 4 },
  exportText: { color: '#20140e', fontWeight: '700', fontSize: 16 },
  exportNote: { color: '#20140e', fontSize: 12 },
  caption: { color: '#a99c90', fontSize: 12, textAlign: 'center', marginVertical: 14, lineHeight: 18 },
  footer: { color: '#786f65', fontSize: 11, textAlign: 'center', lineHeight: 19, marginTop: 28 },
});
