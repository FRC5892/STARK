import { defineConfig } from 'vite';
export default defineConfig({ base: '/kiosk/', define: { __STARK_BUILD_VERSION__: JSON.stringify(process.env.STARK_VERSION ?? 'local') } });
