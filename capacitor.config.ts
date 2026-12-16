import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.novelharness.app',
  appName: 'Novel Harness',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#f4efe5',
    allowMixedContent: false,
    webContentsDebuggingEnabled: true,
  },
};

export default config;
