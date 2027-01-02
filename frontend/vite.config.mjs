import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

/** Pages whose public address differs from their file. firebase.json serves the same addresses. */
const ADDRESSES = { '/index.html': '/', '/movie.html': '/movie', '/music.html': '/music' }

/** Link previews need complete addresses, which are only known once the site has a domain. */
function linkPreview(siteUrl) {
  return {
    name: 'link-preview',
    transformIndexHtml(_html, { path }) {
      if (!siteUrl) return []
      const page = new URL(ADDRESSES[path] ?? path, siteUrl).href
      const home = new URL('/', siteUrl).href
      const meta = (property, content) => ({ tag: 'meta', attrs: { property, content } })
      return [
        { tag: 'link', attrs: { rel: 'canonical', href: page } },
        meta('og:url', page),
        meta('og:image', `${home}og.png`),
        meta('og:image:width', '1200'),
        meta('og:image:height', '630'),
        meta('og:image:alt', '영화 취향 카드와 음악 취향 카드 예시'),
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
      ]
    },
  }
}

/** Google reads the site name from the home page only. Without it, the result was labelled "Google". */
function siteName(siteUrl) {
  return {
    name: 'site-name',
    transformIndexHtml(_html, { path }) {
      if (!siteUrl || path !== '/index.html') return []
      const data = {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'Taste Report',
        alternateName: ['테이스트 리포트', 'tastereport.web.app'],
        url: new URL('/', siteUrl).href,
      }
      return [{ tag: 'script', attrs: { type: 'application/ld+json' }, children: JSON.stringify(data) }]
    },
  }
}

/** Vercel tells every build the address of the live site. */
function findSiteUrl(mode) {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
  return loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL || (host && `https://${host}`)
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), linkPreview(findSiteUrl(mode)), siteName(findSiteUrl(mode))],
  // All but index.html are plain HTML, so search engines and visitors can read them without the app.
  build: { rollupOptions: { input: ['index.html', 'about.html', 'movie.html', 'music.html'] } },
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
