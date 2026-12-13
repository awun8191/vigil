import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const isMock = (process.env['VITE_VIGIL_MOCK'] ?? env['VITE_VIGIL_MOCK']) === '1';

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: [
        ...(!isMock
          ? [
              {
                find: /^@\/lib\/mock$/,
                replacement: fileURLToPath(new URL('./src/lib/mock.stub.ts', import.meta.url)),
              },
            ]
          : []),
        {
          find: '@',
          replacement: fileURLToPath(new URL('./src', import.meta.url)),
        },
      ],
    },
    server: {
      host: true,
      allowedHosts: true,
      port: 5173,
      proxy: {
        // The FastAPI backend. Override with VITE_API_PROXY when the backend is remote.
        '/api': {
          target: process.env['VITE_API_PROXY'] ?? 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
    build: {
      target: 'es2022',
      sourcemap: true,
      rollupOptions: {
        output: {
          // Function form: the object form is not accepted by the rolldown bundler in Vite 8.
          // Keep `react-markdown` out of `markdown` (it imports `react`, which causes Rolldown's
          // recursive chunk grouping to pull `react/jsx-runtime` into `markdown` and force every
          // entry route to preload `markdown-*.js` and `markdown-*.css`).
          manualChunks(id: string) {
            if (id.includes('node_modules/react-router')) return 'router';
            if (id.includes('node_modules/remark') || id.includes('node_modules/rehype') || id.includes('node_modules/katex') || id.includes('node_modules/micromark') || id.includes('node_modules/mdast') || id.includes('node_modules/hast')) return 'markdown';
            if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/scheduler/')) return 'react';
            if (id.includes('node_modules/@tanstack')) return 'query';
            return undefined;
          },
        },
      },
    },
  };
});
