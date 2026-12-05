import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'de.familienkochbuch.app',
  appName: 'Familienkochbuch',
  webDir: 'dist',
  plugins: {
    CapacitorSQLite: {
      androidIsEncryption: true
    }
  }
};

export default config;
