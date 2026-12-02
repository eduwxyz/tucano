// What an agent reads of a video I attached, and ver_video, the tool it looks again with. The text
// goes in with the reply to the message that brought the video (with the contact sheet as an image);
// later turns only name it, as attached images and files do (runs.ts).
import { readFile } from 'node:fs/promises'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { L } from '../shared/lang'
import type { Artifact, Step } from '../shared/types'
import { stamp, type VideoIndex } from '../shared/video'
import { snip } from './context'
import { textResult, type ToolDef } from './gateway'
import type { VideoService } from './video'

export const VER_VIDEO_NAME = 'ver_video'
const INDEX_MAX = 30_000 // characters of the index a turn carries; the rest is a call away
const STRETCH_S = 10 // a stretch with only its start: this many seconds from there

// A video I attached: its block goes to you only in the reply to the message that brought it; then
// ver_video shows it again, a stretch of it, or (with Gemini) answers a question about it.
export function verVideo(opts: { gemini: boolean }): ToolDef {
  return {
    name: VER_VIDEO_NAME,
    description: L(
      `Olha de novo um vídeo anexado numa mensagem desta conversa. O resumo de cada vídeo (falas ou linha do tempo, com horários) e uma folha com quadros dele vão pra você só na resposta à mensagem que o trouxe; depois ele aparece só pelo nome, como [vídeo anexado: nome]. Sem de, ate${opts.gemini ? ' nem pergunta' : ''}: o resumo e a folha de quadros de novo. Com de e ate (segundos): até 3 quadros inteiros desse trecho, pra ver detalhes.${opts.gemini ? ' Com pergunta: o Gemini assiste o vídeo (ou só o trecho de/ate) e responde.' : ''}`,
      `Looks again at a video attached to a message of this conversation. Each video's summary (speech or timeline, with timestamps) and a sheet of its frames go to you only in the reply to the message that brought it; after that it shows only by name, as [attached video: name]. Without de, ate${opts.gemini ? ' or pergunta' : ''}: the summary and the frame sheet again. With de and ate (seconds): up to 3 full frames of that stretch, to see details.${opts.gemini ? ' With pergunta: Gemini watches the video (or only the de/ate stretch) and answers.' : ''}`
    ),
    inputSchema: {
      type: 'object',
      properties: {
        nome: { type: 'string', description: L('O nome, como aparece em [vídeo anexado: nome]. Sem nome: o mais recente.', 'The name, as in [attached video: name]. No name: the newest.') },
        de: { type: 'number', description: L('Início do trecho, em segundos.', 'Start of the stretch, in seconds.') },
        ate: { type: 'number', description: L('Fim do trecho, em segundos.', 'End of the stretch, in seconds.') },
        ...(opts.gemini ? { pergunta: { type: 'string', description: L('O que você quer saber do vídeo, numa frase.', 'What you want to know about the video, in one sentence.') } } : {})
      }
    }
  }
}

// The block the agent reads about a video, pure: from its index, or why there is none.
export function indexText(name: string, index: VideoIndex | undefined): string {
  const status = index?.status
  if (!index || !status || status.phase === 'failed') return L(`[vídeo anexado: ${name}. Não deu pra preparar esse vídeo]`, `[attached video: ${name}. This video couldn't be prepared]`)
  if (status.phase !== 'ready') return L(`[vídeo anexado: ${name}. Ainda está sendo preparado: veja com ver_video daqui a pouco]`, `[attached video: ${name}. It is still being prepared: look with ver_video in a little while]`)
  const length = status.duration > 0 ? L(`, ${stamp(status.duration)} de duração`, `, ${stamp(status.duration)} long`) : ''
  const lines: string[] = [L(`[vídeo anexado: ${name}${length}]`, `[attached video: ${name}${length}]`)]
  if (index.description) lines.push(L('O que o Gemini viu nele:', 'What Gemini saw in it:'), index.description.trim())
  else if (index.transcript?.length) lines.push(L('O que é dito, com horários:', 'What is said, with timestamps:'), ...index.transcript.map((l) => `[${stamp(l.from)}] ${l.text}`))
  else if (status.noVoice) lines.push(L('A fala não foi transcrita: o modelo de voz deste computador ainda não foi baixado.', "The speech wasn't transcribed: this computer's voice model hasn't been downloaded yet."))
  else if (index.speechFailed) lines.push(L('Este vídeo tem som, mas não deu pra transcrever a fala: não conclua que ninguém fala nele.', "This video has sound, but its speech couldn't be transcribed: don't conclude no one speaks in it."))
  else lines.push(L('Não há fala transcrita neste vídeo.', 'There is no transcribed speech in this video.'))
  lines.push(L('Uma gravação pode terminar no meio de uma ação: o último quadro não prova que algo travou.', "A recording may end in the middle of an action: its last frame is no proof that something froze."))
  const look = [
    index.sheet && L('A imagem junto é uma folha com quadros do vídeo, cada um com seu horário.', 'The image with it is a sheet of frames from the video, each with its time.'),
    index.frames.length > 0 && L('Pra ver um trecho de perto, use ver_video com de e ate (segundos).', 'To see a stretch up close, use ver_video with de and ate (seconds).'),
    index.gemini && L('Pra perguntar algo sobre o vídeo, use ver_video com pergunta.', 'To ask something about the video, use ver_video with pergunta.')
  ].filter(Boolean)
  lines.push(...(look as string[]))
  const tail = L(`[fim de ${name}]`, `[end of ${name}]`)
  const text = lines.join('\n')
  if (text.length <= INDEX_MAX) return `${text}\n${tail}`
  return `${text.slice(0, INDEX_MAX)}\n${L(`[o resto não coube aqui: veja com ver_video, de e ate]`, `[the rest didn't fit here: see it with ver_video, de and ate]`)}\n${tail}`
}

// The step a call leaves on the reply.
export function videoStep(name: string, look: { from: number; to: number } | { question: string } | undefined, status: Step['status'] = 'done'): Omit<Step, 'id'> {
  if (look && 'question' in look) return { label: L('Perguntou sobre o vídeo', 'Asked about the video'), detail: `${name} · ${snip(look.question, 100)}`, tool: VER_VIDEO_NAME, status }
  if (look) return { label: L(`Viu ${stamp(look.from)} a ${stamp(look.to)} do vídeo`, `Watched ${stamp(look.from)} to ${stamp(look.to)} of the video`), detail: name, tool: VER_VIDEO_NAME, status }
  return { label: L('Viu um vídeo anexado', 'Looked at an attached video'), detail: name, tool: VER_VIDEO_NAME, status }
}

// The names of the videos each message brought, for its line in the transcript.
export function videoNames(videos: Artifact[]): Map<string, string[]> {
  const names = new Map<string, string[]>()
  for (const a of videos) names.set(a.messageId, [...(names.get(a.messageId) ?? []), a.name])
  return names
}

// What the videos of the messages not answered yet add to this turn: their block's text, and the
// contact sheet as an image (it counts among the turn's images).
export function videoTurn(video: VideoService, videos: Artifact[], unanswered: Set<string>): { texts: { messageId: string; text: string }[]; sheets: { messageId: string; path: string; mime: string }[] } {
  const fresh = videos.filter((a) => unanswered.has(a.messageId))
  return {
    texts: fresh.map((a) => ({ messageId: a.messageId, text: indexText(a.name, video.index(a.id)) })),
    sheets: fresh.flatMap((a) => {
      const s = video.sheet(a.id)
      return s ? [{ messageId: a.messageId, ...s }] : []
    })
  }
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)

// ver_video's answer, and the step it leaves (none when the video wasn't found).
export async function videoCall(video: VideoService, videos: Artifact[], args: Record<string, unknown>): Promise<{ result: CallToolResult; step?: Omit<Step, 'id'> }> {
  const nome = typeof args['nome'] === 'string' ? args['nome'].trim().replace(/^\[?(?:vídeo anexado|video anexado|attached video):\s*/i, '').replace(/\]$/, '') : ''
  const found = nome ? (videos.findLast((a) => a.name === nome) ?? videos.findLast((a) => a.name.toLowerCase() === nome.toLowerCase())) : videos.at(-1)
  if (!found)
    return { result: textResult(L(`Não achei o vídeo "${nome}" nesta conversa. Use o nome como aparece em [vídeo anexado: nome]: ${videos.map((a) => a.name).join(', ')}.`, `I couldn't find the video "${nome}" in this conversation. Use the name as in [attached video: name]: ${videos.map((a) => a.name).join(', ')}.`), true) }
  const index = video.index(found.id)
  if (index?.status.phase !== 'ready') return { result: textResult(indexText(found.name, index), true) }
  const de = num(args['de'])
  const ate = num(args['ate'])
  const stretch = de !== undefined || ate !== undefined ? { from: de ?? Math.max(0, (ate ?? 0) - STRETCH_S), to: ate !== undefined && ate > (de ?? 0) ? ate : (de ?? 0) + STRETCH_S } : undefined
  const pergunta = typeof args['pergunta'] === 'string' ? args['pergunta'].trim() : ''

  if (pergunta) {
    if (!video.hasKey()) return { result: textResult(L('O Gemini não está conectado, então não dá pra perguntar. Use de e ate pra ver quadros de um trecho.', "Gemini isn't connected, so you can't ask. Use de and ate to see frames of a stretch."), true) }
    try {
      const answer = await video.ask(found.id, pergunta, stretch?.from, stretch?.to)
      return { result: textResult(answer), step: videoStep(found.name, { question: pergunta }) }
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e)
      return { result: textResult(L(`O Gemini não respondeu: ${why}`, `Gemini didn't answer: ${why}`), true), step: { ...videoStep(found.name, { question: pergunta }, 'error'), error: why } }
    }
  }

  if (stretch) {
    try {
      const frames = await video.see(found.id, stretch.from, stretch.to)
      if (!frames)
        return {
          result: textResult(
            video.hasKey()
              ? L('Os quadros não estão disponíveis para este vídeo (grande demais pra abrir aqui). Use pergunta: o Gemini assiste o trecho e responde.', "Frames aren't available for this video (too big to open here). Use pergunta: Gemini watches the stretch and answers.")
              : L('Os quadros não estão disponíveis para este vídeo: ele não pode ser aberto aqui. Use o resumo que veio com a mensagem.', "Frames aren't available for this video: it can't be opened here. Use the summary that came with the message."),
            true
          )
        }
      const said = frames.length ? L(`Quadros de ${found.name} em ${frames.map((f) => stamp(f.at)).join(', ')}.`, `Frames of ${found.name} at ${frames.map((f) => stamp(f.at)).join(', ')}.`) : L(`Nenhum quadro saiu desse trecho de ${found.name}.`, `No frame came out of that stretch of ${found.name}.`)
      return { result: { content: [...frames.map((f) => ({ type: 'image' as const, data: f.data, mimeType: 'image/jpeg' })), { type: 'text', text: said }] }, step: videoStep(found.name, stretch) }
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e)
      return { result: textResult(L(`Não consegui tirar quadros desse trecho: ${why}`, `I couldn't take frames of that stretch: ${why}`), true), step: { ...videoStep(found.name, stretch, 'error'), error: why } }
    }
  }

  const sheet = video.sheet(found.id)
  const image = sheet ? await readFile(sheet.path).then((b) => b.toString('base64'), () => undefined) : undefined
  return { result: { content: [...(image ? [{ type: 'image' as const, data: image, mimeType: 'image/jpeg' }] : []), { type: 'text', text: indexText(found.name, index) }] }, step: videoStep(found.name, undefined) }
}
