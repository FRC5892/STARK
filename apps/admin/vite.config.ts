import { defineConfig } from 'vite';
export default defineConfig({ base: '/admin/', define: { __STARK_BUILD_VERSION__: JSON.stringify(process.env.STARK_VERSION ?? 'local') } });
