import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.meucarro.top',
  appName: 'Meu Carro Top',
  webDir: 'dist',
  plugins: {
    Filesystem: {},
    Share: {}
  }
};

export default config;
