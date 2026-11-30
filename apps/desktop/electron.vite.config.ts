import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const repoRoot = resolve(__dirname, '../..')

export default defineConfig({
  main: {
    // Workspace packages ship TypeScript sources; bundle them instead of
    // requiring them at runtime.
    plugins: [externalizeDepsPlugin({ exclude: ['@nl/core', '@nl/theme'] })],
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@nl/core', '@nl/theme'] })],
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react()],
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src/renderer/src'),
        '@fixtures': resolve(repoRoot, 'fixtures'),
      },
    },
    server: {
      fs: { allow: [repoRoot] },
    },
    build: {
      outDir: resolve(__dirname, 'out/renderer'),
      emptyOutDir: true,
      rollupOptions: {
        input: resolve(__dirname, 'src/renderer/index.html'),
      },
    },
  },
})
