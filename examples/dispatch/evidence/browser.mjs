// Browser evidence for the dispatch board. It starts the board with the command it is given:
//
//   PLAYWRIGHT=/path/to/a/project/with/playwright-core CHROMIUM=/path/to/chrome \
//       node examples/dispatch/evidence/browser.mjs hirsel run examples/dispatch
//
// Each browser reaches the board through its own TCP relay, so the script can cut one browser's
// link, slow it down and read the bytes that browser was sent.
import net from 'node:net'
import http from 'node:http'
import { createRequire } from 'node:module'
import { serve } from '../../serve.mjs'

const { chromium } = createRequire(process.env.PLAYWRIGHT + '/')('playwright-core')
const board = await serve(process.argv.slice(2))
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail: String(detail) })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const sleep = ms => new Promise(done => setTimeout(done, ms))

function relay() {
  const link = { cut: false, delay: 0, received: [], sockets: new Set() }
  const server = net.createServer(client => {
    if (link.cut) return client.destroy()
    const upstream = net.connect(Number(board.url.port), '127.0.0.1')
    link.sockets.add(client).add(upstream)
    let queue = Promise.resolve()
    const later = act => {
      const due = Date.now() + link.delay
      queue = queue.then(async () => {
        const wait = due - Date.now()
        if (wait > 0) await sleep(wait)
        if (!client.destroyed) act()
      })
    }
    client.on('data', data => upstream.write(data))
    upstream.on('data', data => {
      link.received.push(data)
      later(() => client.write(data))
    })
    upstream.on('end', () => later(() => client.end()))
    client.on('end', () => upstream.end())
    for (const side of [client, upstream]) {
      side.on('error', () => {})
      side.on('close', () => { client.destroy(); upstream.destroy(); link.sockets.delete(side) })
    }
  })
  link.sever = () => { link.cut = true; for (const socket of link.sockets) socket.destroy() }
  link.restore = () => { link.cut = false }
  // Every byte the board sent this browser, on every connection, in the order it was sent.
  link.bytes = () => Buffer.concat(link.received).toString('utf8')
  link.close = () => { link.sever(); server.close() }
  return new Promise(ready => server.listen(0, '127.0.0.1', () => {
    link.port = server.address().port
    ready(link)
  }))
}

// A service that is not Hirsel: plain JSON over HTTP on another origin.
const shifts = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
  res.end(JSON.stringify({ shift: 'night shift, depot B' }))
})
await new Promise(ready => shifts.listen(0, '127.0.0.1', ready))

const dispatcherLink = await relay()
const techLink = await relay()
const expiringLink = await relay()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })

async function open(link, query) {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.seen = []
  page.on('response', reply => page.seen.push({
    url: reply.url(), status: reply.status(), type: reply.headers()['content-type'] || '',
  }))
  await page.goto(`http://127.0.0.1:${link.port}/?${query}`)
  await page.waitForSelector('#board-value')
  return page
}
const tickets = page => page.$$eval('#board .ticket', rows => rows.map(row => row.dataset.ticket))
const assigned = (page, tech) => page.$$eval('#board .ticket', (rows, who) => rows
  .filter(row => row.querySelector('.tech').textContent === who)
  .map(row => row.dataset.ticket), tech)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
async function until(read, want, ms = 8000) {
  const end = Date.now() + ms
  let got
  do {
    got = await read()
    if (same(got, want)) return got
    await sleep(50)
  } while (Date.now() < end)
  return got
}
async function create(page, title) {
  await page.fill('#title', title)
  await page.click('#create')
  await page.waitForFunction(() => document.querySelector('#status').textContent.startsWith('Created ticket #'))
  const made = (await page.textContent('#status')).replace('Created ticket #', '')
  await page.waitForSelector(`#board [data-ticket="${made}"]`)
  await page.evaluate(() => { document.querySelector('#status').textContent = '' })
  return made
}
const press = (page, ticket, label) =>
  page.click(`#board [data-ticket="${ticket}"] button:text-is("${label}")`)

let failed
try {
  const shiftUrl = `http://127.0.0.1:${shifts.address().port}/shift`
  const shift = encodeURIComponent(shiftUrl)
  const dispatcher = await open(dispatcherLink, 'as=dispatcher')
  const tech = await open(techLink, `as=tech-1&shift=${shift}`)

  // Collaboration, both ways, with no reload.
  const pump = await create(dispatcher, 'Replace <b>pump</b> & seal')
  check('create clears only the sender\'s title box', await dispatcher.inputValue('#title') === '')
  check('row data is text, never markup',
    await dispatcher.textContent(`[data-ticket="${pump}"] strong`) === `#${pump} Replace <b>pump</b> & seal` &&
    await dispatcher.$(`[data-ticket="${pump}"] strong b`) === null,
    await dispatcher.textContent(`[data-ticket="${pump}"] strong`))
  check('an unassigned ticket is absent from the technician', same(await tickets(tech), []))
  await press(dispatcher, pump, 'Assign tech-1')
  check('an assignment reaches the technician\'s open page', same(await until(() => tickets(tech), [pump]), [pump]))
  await tech.click(`[data-ticket="${pump}"]`)
  await tech.fill('#note', 'On site, valve is seized')
  await tech.click('#send')
  await dispatcher.waitForSelector(`[data-ticket="${pump}"] .note`)
  check('the technician\'s note reaches the dispatcher',
    await dispatcher.textContent(`[data-ticket="${pump}"] .note`) === 'On site, valve is seized',
    await dispatcher.textContent(`[data-ticket="${pump}"] .note`))
  await tech.waitForFunction(() => document.querySelector('#status').textContent === 'Note saved.')
  check('the saved note clears the sender\'s draft', await tech.inputValue('#note') === '')

  // Restricted disclosure: tech-2's work never reaches tech-1, in the DOM or on the wire.
  const secret = await create(dispatcher, 'Confidential valve audit')
  await press(dispatcher, secret, 'Assign tech-2')
  await until(() => assigned(dispatcher, 'tech-2'), [secret])
  const marker = await create(dispatcher, 'Meter swap')
  await press(dispatcher, marker, 'Assign tech-1')
  // The later ticket has arrived, so anything sent for the earlier one has arrived too.
  check('the technician sees only their own tickets',
    same(await until(() => tickets(tech), [pump, marker]), [pump, marker]))
  check('another technician\'s ticket is absent from the DOM',
    !(await tech.content()).includes('Confidential'))
  check('control: the dispatcher\'s stream carries that ticket',
    dispatcherLink.bytes().includes('Confidential valve audit'))
  check('another technician\'s ticket is absent from the raw SSE bytes',
    !techLink.bytes().includes('Confidential') && !techLink.bytes().includes(`data-ticket="${secret}"`))
  check('the board is one event stream', tech.seen.some(reply =>
    new URL(reply.url).pathname === '/board' && reply.status === 200 && reply.type.startsWith('text/event-stream')))

  // A direct JSON read of the same Place, and a service that is not Hirsel.
  await tech.click('#read-summary')
  await tech.waitForFunction(() => document.querySelector('#summary').textContent !== '')
  const summary = JSON.parse(await tech.textContent('#summary'))
  check('a plain fetch reads the Place as JSON', summary.groups[0].value.tickets === '3' &&
    tech.seen.some(reply => new URL(reply.url).pathname === '/summary' && reply.type.startsWith('application/json')),
    JSON.stringify(summary.groups[0].value))
  check('the page also calls a service that is not Hirsel',
    await tech.textContent('#shift') === 'night shift, depot B' &&
    tech.seen.some(reply => reply.url === shiftUrl))

  // The unsent draft and repair: the link drops, a delta is missed, the selected ticket is
  // deleted elsewhere, the link returns.
  await tech.click(`[data-ticket="${marker}"]`)
  await tech.fill('#note', 'Half-written: meter serial 55')
  techLink.sever()
  const missed = await create(dispatcher, 'Missed while away')
  await press(dispatcher, missed, 'Assign tech-1')
  await until(() => assigned(dispatcher, 'tech-1'), [pump, marker, missed])
  await press(dispatcher, marker, 'Delete')
  await until(() => assigned(dispatcher, 'tech-1'), [pump, missed])
  check('the cut-off page still shows the stale board', same(await tickets(tech), [pump, marker]))
  techLink.restore()
  check('reconnect repairs the missed insert and the delete',
    same(await until(() => tickets(tech), [pump, missed], 15000), [pump, missed]))
  check('the unsent draft survives disconnect, the delete and reconnect',
    await tech.inputValue('#note') === 'Half-written: meter serial 55')
  await tech.click('#send')
  await tech.waitForFunction(() => document.querySelector('#status').textContent !== 'Note saved.')
  check('sending it to the deleted ticket is refused and keeps the draft',
    await tech.textContent('#status') === 'That ticket was deleted.' &&
    await tech.inputValue('#note') === 'Half-written: meter serial 55', await tech.textContent('#status'))

  // Slow delivery: everything the board sends this technician arrives 1.5 s late.
  techLink.delay = 1500
  const slowA = await create(dispatcher, 'Slow A')
  await press(dispatcher, slowA, 'Assign tech-1')
  const slowB = await create(dispatcher, 'Slow B')
  await press(dispatcher, slowB, 'Assign tech-1')
  await until(() => assigned(dispatcher, 'tech-1'), [pump, missed, slowA, slowB])
  await press(dispatcher, slowA, 'Delete')
  const want = await until(() => assigned(dispatcher, 'tech-1'), [pump, missed, slowB])
  check('a slow link is behind, not wrong', !same(await tickets(tech), want))
  check('a slow link converges on the dispatcher\'s view', same(await until(() => tickets(tech), want, 15000), want))
  techLink.delay = 0

  // Credential expiry withdraws the private HTML.
  const expiring = await open(expiringLink, 'as=tech-1&ttl=4000')
  check('an expiring credential first shows its tickets', same(await until(() => tickets(expiring), want), want))
  await expiring.waitForSelector('#board[data-withdrawn]', { timeout: 20000 })
  check('expiry withdraws the private HTML from the DOM', same(await tickets(expiring), []) &&
    await expiring.$('#board-value') === null)
  check('the withdrawal is the last board event on the wire',
    expiringLink.bytes().slice(expiringLink.bytes().lastIndexOf('event: datastar-patch-elements'))
      .startsWith('event: datastar-patch-elements\ndata: elements <div id="board" data-withdrawn=""></div>\n\n'))
  const refused = () => expiring.seen.some(reply => new URL(reply.url).pathname === '/board' && reply.status === 401)
  check('after expiry the board refuses the credential', await until(refused, true) &&
    same(await tickets(expiring), []))
} catch (error) {
  failed = error
  console.log('FAIL the script stopped: ' + error.message)
}

await browser.close()
for (const link of [dispatcherLink, techLink, expiringLink]) link.close()
shifts.close()
await board.stop()
if (failed) console.log(board.output())
const bad = results.filter(result => !result.ok).length + (failed ? 1 : 0)
console.log(`${results.length - results.filter(result => !result.ok).length} passed, ${bad} failed`)
process.exit(bad ? 1 : 0)
