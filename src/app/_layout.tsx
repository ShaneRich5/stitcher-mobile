/**
 * Root layout (Expo Router): a plain stack of screens. `src/app/index.tsx` is the first screen.
 * Photo in Photo (#8) and the other tools will be added as routes alongside it.
 */
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#171512' } }} />
    </>
  );
}
