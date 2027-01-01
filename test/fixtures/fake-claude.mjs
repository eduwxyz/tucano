// Stands in for Claude Code reading `--input-format stream-json`: one reply per message on stdin,
// for as long as stdin stays open. The reply says which process and which turn it was, and whether
// it was started to resume a session, and how long the process had been up. "demore" in the
// message: it takes 5 s before answering. Plain text on stdin (no --input-format) is one message.
// "/compact" is answered as Claude Code 2.1 does: a compact_boundary with the sizes, then an empty
// result with no usage; it isn't a turn. FAKE_COMPACT_MS: how long it takes; interrupted, it ends with
// the same empty result and no compact_boundary.
// An interrupt (control_request) ends the turn as Claude Code 2.1.321 does: an error result whose
// terminal_reason is aborted_streaming, with the process ready for the next turn. "trave" in the
// message: it takes no interrupt.
// "instructions" in the message: the reply is the system prompt it was started with, as JSON with the
// file it came from (none when it came as an argument) and its process.
// FAKE_UP: a folder where each process leaves a file with its pid as it starts.
// Its result's total_cost_usd is what the whole session has cost so far, as Claude Code's is: the
// nth turn of a process costs n cents, so a process's turns report 0.01, then 0.03, then 0.06; and
// a process resuming the session starts from the total the last one reported.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const resume = process.argv.includes('--resume')
const flag = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined)
const sessionId = flag('--resume') ?? flag('--session-id')
const systemFile = flag('--system-prompt-file')
const system = systemFile ? readFileSync(systemFile, 'utf8') : flag('--system-prompt')
const costFile = sessionId && process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, `fake-cost-${sessionId}`) : undefined
let turn = 0
let cost = resume && costFile && existsSync(costFile) ? Number(readFileSync(costFile, 'utf8')) : 0
const out = (ev) => process.stdout.write(`${JSON.stringify(ev)}\n`)
let interrupt = () => {}
if (process.env.FAKE_UP) writeFileSync(join(process.env.FAKE_UP, String(process.pid)), '')

createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    msg = { message: { content: [{ text: line }] } }
  }
  if (msg.type === 'control_request') {
    out({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id } })
    return interrupt()
  }
  const text = (msg.message?.content ?? []).map((c) => c.text ?? '').join('\n')
  if (text.trim() === '/compact') {
    out({ type: 'system', subtype: 'status', status: 'compacting' })
    if (process.env.FAKE_COMPACT_MS) {
      const cut = await new Promise((r) => {
        setTimeout(r, Number(process.env.FAKE_COMPACT_MS))
        interrupt = () => r(true)
      })
      interrupt = () => {}
      if (cut) return out({ type: 'result', subtype: 'success', result: '', usage: { input_tokens: 0, output_tokens: 0 } })
    }
    out({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'manual', pre_tokens: 70000, post_tokens: 9000 } })
    out({ type: 'result', subtype: 'success', result: '', usage: { input_tokens: 0, output_tokens: 0 } })
    return
  }
  turn++
  out({ type: 'system', subtype: 'init' })
  out({ type: 'stream_event', event: { type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 0 } } } })
  if (/demore|trave/.test(text)) {
    const cut = await new Promise((r) => {
      setTimeout(r, 5000)
      if (!/trave/.test(text)) interrupt = () => r(true)
    })
    interrupt = () => {}
    if (cut) {
      cost += turn / 100
      out({ type: 'result', subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_streaming', usage: { input_tokens: 0, output_tokens: 0 }, total_cost_usd: cost })
      return
    }
  }
  const reply = /instructions/.test(text) ? JSON.stringify({ file: systemFile, system, pid: process.pid }) : `pid=${process.pid} turn=${turn} resume=${resume} up=${Math.round(process.uptime() * 1000)}`
  out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: reply } } })
  cost += turn / 100
  if (costFile) writeFileSync(costFile, String(cost))
  out({ type: 'result', subtype: 'success', result: reply, usage: { input_tokens: 10, output_tokens: 5 }, total_cost_usd: cost })
})
