/**
 * Plays a collage by following its frame plan (`collageFramePlan` in src/core/collage.ts) with
 * plain React Native views: one expo-image <Image> per photo and per cutout, absolutely
 * positioned at the plan's rect, with the plan's opacity. The future video export follows the
 * same plan, so what you see here is what the MP4 will show.
 *
 * RN notes for web devs:
 * - There's no <canvas> in React Native, so instead of painting each frame we lay out views and
 *   change their style. `overflow: 'hidden'` clips them to the frame, like the canvas edge.
 * - The clock is `requestAnimationFrame`, as on the web. It only re-renders 30 times a second
 *   (the video's frame rate), and only a few views change, so React keeps up. If it ever
 *   stutters on a phone, the plan could move to Reanimated worklets on the UI thread; the plan
 *   function is plain JS, which is why it isn't done that way from the start.
 * - Every image stays mounted (invisible when the plan doesn't draw it), because expo-image loads
 *   files asynchronously: mounting a view the moment it's needed would flash blank for a frame.
 */
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { COLLAGE_FPS, collageDurationMs, collageFramePlan, coverBox, type CollageDoc, type CollageLayer } from '@/core/collage';

type Props = {
  doc: CollageDoc;
  /** The file for an item's photo or cutout, or undefined while there isn't one. */
  fileFor: (itemId: string, kind: 'photo' | 'cutout') => string | undefined;
  /** Display width in points; the height follows the doc's aspect ratio. */
  width: number;
  playing: boolean;
  onTogglePlay: () => void;
};

const FRAME_MS = 1000 / COLLAGE_FPS;

export function CollagePreview({ doc, fileFor, width, playing, onTogglePlay }: Props) {
  const durationMs = collageDurationMs(doc);
  const [timeMs, setTimeMs] = useState(0);

  // Play in real time and loop, as the web's preview does.
  useEffect(() => {
    if (!playing || durationMs <= 0) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const elapsed = now - last;
      if (elapsed >= FRAME_MS - 1) {
        last = now;
        setTimeMs((t) => (Math.min(t, durationMs) + elapsed) % durationMs);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, durationMs]);

  const time = durationMs > 0 ? Math.min(timeMs, durationMs) : 0;
  const plan = collageFramePlan(doc, time);
  const scale = width / doc.width;
  const height = doc.height * scale;

  // Invisible layers first (bottom), then the plan's layers in its order (bottom first).
  const shown = new Set(plan.layers.map((l) => l.key));
  const hidden: CollageLayer[] = [];
  for (const [index, item] of doc.items.entries()) {
    const rect = coverBox(item, doc.width, doc.height);
    for (const kind of ['photo', 'cutout'] as const) {
      const key = `${kind}:${item.id}`;
      if (!shown.has(key) && fileFor(item.id, kind)) hidden.push({ kind, key, itemId: item.id, index, rect, opacity: 0 });
    }
  }

  return (
    <View>
      <Pressable
        onPress={onTogglePlay}
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Pause the collage preview' : 'Play the collage preview'}
        style={[styles.frame, { width, height }]}>
        {[...hidden, ...plan.layers].map((layer) => {
          if (layer.kind === 'fill') {
            return <View key={layer.key} style={[StyleSheet.absoluteFill, { backgroundColor: layer.color, opacity: layer.opacity }]} />;
          }
          const uri = fileFor(layer.itemId, layer.kind);
          if (!uri) return null;
          return (
            <Image
              key={layer.key}
              source={{ uri }}
              // The rect already has the image's aspect ratio, so 'fill' stretches it exactly.
              contentFit="fill"
              // Local files: keep decoded images in memory so they're ready every loop.
              cachePolicy="memory"
              style={{
                position: 'absolute',
                left: layer.rect.x * scale,
                top: layer.rect.y * scale,
                width: layer.rect.width * scale,
                height: layer.rect.height * scale,
                opacity: layer.opacity,
              }}
            />
          );
        })}
      </Pressable>
      <View style={styles.track}>
        <View style={[styles.progress, { width: durationMs > 0 ? `${(time / durationMs) * 100}%` : '0%' }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { alignSelf: 'center', overflow: 'hidden', borderRadius: 18, backgroundColor: '#000' },
  track: { height: 3, borderRadius: 2, backgroundColor: '#332c26', marginTop: 10, overflow: 'hidden' },
  progress: { height: 3, backgroundColor: '#ff6935' },
});
