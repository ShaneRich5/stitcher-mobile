import { isDevice } from 'expo-device';
import { Platform } from 'react-native';

import StitcherVideo from '../../modules/stitcher-video';
import { toolAvailability } from '@/core/tool-availability';

import { cutoutSupport } from './cutout';

export function availableTools() {
  return toolAvailability({
    platform: Platform.OS,
    development: __DEV__,
    videoEncoder: StitcherVideo !== null,
    cutouts: __DEV__ && isDevice && cutoutSupport().ok,
  });
}
