import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(({ command, mode }) => {
  const isProd = command === 'build' || mode === 'production' || process.env.NODE_ENV === 'production';

  return {
    base: isProd ? './' : '/',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@/components': path.resolve(__dirname, './src/components'),
        '@/lib': path.resolve(__dirname, './src/lib'),
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      target: 'es2022',
      cssMinify: true,
      minify: 'esbuild',
      sourcemap: false,
      chunkSizeWarningLimit: 600,
      reportCompressedSize: true,
      rollupOptions: {
        output: {
          manualChunks(rawId) {
            const id = rawId.replace(/\\/g, '/');
            if (!id.includes('/node_modules/')) return undefined;

            if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) {
              return 'vendor-react';
            }
            if (id.includes('/node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (id.includes('/node_modules/firebase/') || id.includes('/node_modules/@firebase/')) {
              return 'vendor-firebase';
            }
            if (id.includes('/node_modules/@radix-ui/')) {
              return 'vendor-radix';
            }
            if (id.includes('/node_modules/jszip/')) {
              return 'vendor-jszip';
            }
            if (id.includes('/node_modules/qrcode/') || id.includes('/node_modules/dijkstrajs/')) {
              return 'vendor-qrcode';
            }
            return undefined;
          },
        },
      },
    },
    worker: {
      format: 'es',
    },
    esbuild: {
      legalComments: 'none',
      drop: isProd ? ['debugger'] : [],
      pure: isProd ? ['console.log', 'console.debug'] : [],
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {
        ignored: [
          '**/chrome-extension/**',
          '**/.data/**',
          '**/dist/**',
          '**/seamless-tab-revolver/**',
          '**/src-tauri/**',
          '**/waha-bundle/**',
        ],
      },
    },
  };
});
