/**
 * Home: the list of tools. Each tool is its own route file in src/app (Expo Router turns
 * `carousel.tsx` into `/carousel`). The catalog and navigator share the same availability rules.
 */
import { Link, type Href } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { availableTools } from '@/media/tool-availability';

const TOOLS: { id: keyof ReturnType<typeof availableTools>; href: Href; number: string; title: string; hint: string }[] = [
  { id: 'carousel', href: '/carousel', number: '01', title: 'Carousel', hint: 'Split one photo into a seamless swipe' },
  { id: 'pip', href: '/pip', number: '02', title: 'Photo in Photo', hint: 'Zoom through photos nested in each other' },
  { id: 'gif', href: '/gif', number: '03', title: 'GIF Maker', hint: 'Turn photos into a looping GIF' },
  { id: 'collage', href: '/collage', number: '04', title: 'Collage Maker', hint: 'Preview an animated collage · development only' },
];

export default function Home() {
  const tools = availableTools();
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.logo}>
          stitcher<Text style={{ color: '#ff6935' }}> /</Text>
        </Text>
        <Text style={styles.subtitle}>
          {Platform.OS === 'ios' ? 'Made on your phone. Kept on your phone.' : 'Stitcher Mobile tools are available on iOS.'}
        </Text>
        <View style={styles.list}>
          {TOOLS.filter((tool) => tools[tool.id]).map((tool) => (
            // asChild: Link passes its navigation to the Pressable instead of rendering its own <Text>.
            <Link key={tool.title} href={tool.href} asChild>
              <Pressable style={styles.card} accessibilityRole="link">
                <Text style={styles.number}>{tool.number}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{tool.title}</Text>
                  <Text style={styles.hint}>{tool.hint}</Text>
                </View>
                <Text style={styles.arrow}>↗</Text>
              </Pressable>
            </Link>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#171512' },
  body: { padding: 24, paddingTop: 32 },
  logo: { fontSize: 34, fontWeight: '800', color: '#f6f0e8', letterSpacing: -1.5 },
  subtitle: { color: '#aaa096', fontSize: 15, marginTop: 8, marginBottom: 28 },
  list: { gap: 12 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, borderRadius: 18, backgroundColor: '#24201c' },
  number: { color: '#ff8b60', fontSize: 12, letterSpacing: 1 },
  title: { color: '#f6f0e8', fontSize: 18, fontWeight: '600' },
  hint: { color: '#a99c90', fontSize: 13, marginTop: 4 },
  arrow: { color: '#f3e9df', fontSize: 18 },
});
