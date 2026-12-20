/**
 * The continuous canvas: the photo laid across N slides, scrolled sideways.
 *
 * It's drawn from the same `planCarouselSplit` plan the export follows, so what you see is what
 * gets saved: the photo is scaled so the plan's `rowCrop` exactly fills the row of slides.
 *
 * RN notes for web devs: there's no `overflow-x: scroll` on a div. A horizontal <ScrollView>
 * is the scroller, and `pagingEnabled` snaps a page (here, one slide) at a time.
 */
import { Image } from 'expo-image';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { CarouselSplitPlan } from '@/core/carousel-split';
import type { Size } from '@/core/geometry';

type Props = {
  uri: string;
  source: Size;
  plan: CarouselSplitPlan;
  count: number;
  grid: { cols: number; rows: number };
  /** On screen width of one slide, in points. */
  slideWidth: number;
  /** Slide shape: height / width. */
  ratio: number;
  /** Swipe like the posted carousel (snap per slide, no guides). */
  swipe: boolean;
};

export function CarouselPreview({ uri, source, plan, count, grid, slideWidth, ratio, swipe }: Props) {
  const rowWidth = slideWidth * count;
  const height = slideWidth * ratio;
  // Points per source pixel, chosen so plan.rowCrop fills the row.
  const scale = rowWidth / plan.rowCrop.width;

  return (
    <ScrollView
      horizontal
      pagingEnabled={swipe}
      showsHorizontalScrollIndicator={false}
      style={[styles.frame, { width: slideWidth, height }]}
      accessibilityLabel={`Carousel preview, ${count} slides`}>
      <View style={{ width: rowWidth, height, overflow: 'hidden' }}>
        <Image
          source={{ uri }}
          contentFit="fill"
          style={{
            position: 'absolute',
            left: -plan.rowCrop.x * scale,
            top: -plan.rowCrop.y * scale,
            width: source.width * scale,
            height: source.height * scale,
          }}
        />
        {!swipe &&
          Array.from({ length: count }, (_, i) => (
            // pointerEvents="none": the guides mustn't swallow the scroll gesture.
            <View key={i} pointerEvents="none" style={[styles.slide, { left: i * slideWidth, width: slideWidth }]}>
              {Array.from({ length: grid.cols - 1 }, (_, c) => (
                <View key={`c${c}`} style={[styles.gridLine, { left: ((c + 1) * slideWidth) / grid.cols, top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
              ))}
              {Array.from({ length: grid.rows - 1 }, (_, r) => (
                <View key={`r${r}`} style={[styles.gridLine, { top: ((r + 1) * height) / grid.rows, left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
              ))}
              <Text style={styles.number}>{String(i + 1).padStart(2, '0')}</Text>
            </View>
          ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: 18, backgroundColor: '#292521', flexGrow: 0 },
  slide: { position: 'absolute', top: 0, bottom: 0, borderRightWidth: 1, borderColor: '#ffffff88' },
  gridLine: { position: 'absolute', backgroundColor: '#ffffff55' },
  number: {
    color: 'white',
    fontSize: 11,
    margin: 12,
    backgroundColor: '#17151299',
    paddingHorizontal: 8,
    paddingVertical: 4,
    alignSelf: 'flex-start',
    borderRadius: 20,
    overflow: 'hidden',
  },
});
