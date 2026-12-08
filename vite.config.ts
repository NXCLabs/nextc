import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
  resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
  build: { outDir: '../../dist/renderer', emptyOutDir: true, chunkSizeWarningLimit: 2500 },
  server: { port: 5173 }
})
