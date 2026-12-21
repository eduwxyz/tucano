// Stands in for Claude Code reading `--input-format stream-json`: one reply per message on stdin,
// for as long as stdin stays open. The reply says which process and which turn it was, and whether
// it was started to resume a session, and how long the process had been up. "demore" in the
// message: it takes 5 s before answering. Plain text on stdin (no --input-format) is one message.
// "/compact" is answered as Claude Code 2.1 does: a compact_boundary with the sizes, then an empty
// result with no usage; it isn't a turn.
// Its result's total_cost_usd is what the whole session has cost so far, as Claude Code's is: the
// nth turn of a process costs n cents, so a process's turns report 0.01, then 0.03, then 0.06; and
// a process resuming the session starts from the total the last one reported.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const resume = process.argv.includes('--resume')
const flag = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined)
const sessionId = flag('--resume') ?? flag('--session-id')
const costFile = sessionId && process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, `fake-cost-${sessionId}`) : undefined
let turn = 0
let cost = resume && costFile && existsSync(costFile) ? Number(readFileSync(costFile, 'utf8')) : 0
const out = (ev) => process.stdout.write(`${JSON.stringify(ev)}\n`)

createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    msg = { message: { content: [{ text: line }] } }
  }
  const text = (msg.message?.content ?? []).map((c) => c.text ?? '').join('\n')
  if (text.trim() === '/compact') {
    out({ type: 'system', subtype: 'status', status: 'compacting' })
    out({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'manual', pre_tokens: 70000, post_tokens: 9000 } })
    out({ type: 'result', subtype: 'success', result: '', usage: { input_tokens: 0, output_tokens: 0 } })
    return
  }
  turn++
  out({ type: 'system', subtype: 'init' })
  out({ type: 'stream_event', event: { type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 0 } } } })
  if (/demore/.test(text)) await new Promise((r) => setTimeout(r, 5000))
  const reply = `pid=${process.pid} turn=${turn} resume=${resume} up=${Math.round(process.uptime() * 1000)}`
  out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: reply } } })
  cost += turn / 100
  if (costFile) writeFileSync(costFile, String(cost))
  out({ type: 'result', subtype: 'success', result: reply, usage: { input_tokens: 10, output_tokens: 5 }, total_cost_usd: cost })
})
