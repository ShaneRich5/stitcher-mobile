/** Placeholder for a tool that's still being built. Each tool's ticket replaces its route file. */
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function ComingSoon({ title, ticket }: { title: string; ticket: number }) {
  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.body}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.text}>Being built in ticket #{ticket}.</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button">
          <Text style={styles.link}>← Back</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#171512' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  title: { color: '#f6f0e8', fontSize: 28, fontWeight: '600' },
  text: { color: '#aaa096', fontSize: 15 },
  link: { color: '#ff8b60', fontSize: 15, marginTop: 12 },
});
