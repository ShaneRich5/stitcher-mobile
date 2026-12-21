/**
 * Paints one Photo in Photo frame from its draw ops (src/core/pip-frame.ts), the same list the
 * native MP4 encoder paints, so the preview shows exactly what gets exported.
 *
 * RN notes for web devs:
 * - There's no <canvas> in React Native. Each op becomes an absolutely positioned <View>:
 *   a fill is a View with a background color; an image is a View with `overflow: 'hidden'`
 *   (that's the clip) holding an <Image> placed relative to it. Later siblings paint on top,
 *   like later canvas calls.
 * - expo-image's <Image> keeps the decoded photo in memory, so swapping positions every frame is
 *   cheap; `transition={null}` stops it cross-fading when the source changes.
 * - Ops are in output pixels; `scale` turns them into on-screen points.
 */
import { Image } from 'expo-image';
import { memo } from 'react';
import { View } from 'react-native';

import { isVisible, toCss, visibleRect, type DrawOp } from '@/core/frame-ops';

type Props = {
  ops: DrawOp[];
  /** Output size in pixels. */
  width: number;
  height: number;
  /** On-screen width in points. */
  viewWidth: number;
  /** imageId → file URI. */
  uris: Record<string, string>;
};

function PipPreviewImpl({ ops, width, height, viewWidth, uris }: Props) {
  const scale = viewWidth / width;
  // Stable keys per nesting level, so React moves the same views between frames instead of
  // remounting them (a remounted Image can blink while it reloads).
  const seen = new Map<string, number>();
  const keyFor = (op: DrawOp) => {
    const base = `${op.depth}-${op.kind}-${op.kind === 'fill' ? op.role : 'photo'}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}-${n}`;
  };

  return (
    <View style={{ width: viewWidth, height: height * scale, overflow: 'hidden', backgroundColor: '#000' }} accessibilityLabel="Photo in Photo preview">
      {ops.map((op) => {
        const key = keyFor(op);
        if (!isVisible(op)) return null;
        if (op.kind === 'fill') {
          const r = visibleRect(op);
          return (
            <View
              key={key}
              pointerEvents="none"
              style={{ position: 'absolute', left: r.x * scale, top: r.y * scale, width: r.width * scale, height: r.height * scale, backgroundColor: toCss(op.color) }}
            />
          );
        }
        const uri = uris[op.imageId];
        if (!uri) return null;
        const { clip, rect } = op;
        return (
          <View
            key={key}
            pointerEvents="none"
            style={{ position: 'absolute', left: clip.x * scale, top: clip.y * scale, width: clip.width * scale, height: clip.height * scale, overflow: 'hidden', opacity: op.opacity }}>
            <Image
              source={{ uri }}
              contentFit="fill" // the rect already has the photo's own shape (cover/contain was decided in src/core)
              transition={null}
              cachePolicy="memory"
              style={{ position: 'absolute', left: (rect.x - clip.x) * scale, top: (rect.y - clip.y) * scale, width: rect.width * scale, height: rect.height * scale }}
            />
          </View>
        );
      })}
    </View>
  );
}

/** memo: only repaint when the frame (or size) changes, not on every parent render. */
export const PipPreview = memo(PipPreviewImpl);
