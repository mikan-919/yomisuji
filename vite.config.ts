import { redact } from '@tanstack/redact/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  // React の代わりに Redact で動かす。困ったときはこの 1 行を消せば React に戻る
  plugins: [redact()],
  build: { outDir: 'dist', target: 'es2022' },
  server: {
    proxy: { '/api': 'http://localhost:8787' },
  },
})
