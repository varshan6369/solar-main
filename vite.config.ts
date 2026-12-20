import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // Exclude authoring reference video attachments under public/assets/aistudio from dist/
          const distRefMedia = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(distRefMedia)) {
            fs.rmSync(distRefMedia, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom', 'three'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'astronomy-engine',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'three',
        'three/addons/controls/OrbitControls.js',
        'three/addons/loaders/DRACOLoader.js',
        'three/addons/loaders/GLTFLoader.js',
        'three/addons/postprocessing/EffectComposer.js',
        'three/addons/postprocessing/OutputPass.js',
        'three/addons/postprocessing/RenderPass.js',
        'three/addons/postprocessing/UnrealBloomPass.js',
      ],
    },
    build: {
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/three/examples/')) return 'three-addons';
            if (id.includes('node_modules/three/')) return 'three-vendor';
            if (id.includes('node_modules/firebase/') || id.includes('node_modules/@firebase/')) {
              return 'firebase-vendor';
            }
            if (id.includes('node_modules/motion/')) return 'motion-vendor';
            if (id.includes('node_modules/lucide-react/')) return 'icons-vendor';
            if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
              return 'react-vendor';
            }
            if (id.includes('node_modules/astronomy-engine/')) return 'astronomy-vendor';
            if (
              id.includes('/src/three/extragalacticModels') ||
              id.includes('/src/three/cosmicWebShaders') ||
              id.includes('/src/three/realGalaxyLayer')
            ) {
              return 'extragalactic-stage';
            }
            if (
              id.includes('/src/astronomy/stellarCatalog') ||
              id.includes('/src/astronomy/extragalacticCatalog') ||
              id.includes('/src/astronomy/galaxyCatalog') ||
              id.includes('/src/astronomy/universeNodeGraph')
            ) {
              return 'astronomy-catalogs';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
