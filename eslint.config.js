// ESLint "flat config". `npm run lint` runs `expo lint`, which reads this file.
// eslint-config-expo knows about JSX, TypeScript and platform files (*.ios.tsx, *.web.tsx).
// Docs: https://docs.expo.dev/guides/using-eslint/
const expoConfig = require('eslint-config-expo/flat');
const { defineConfig } = require('eslint/config');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'coverage/*', '.expo/*', 'ios/*', 'android/*'],
  },
  {
    // src/core is shared, platform-free logic. Keep React Native out of it so it stays
    // easy to unit test (and could one day be shared with the web app).
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-native', 'react-native-*', 'expo', 'expo-*', '@expo/*', '@/components/*', '@/hooks/*', '@/app/*'],
              message: 'src/core must stay pure TypeScript. Put platform code in src/media or src/components.',
            },
          ],
        },
      ],
    },
  },
]);
