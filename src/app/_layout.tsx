/**
 * Root layout (Expo Router): a plain stack of screens. `src/app/index.tsx` is the first screen.
 * Photo in Photo (#8) and the other tools will be added as routes alongside it.
 */
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { availableTools } from '@/media/tool-availability';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const tools = availableTools();
  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#171512' } }}>
        <Stack.Screen name="index" />
        <Stack.Protected guard={tools.carousel && tools.gif}>
          <Stack.Screen name="carousel" />
          <Stack.Screen name="gif" />
        </Stack.Protected>
        <Stack.Protected guard={tools.pip}>
          <Stack.Screen name="pip" />
        </Stack.Protected>
        <Stack.Protected guard={tools.collage}>
          <Stack.Screen name="collage" />
        </Stack.Protected>
      </Stack>
    </>
  );
}
