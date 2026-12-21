/**
 * One photo in the Collage Maker's list: thumbnail, name, cutout status (queued / working /
 * done / failed, with the reason and a Retry), and move up / down / remove.
 *
 * RN note for web devs: reordering uses up/down buttons rather than drag and drop. Dragging a
 * list row on a phone needs react-native-gesture-handler and a reorderable list; buttons are
 * simpler, work with VoiceOver as they are, and can be swapped for dragging later.
 */
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { CollageItem, CutoutState } from '@/core/collage';

const STATUS: Record<CutoutState, string> = {
  waiting: 'Queued',
  cutting: 'Working…',
  ready: 'Done',
  failed: 'Failed',
};

type Props = {
  item: CollageItem;
  index: number;
  count: number;
  /** The photo's file, for the thumbnail. */
  uri: string | undefined;
  state: CutoutState;
  canRetry: boolean;
  onMove: (to: number) => void;
  onRemove: () => void;
  onRetry: () => void;
};

export function CollagePhotoRow({ item, index, count, uri, state, canRetry, onMove, onRemove, onRetry }: Props) {
  return (
    <View style={styles.row} accessibilityLabel={`Photo ${index + 1}: ${item.name}, cutout ${STATUS[state].toLowerCase()}`}>
      <Text style={styles.number}>{index + 1}</Text>
      {/* Thumbnails decode at view size (expo-image downscales), so big photos stay cheap here. */}
      <Image source={uri ? { uri } : null} contentFit="cover" style={styles.thumb} />
      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={1}>
          {item.name}
        </Text>
        <View style={styles.statusRow}>
          {state === 'cutting' && <ActivityIndicator size="small" color="#ff6935" />}
          <Text style={[styles.status, state === 'ready' && styles.ready, state === 'failed' && styles.failed]}>
            {state === 'ready' ? '✓ ' : ''}
            {STATUS[state]}
          </Text>
          {state === 'failed' && canRetry && (
            <Pressable onPress={onRetry} accessibilityRole="button" accessibilityLabel={`Retry the cutout of photo ${index + 1}`} hitSlop={8}>
              <Text style={styles.retry}>Retry</Text>
            </Pressable>
          )}
        </View>
        {state === 'failed' && item.failure ? (
          <Text style={styles.reason} numberOfLines={3}>
            {item.failure}
          </Text>
        ) : null}
      </View>
      <View style={styles.buttons}>
        <IconButton label="↑" a11y={`Move photo ${index + 1} up`} disabled={index === 0} onPress={() => onMove(index - 1)} />
        <IconButton label="↓" a11y={`Move photo ${index + 1} down`} disabled={index === count - 1} onPress={() => onMove(index + 1)} />
        <IconButton label="✕" a11y={`Remove photo ${index + 1}`} onPress={onRemove} />
      </View>
    </View>
  );
}

function IconButton({ label, a11y, disabled, onPress }: { label: string; a11y: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      style={[styles.icon, disabled && { opacity: 0.3 }]}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: !!disabled }}>
      <Text style={styles.iconText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  number: { color: '#92867b', fontSize: 12, width: 16, textAlign: 'right' },
  thumb: { width: 44, height: 44, borderRadius: 8, backgroundColor: '#332c26' },
  info: { flex: 1, gap: 2 },
  name: { color: '#f3e9df', fontSize: 14 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  status: { color: '#a99c90', fontSize: 12 },
  ready: { color: '#9fd49a' },
  failed: { color: '#ff8b60' },
  retry: { color: '#ff6935', fontSize: 12, fontWeight: '700' },
  reason: { color: '#a99c90', fontSize: 11, lineHeight: 15 },
  buttons: { flexDirection: 'row', gap: 4 },
  icon: { width: 30, height: 30, borderRadius: 8, backgroundColor: '#332c26', alignItems: 'center', justifyContent: 'center' },
  iconText: { color: '#f3e9df', fontSize: 14 },
});
