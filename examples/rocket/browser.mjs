import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { serve } from '../serve.mjs'

const { chromium } = createRequire(process.env.PLAYWRIGHT + '/')('playwright-core')
const example = await serve(process.argv.slice(2))
const base = example.url
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM, chromiumSandbox: Boolean(process.env.CHROMIUM), headless: true,
})
try {
  const page = await browser.newPage()
  const diagnostics = []
  const external = []
  page.on('console', msg => {
    if (['error', 'warning'].includes(msg.type())) diagnostics.push(msg.text())
  })
  page.on('pageerror', err => diagnostics.push(err.message))
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === base.origin) return route.continue()
    external.push(route.request().url())
    return route.abort()
  })
  await page.goto(base.href)
  await page.waitForFunction(() => document.querySelector('#caption')?.textContent === '<sample>&"')
  const propValues = await page.locator('#panel').evaluate(p => [
    p.caption, p.amount, p.enabled, p.stamp.toISOString(), p.payload, p.series, p.detail, p.size,
  ])
  assert.deepEqual(propValues, ['<sample>&"', -12.5, true, '2023-11-14T22:13:20.123Z',
    { label: 'payload' }, [0.5, 2], { label: '<detail>' }, 'large'])
  assert.equal(await page.locator('#panel #increment').textContent(), '0')
  await page.locator('#panel #increment').click()
  assert.equal(await page.locator('sample-shadow').evaluate(p => p.shadowRoot.querySelector('#increment').textContent), '0')
  await page.locator('#panel #global-input').fill('root binding')
  await page.waitForFunction(() => document.querySelector('#global').textContent === 'root binding')
  await page.evaluate(() => {
    window.original = ['panel', 'protected', 'owned'].map(id => document.getElementById(id))
    for (const canvas of window.original.slice(1)) {
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#123456'
      ctx.fillRect(0, 0, 1, 1)
    }
  })
  for (const [button, endpoint] of [['#patch', '/patch'], ['#signal', '/signal']]) {
    const received = page.waitForResponse(r => new URL(r.url()).pathname === endpoint)
    await page.locator(button).click()
    const response = await received
    assert.equal(response.status(), 200)
    assert.equal(response.headers()['content-type'], 'text/event-stream')
    assert.equal(response.headers()['cache-control'], 'no-store')
  }
  await page.waitForFunction(() => document.querySelector('#caption').textContent === 'updated' &&
    document.querySelector('#global-input').value === 'signal reply')
  assert.equal(await page.locator('#panel #increment').textContent(), '1')
  assert.equal(await page.locator('#panel').evaluate(p => p.enabled), false)
  assert.deepEqual(await page.evaluate(() => window.original.map(el => el === document.getElementById(el.id))), [true,true,true])
  assert.deepEqual(await page.evaluate(() => window.original.slice(1).map(c =>
    Array.from(c.getContext('2d').getImageData(0, 0, 1, 1).data))), [[18,52,86,255], [18,52,86,255]])
  assert.equal(await page.locator('#protected').getAttribute('width'), '4')
  assert.deepEqual(diagnostics, [])
  assert.deepEqual(external, [])
  console.log('8 typed props, scoped counter, root binding, 2 preserved canvases, element and signal SSE replies, 0 console errors or external requests')
} finally {
  await browser.close()
  await example.stop()
}
