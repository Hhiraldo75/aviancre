import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** pdf.js's character maps, fonts and image decoders, served from this site under /pdfjs/ (fetched only when a PDF needs them). */
function pdfjsAssets(): Plugin {
  const root = 'node_modules/pdfjs-dist'
  const files = ['cmaps', 'standard_fonts', 'wasm', 'iccs'].flatMap((dir) =>
    readdirSync(join(root, dir))
      .filter((f) => statSync(join(root, dir, f)).isFile())
      .map((f) => `${dir}/${f}`),
  )
  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\//, '')
        if (!files.includes(path)) return next()
        if (path.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
        createReadStream(join(root, path)).pipe(res)
      })
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `pdfjs/${f}`, source: readFileSync(join(root, f)) })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfjsAssets()],
  build: {
    // MapLibre ships as one prebuilt, minified bundle (~1,050 kB) that can't be
    // split further; any other chunk this large still triggers the warning.
    chunkSizeWarningLimit: 1100,
    rollupOptions: {
      output: {
        // Libraries in their own long-cached chunks, apart from the app code.
        manualChunks(id) {
          if (id.includes('/node_modules/maplibre-gl/')) return 'maplibre'
          if (/\/node_modules\/(react|react-dom|scheduler|zustand)\//.test(id)) return 'react'
        },
      },
    },
  },
})
