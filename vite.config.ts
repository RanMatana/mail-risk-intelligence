import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'API_PORT')
  return {
    root: 'web',
    // Only the shell's PORT counts here: the one in .env belongs to `npm start`.
    server: {
      port: Number(process.env.PORT || 5173),
      strictPort: true,
      proxy: { '/api': `http://127.0.0.1:${env.API_PORT || 3001}` },
    },
    build: {
      outDir: '../dist',
      emptyOutDir: true,
      // The content security policy allows fonts from this origin only, not from data: URLs.
      assetsInlineLimit: 0,
    },
    plugins: [react()],
  }
})
