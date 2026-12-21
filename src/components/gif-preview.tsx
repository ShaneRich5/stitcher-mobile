/**
 * The GIF preview: the current frame letterboxed into the output's shape, on the background,
 * exactly where the export puts it (same `outputSize` and `fitContain`, scaled to the screen).
 *
 * RN note: every frame is mounted at once, stacked, and only the current one is visible
 * (opacity 1). Swapping one <Image>'s `source` 10 times a second would make iOS decode each photo
 * again and flicker; stacked images are decoded once and then just shown. `contentFit="contain"`
 * (not "fill") keeps expo-image's downscaling on, so each photo is decoded at about its on-screen
 * size rather than its full 12–48 MP. The box already has the photo's shape, so the two look the
 * same.
 */
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import type { GifFrame } from '@/core/gif-doc';
import { fitContain } from '@/core/gif-frame';

type Props = {
  frames: GifFrame[];
  uris: Record<string, string>;
  activeIndex: number;
  /** The export's size. */
  out: { width: number; height: number };
  background: string;
  /** The largest box the preview may take, in points. */
  maxWidth: number;
  maxHeight: number;
};

export function GifPreview({ frames, uris, activeIndex, out, background, maxWidth, maxHeight }: Props) {
  const box = fitContain(out.width, out.height, maxWidth, maxHeight);
  const scale = box.width / out.width;
  return (
    <View
      style={[styles.screen, { width: box.width, height: box.height, backgroundColor: background }]}
      accessibilityRole="image"
      accessibilityLabel={`Preview, frame ${activeIndex + 1} of ${frames.length}`}>
      {frames.map((frame, i) => {
        const fit = fitContain(frame.naturalWidth, frame.naturalHeight, out.width, out.height);
        const uri = uris[frame.imageId];
        if (!uri) return null;
        return (
          <Image
            key={frame.id}
            source={{ uri }}
            contentFit="contain"
            transition={null}
            style={{
              position: 'absolute',
              left: fit.x * scale,
              top: fit.y * scale,
              width: fit.width * scale,
              height: fit.height * scale,
              opacity: i === activeIndex ? 1 : 0,
            }}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { alignSelf: 'center', overflow: 'hidden', borderRadius: 6 },
});
