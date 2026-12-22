import { defineConfig } from 'vite';
export default defineConfig({ base: '/enrollment/', define: { __STARK_BUILD_VERSION__: JSON.stringify(process.env.STARK_VERSION ?? 'local') } });
