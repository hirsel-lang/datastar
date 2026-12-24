import { spawn } from 'node:child_process'
import { once } from 'node:events'

const START_MS = 300_000

// Runs `command` and resolves once it prints the address it listens on.
export async function serve(command) {
  const child = spawn(command[0], command.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] })
  const exited = once(child, 'exit')
  const kill = () => child.kill()
  process.on('exit', kill)
  let text = ''
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail('printed no address in time'), START_MS)
    const fail = why => {
      clearTimeout(timer)
      kill()
      reject(new Error(`${command.join(' ')} ${why}\n${text}`))
    }
    child.on('error', error => fail(error.message))
    child.on('exit', (code, signal) => fail(`ended with ${signal ?? code} before it listened`))
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', data => {
        text += data
        const found = text.match(/http:\/\/127\.0\.0\.1:\d+(?=[/\s])/)
        if (found) {
          clearTimeout(timer)
          resolve(new URL(found[0]))
        }
      })
    }
  })
  return {
    url,
    output: () => text,
    stop: async () => { kill(); await exited },
  }
}
