/**
 * Saves the two example cards of the home page as pictures for `about.html`, which runs no script.
 * The cards carry the address of the site that draws them, so this opens the live site.
 *
 * Run it again after changing the card or `features/home/samples.ts`, once the change is live:
 *
 *     node scripts/draw_samples.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const SITE = 'https://tastereport.web.app/'
const FOLDER = new URL('../public/samples/', import.meta.url)

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ locale: 'ko-KR' })
await page.goto(SITE)
const cards = page.locator('figure img')
await page.locator('figure').first().scrollIntoViewIfNeeded()
await cards.nth(1).waitFor()

mkdirSync(FOLDER, { recursive: true })
for (const [index, name] of ['movie', 'music'].entries()) {
  const webp = await cards.nth(index).evaluate(async (/** @type {HTMLImageElement} */ card) => {
    await card.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 720
    canvas.height = 1280
    const context = canvas.getContext('2d')
    context.imageSmoothingQuality = 'high'
    context.drawImage(card, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/webp', 0.86).split(',')[1]
  })
  writeFileSync(new URL(`${name}.webp`, FOLDER), Buffer.from(webp, 'base64'))
}
await browser.close()
