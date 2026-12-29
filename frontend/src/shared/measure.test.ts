import { describe, expect, test } from 'vitest'
import { campaignOf, inAppBrowser } from './measure'

describe('campaignOf', () => {
  test('keeps our own tags only', () => {
    expect(campaignOf('?utm_source=instagram&utm_content=r03-music-age&name=kim')).toEqual({
      utm_source: 'instagram',
      utm_content: 'r03-music-age',
    })
  })

  test('leaves out what cannot be a tag', () => {
    expect(campaignOf('?utm_source=someone@example.com&utm_medium=')).toEqual({})
    expect(campaignOf(`?utm_campaign=${'a'.repeat(61)}`)).toEqual({})
  })
})

test.each([
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148 Instagram 400.0.0.0', 'instagram'],
  ['Mozilla/5.0 (Linux; Android 16; wv) Chrome/140.0 Mobile Safari/537.36 KAKAOTALK 25.1.0', 'kakaotalk'],
  ['Mozilla/5.0 (Linux; Android 16) Chrome/140.0 Mobile Safari/537.36', null],
])('inAppBrowser %#', (userAgent, app) => {
  expect(inAppBrowser(userAgent)).toBe(app)
})
