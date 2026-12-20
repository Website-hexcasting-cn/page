// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { remarkHexTutorials } from '@hexcasting-cn/hex-renderer/remark';

// https://astro.build/config
export default defineConfig({
  site: 'https://hexcasting.cn',
  integrations: [react()],
  markdown: {
    remarkPlugins: [
      [
        remarkHexTutorials,
        {
          patternsPath: 'public/pattern-data/patterns.json',
          bookEntriesPath: 'public/pattern-data/book-entries.json',
        },
      ],
    ],
  },
  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
      ],
    },
    ssr: {
      noExternal: ['@hexcasting-cn/hex-renderer', '@hexcasting-cn/hex-editor'],
    },
  },
});
