import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

/** Link previews need complete addresses, which are only known once the site has a domain. */
function linkPreview(siteUrl) {
  return {
    name: 'link-preview',
    transformIndexHtml() {
      if (!siteUrl) return []
      const home = new URL('/', siteUrl).href
      const meta = (property, content) => ({ tag: 'meta', attrs: { property, content } })
      return [
        meta('og:url', home),
        meta('og:image', `${home}og.png`),
        meta('og:image:width', '1200'),
        meta('og:image:height', '630'),
        meta('og:image:alt', '영화 취향 카드와 음악 취향 카드 예시'),
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
      ]
    },
  }
}

/** Vercel tells every build the address of the live site. */
function findSiteUrl(mode) {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
  return loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL || (host && `https://${host}`)
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), linkPreview(findSiteUrl(mode))],
  resolve: {
    preserveSymlinks: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
}))
