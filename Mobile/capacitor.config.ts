import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.noctis.mobile',
  appName: 'Noctis',
  webDir: 'dist',
  // Même fond que l'interface : pas d'éclair blanc le temps que la page se charge
  backgroundColor: '#060608',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorHttp: {
      enabled: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#060608',
    },
  },
};

export default config;
