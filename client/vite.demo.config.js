// Build de DEMONSTRAÇÃO estática (GitHub Pages): o backend roda no navegador com SQLite (sql.js).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const shim = (f) => path.join(root, 'demo/shims', f);

export default defineConfig({
  root,
  base: './',
  plugins: [
    react(),
    {
      name: 'demo-backup-service',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === '../services/backup.js' && importer?.includes(`${path.sep}server${path.sep}src${path.sep}`)) return path.join(root, 'demo/backup.js');
        return null;
      },
    },
  ],
  define: { 'import.meta.env.VITE_DEMO': JSON.stringify('1') },
  resolve: {
    alias: [
      { find: 'node:crypto', replacement: shim('crypto.js') },
      { find: 'node:path', replacement: shim('path.js') },
      { find: 'node:url', replacement: shim('url.js') },
      { find: 'node:fs', replacement: shim('fs.js') },
      { find: /^express$/, replacement: shim('express.js') },
      { find: /^pdfkit$/, replacement: path.join(root, '../node_modules/pdfkit/js/pdfkit.standalone.js') },
      { find: /^exceljs$/, replacement: path.join(root, '../node_modules/exceljs/dist/exceljs.min.js') },
    ],
  },
  build: { outDir: path.join(root, '../docs/demo'), emptyOutDir: true, chunkSizeWarningLimit: 6000, target: 'es2020' },
});
