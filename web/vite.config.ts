import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export default defineConfig(({ command }) => {
  const version = command === 'serve'
    ? '開発版'
    : process.env.VITE_APP_VERSION?.slice(0, 12) || new Date().toISOString().replace(/[-:.TZ]/g, '');
  return {
    base: process.env.VITE_BASE_PATH || '/',
    define: { __APP_VERSION__: JSON.stringify(version) },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'version-service-worker',
        apply: 'build',
        async writeBundle(options) {
          const source = await readFile(resolve('public', 'sw.js'), 'utf8');
          await writeFile(resolve(options.dir || 'dist', 'sw.js'), source.replace('__APP_BUILD__', version));
        },
      },
    ],
  };
});
