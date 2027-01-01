import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Écrit dist/sw.js : il garde tous les fichiers de cette version pour ouvrir l'appli sans réseau. */
function offline(): Plugin {
  let out = 'dist'
  return {
    name: 'hors-ligne',
    apply: 'build',
    configResolved: (c) => void (out = resolve(c.root, c.build.outDir)),
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && f.name !== 'sw.js')
        .map((f) => join(f.parentPath, f.name).slice(out.length + 1).replaceAll('\\', '/'))
        .sort()
      const source = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
      const version = createHash('sha256').update(source)
      for (const f of files) version.update(f).update(readFileSync(join(out, f)))
      writeFileSync(join(out, 'sw.js'), source.replace('__VERSION__', version.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files)))
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), offline()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
  server: { port: 5173 },
})
