/**
 * Development only: load the synthetic test images from fixtures/media/ straight from the app
 * bundle, including the broken ones that Photos won't accept (smoke step I8).
 *
 * `require()` of an image makes Metro bundle it; expo-asset copies it to a readable file.
 * Metro refuses to bundle broken images, so the two broken fixtures are made on the phone the
 * way scripts/generate-fixtures.py makes them: half of a real JPEG, and text named `.jpg`.
 * The screen only renders this in development builds (`__DEV__`).
 */
import { Asset } from 'expo-asset';
import { File, Paths } from 'expo-file-system';
import { Pressable, StyleSheet, Text, View } from 'react-native';

const LANDSCAPE = require('../../fixtures/media/landscape-600x400.jpg');

const FIXTURES: { name: string; module?: number; make?: () => Promise<string> }[] = [
  { name: 'landscape-600x400.jpg', module: LANDSCAPE },
  { name: 'portrait-exif6-400x300.jpg', module: require('../../fixtures/media/portrait-exif6-400x300.jpg') },
  { name: 'square-alpha-256.png', module: require('../../fixtures/media/square-alpha-256.png') },
  { name: 'oversized-8000x8000.png', module: require('../../fixtures/media/oversized-8000x8000.png') },
  {
    name: 'truncated.jpg',
    make: async () => {
      const bytes = await new File(await localUri(LANDSCAPE)).bytes();
      return writeTemp('truncated.jpg', bytes.subarray(0, Math.floor(bytes.length / 2)));
    },
  },
  {
    name: 'not-an-image.jpg',
    make: async () => writeTemp('not-an-image.jpg', 'This is not an image. It is a text file with a .jpg name.\n'),
  },
];

async function localUri(module: number): Promise<string> {
  const [asset] = await Asset.loadAsync(module);
  if (!asset?.localUri) throw new Error('fixture not bundled');
  return asset.localUri;
}

function writeTemp(name: string, content: Uint8Array | string): string {
  const file = new File(Paths.cache, 'dev-fixtures', name);
  file.parentDirectory.create({ intermediates: true, idempotent: true });
  if (file.exists) file.delete();
  file.create();
  file.writeSync(content);
  return file.uri;
}

export function DevFixtures({ onPick }: { onPick: (uri: string, name: string) => void }) {
  async function load(fixture: (typeof FIXTURES)[number]) {
    const uri = fixture.make ? await fixture.make() : await localUri(fixture.module!);
    onPick(uri, fixture.name);
  }
  return (
    <View style={styles.box}>
      <Text style={styles.title}>DEV · LOAD FIXTURE</Text>
      <View style={styles.list}>
        {FIXTURES.map((f) => (
          <Pressable key={f.name} onPress={() => load(f)} style={styles.chip} accessibilityLabel={`Load fixture ${f.name}`}>
            <Text style={styles.text}>{f.name}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 28, padding: 14, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: '#5b4f45' },
  title: { color: '#a79b8f', fontSize: 10, letterSpacing: 2, marginBottom: 10 },
  list: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: '#2c2621' },
  text: { color: '#d9cdc1', fontSize: 11 },
});
