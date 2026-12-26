import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import type { Settings } from '../src/shared/types'
import { Wiki } from '../src/core/wiki'
import { WikiCurator } from '../src/core/wiki-curator'
import { L } from '../src/shared/lang'
import { extractAttachment, extractFile, extractLink, MAX_FILE, MAX_ZIP_READ, parseCsv } from '../src/core/wiki-extract'

// The smallest PDF with one line of text (pdf.js rebuilds the missing cross-reference table).
const pdf = (line: string): Buffer => {
  const stream = `BT /F1 18 Tf 20 100 Td (${line}) Tj ET`
  return Buffer.from(
    `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${stream.length}>>stream\n${stream}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`,
    'latin1'
  )
}
// A Word file with two paragraphs.
const docx = async (paras: string[]): Promise<Buffer> => {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`)
  return zip.generateAsync({ type: 'nodebuffer' })
}

// A time of the day, or a sum of hours: ExcelJS counts both from the day before the first of the sheet.
const sheetTime = (hours: number, minutes: number, day = Date.UTC(1899, 11, 30)): Date => new Date(day + (hours * 60 + minutes) * 60_000)

describe('reading files and links', () => {
  it('reads a PDF, a Word file, a spreadsheet, a CSV and text', async () => {
    expect(await extractFile('contrato.pdf', pdf('Contrato Silva e Souza'))).toContain('Contrato Silva e Souza')
    expect(await extractFile('contrato.docx', await docx(['Cliente: Silva & Souza', 'Valor: R$ 4.800']))).toBe('Cliente: Silva &amp; Souza\n\nValor: R$ 4.800'.replace('&amp;', '&'))
    const book = new ExcelJS.Workbook()
    const sheet = book.addWorksheet('Gastos')
    sheet.addRow(['Mês', 'Mercado'])
    sheet.addRow(['Outubro', 1390])
    expect(await extractFile('gastos.xlsx', Buffer.from(await book.xlsx.writeBuffer()))).toBe('## Gastos\n\n| Mês | Mercado |\n| --- | --- |\n| Outubro | 1390 |')
    expect(await extractFile('g.csv', Buffer.from('nome;valor\n"Silva; Souza";4800\n'))).toContain('| Silva; Souza | 4800 |')
    expect(await extractFile('n.md', Buffer.from('# Nota\n\nTexto.'))).toBe('# Nota\n\nTexto.')
    await expect(extractFile('foto.heic', Buffer.from('x'))).rejects.toThrow('.heic')
  })

  it('reads formatted text, links, errors, formulas and dates as the sheet shows them', async () => {
    const book = new ExcelJS.Workbook()
    const sheet = book.addWorksheet('Plano')
    const site = { richText: [{ text: 'Nosso ' }, { font: { bold: true }, text: 'site' }] }
    const day = new Date(Date.UTC(2026, 0, 5))
    sheet.addRow([site, { error: '#REF!' }, { formula: 'NA()', result: { error: '#N/A' } }, { formula: '1+1', result: 2 }, { formula: 'A9' }, { text: 'loja', hyperlink: 'https://exemplo.com' }, day])
    // @ts-expect-error ExcelJS types a link's text as plain, and reads it formatted all the same.
    sheet.getCell('A2').value = { text: site, hyperlink: 'https://exemplo.com' }
    sheet.getCell('G2').value = { formula: 'G1', result: day }
    sheet.getCell('G2').numFmt = 'dd/mm/yyyy'
    const text = await extractFile('plano.xlsx', Buffer.from(await book.xlsx.writeBuffer()))
    expect(text.split('\n').filter((l) => l.startsWith('| ') && !l.includes('---'))).toEqual([
      '| Nosso site | #REF! | #N/A | 2 |  | loja | 05/01/2026 |',
      '| Nosso site |  |  |  |  |  | 05/01/2026 |'
    ])
    expect(text).toContain('(1 fórmula desta planilha está sem resultado salvo')
  })

  it('says how many formulas have no result to read, a date that is not one included', async () => {
    const book = new ExcelJS.Workbook()
    const sheet = book.addWorksheet('Gastos')
    sheet.addRows([['a', 10], ['b', { formula: 'B1*3' }], ['Total', { formula: 'SUM(B1:B2)' }], ['Quando', { formula: 'NA()', result: { error: '#N/A' } }]])
    sheet.getCell('B4').numFmt = 'dd/mm/yyyy'
    book.addWorksheet('Certa').addRow([{ formula: '1+1', result: 2 }])
    const text = await extractFile('gastos.xlsx', Buffer.from(await book.xlsx.writeBuffer()))
    const [first, second] = text.split('## Certa')
    expect(first).toBe('## Gastos\n\n(3 fórmulas desta planilha estão sem resultado salvo, ou com resultado vazio: a célula aparece em branco aqui, e pode faltar um total)\n\n| a | 10 |\n| --- | --- |\n| b |  |\n| Total |  |\n| Quando |  |\n\n')
    expect(second).toBe('\n\n| 2 |\n| --- |')
  })

  it('reads a time, a sum of hours and a day with its time by the format of their cells', async () => {
    const book = new ExcelJS.Workbook()
    const sheet = book.addWorksheet('Horas')
    const cells: [Date, string, string][] = [
      [sheetTime(8, 30), 'h:mm', '08:30'],
      [sheetTime(37, 15), '[h]:mm', '37:15'],
      [sheetTime(37, 15), 'hh:mm', '13:15'],
      [sheetTime(8, 30), 'dd/mm/yyyy hh:mm', '08:30'],
      [sheetTime(8, 5, Date.UTC(2026, 0, 5)), 'hh:mm', '05/01/2026 08:05'],
      [sheetTime(8, 5, Date.UTC(2026, 0, 5)), 'dd/mm/yyyy hh:mm', '05/01/2026 08:05'],
      [sheetTime(8, 5, Date.UTC(2026, 0, 5)), 'dd/mm/yyyy', '05/01/2026'],
      [sheetTime(8, 5, Date.UTC(2026, 0, 5)), 'dd/mm/yyyy [hh]:mm', '05/01/2026']
    ]
    for (const [k, [value, format]] of cells.entries()) {
      sheet.getCell(k + 1, 1).value = value
      sheet.getCell(k + 1, 1).numFmt = format
    }
    const text = await extractFile('horas.xlsx', Buffer.from(await book.xlsx.writeBuffer()))
    expect(text.split('\n').filter((l) => l.startsWith('| ') && !l.includes('---'))).toEqual(cells.map((c) => `| ${c[2]} |`))
  })

  it('keeps a formula that comes to 0 or to false', async () => {
    const book = new ExcelJS.Workbook()
    book.addWorksheet('Saldo').addRow([{ formula: '1-1', result: 7 }, { formula: '1>2', result: 8 }])
    // ExcelJS doesn't write these two results, so they go in as Excel writes them.
    const zip = await JSZip.loadAsync(await book.xlsx.writeBuffer())
    const path = 'xl/worksheets/sheet1.xml'
    const xml = await zip.file(path)!.async('string')
    zip.file(path, xml.replace('<v>7</v>', '<v>0</v>').replace(/<c r="B1"([^>]*)>(.*?)<v>8<\/v>/, '<c r="B1" t="b">$2<v>0</v>'))
    expect(await extractFile('saldo.xlsx', await zip.generateAsync({ type: 'nodebuffer' }))).toBe('## Saldo\n\n| 0 | false |\n| --- | --- |')
  })

  it('reads a table of 150,000 rows', async () => {
    await expect(extractFile('longa.csv', Buffer.from('n\n'.repeat(150_000)))).resolves.toContain('149599')
  })

  it('splits CSV with quotes, commas and line breaks inside', () => {
    expect(parseCsv('a,b\n"x, y","linha\nquebrada"\n')).toEqual([['a', 'b'], ['x, y', 'linha\nquebrada']])
  })

  it("takes a page's main content, not its menu", async () => {
    const html = '<html><head><title>Guia</title></head><body><nav>Menu Início Contato</nav><article><h1>Piso vinílico</h1><p>É mais barato e rápido de instalar que o porcelanato, e aguenta bem a umidade da cozinha.</p><ul><li>Prazo médio: 45 dias</li></ul></article><footer>Rodapé</footer></body></html>'
    const page = await extractLink('https://exemplo.com/guia', (async () => new Response(html, { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch)
    expect(page.title).toBe('Guia')
    expect(page.text).toContain('aguenta bem a umidade')
    expect(page.text).toContain('- Prazo médio: 45 dias')
    expect(page.text).not.toContain('Rodapé')
    await expect(extractLink('ftp://x')).rejects.toThrow('http')
  })
})

// A .zip built in the test; `claim` rewrites what its table of contents says an entry unpacks to.
const zipOf = async (files: Record<string, string | Buffer>): Promise<Buffer> => {
  const zip = new JSZip()
  for (const [name, data] of Object.entries(files)) zip.file(name, data)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
const claim = (zip: Buffer, sizes: Record<string, number>): Buffer => {
  const out = Buffer.from(zip)
  for (let at = 0; at + 46 <= out.length; at++) {
    if (out.readUInt32LE(at) !== 0x02014b50) continue
    const name = out.subarray(at + 46, at + 46 + out.readUInt16LE(at + 28)).toString('utf8')
    if (name in sizes) out.writeUInt32LE(sizes[name]!, at + 24)
  }
  return out
}

describe('a .zip attached to a message', () => {
  it('lists what is in it and reads the files it can, in memory', async () => {
    const zip = await zipOf({
      'relatorio/notas.txt': 'Reunião às 15h com a Ana',
      'relatorio/gastos.csv': 'mês;valor\noutubro;1390\n',
      'relatorio/app.py': 'def soma(a, b):\n    return a - b',
      'relatorio/foto.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]),
      'relatorio/dados.bin': Buffer.from([0, 1, 2, 3, 0, 255]),
      'relatorio/velho.zip': await zipOf({ 'dentro.txt': 'não abre' }),
      '__MACOSX/relatorio/._notas.txt': Buffer.from([0, 5, 22, 7]),
      'relatorio/.DS_Store': Buffer.from([0, 0, 0, 1])
    })
    const text = await extractAttachment('relatorio.zip', zip)
    expect(text).toContain(L('core.wikiExtract.zipFiles', { n: 6 }))
    expect(text).toContain('## relatorio/notas.txt\n\nReunião às 15h com a Ana')
    expect(text).toContain('| outubro | 1390 |')
    expect(text).toContain('return a - b') // code reads as plain text, as an attached file does
    expect(text).toContain(`- relatorio/foto.png (7 B) — ${L('core.wikiExtract.zipSkipImage')}`)
    expect(text).toContain(`- relatorio/dados.bin (6 B) — ${L('core.wikiExtract.zipSkipBinary')}`)
    expect(text).toContain(`relatorio/velho.zip (`)
    expect(text).toContain(L('core.wikiExtract.zipSkipZip'))
    expect(text).not.toContain('não abre') // a zip inside the zip is never opened
    expect(text).not.toMatch(/__MACOSX|DS_Store/)
  })

  it('refuses an entry over the cap from its table of contents, without inflating it', async () => {
    const big = claim(await zipOf({ 'grande.txt': 'pequeno de verdade', 'ok.txt': 'lido' }), { 'grande.txt': MAX_FILE + 1 })
    const text = await extractAttachment('a.zip', big)
    expect(text).toContain(`grande.txt (20.0 MB) — ${L('core.wikiExtract.fileIsOverMaxfileMb', { maxFile: MAX_FILE / 1024 / 1024 })}`)
    expect(text).not.toContain('pequeno de verdade')
    expect(text).toContain('## ok.txt\n\nlido')
  })

  it('stops reading past the total unpacked and past the number of files, and still lists them', async () => {
    const files: Record<string, string> = {}
    for (let k = 0; k < 11; k++) files[`parte${k}.txt`] = `parte ${k}`
    const sizes = Object.fromEntries(Object.keys(files).map((n) => [n, 19 * 1024 * 1024]))
    const total = await extractAttachment('a.zip', claim(await zipOf(files), sizes))
    expect(total).toContain(`parte10.txt (19.0 MB) — ${L('core.wikiExtract.zipSkipTotal')}`)

    const many: Record<string, string> = {}
    for (let k = 0; k <= MAX_ZIP_READ; k++) many[`f${String(k).padStart(3, '0')}.txt`] = `arquivo ${k}`
    const count = await extractAttachment('a.zip', await zipOf(many))
    expect(count).toContain(`arquivo ${MAX_ZIP_READ - 1}`)
    expect(count).toContain(`f${MAX_ZIP_READ}.txt (`)
    expect(count).toContain(L('core.wikiExtract.zipSkipCount', { max: MAX_ZIP_READ }))
    expect(count).not.toContain(`arquivo ${MAX_ZIP_READ}\n`)
  })

  it('says a broken zip is broken, and an empty one is empty', async () => {
    await expect(extractAttachment('a.zip', Buffer.from('isto não é um zip'))).rejects.toThrow(L('core.zip.thatZipFileIsCorruptedOr'))
    const zip = await zipOf({ 'a.txt': 'texto' })
    const cut = Buffer.from(zip)
    cut.fill(0, 0, 40) // the entry's own bytes, not the table of contents
    expect(await extractAttachment('a.zip', cut)).toContain(`a.txt (5 B) — ${L('core.zip.thatZipFileIsCorruptedOr')}`)
    expect(await extractAttachment('a.zip', await zipOf({}))).toBe(L('core.wikiExtract.zipIsEmpty'))
  })

  it('lists a password-protected file as not read, and still reads the rest', async () => {
    const zip = Buffer.from(await zipOf({ 'segredo.txt': 'não sai', 'aberto.txt': 'sai' }))
    for (let at = 0; at + 46 <= zip.length; at++) {
      if (zip.readUInt32LE(at) !== 0x02014b50) continue
      if (zip.subarray(at + 46, at + 46 + zip.readUInt16LE(at + 28)).toString('utf8') === 'segredo.txt') zip.writeUInt16LE(zip.readUInt16LE(at + 8) | 1, at + 8)
    }
    const text = await extractAttachment('a.zip', zip)
    expect(text).toContain(`- segredo.txt (8 B) — ${L('core.wikiExtract.zipSkipLocked')}`)
    expect(text).not.toContain('não sai')
    expect(text).toContain('## aberto.txt\n\nsai')
  })

  it('leaves every other file to extractFile, and the wiki still refuses a .zip', async () => {
    expect(await extractAttachment('n.md', Buffer.from('# Nota'))).toBe('# Nota')
    await expect(extractFile('a.zip', await zipOf({ 'a.txt': 'x' }))).rejects.toThrow('.zip')
  })
})

describe('a document brought to the wiki', () => {
  it('keeps the original, reads it in parts and turns it into pages', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tucano-wiki-'))
    const w = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db') })
    w.init(false)
    const prompts: string[] = []
    const curator = new WikiCurator({
      wiki: w,
      db: { conversation: () => undefined, messagesAfter: () => [], messagesSaidAfter: () => [], message: () => undefined, saveMessage: () => {}, agents: () => [] },
      settings: () => ({ workspaceName: 'Ana' }) as Settings,
      llm: async (_s, prompt) => {
        prompts.push(prompt)
        const part = /parte (\d) de/.exec(prompt)?.[1] ?? '1'
        return JSON.stringify({ guardar: true, titulo_fonte: 'Contrato', mudancas: [{ op: 'create', pagina: `Cláusulas ${part}`, tipo: 'Assunto', texto: `Parte ${part} do contrato.` }] })
      },
      emitMessage: () => {}
    })
    const long = Array.from({ length: 30 }, (_, k) => `Cláusula ${k + 1}. ${'Texto do contrato. '.repeat(120)}`).join('\n\n')
    const src = w.addSource({ title: 'Contrato Silva', text: long, kind: 'file', file: { name: 'contrato.pdf', data: Buffer.from('%PDF') }, by: 'me', status: 'reading' })
    expect(existsSync(w.originalPath(src.id)!)).toBe(true)
    expect(readFileSync(w.originalPath(src.id)!, 'utf8')).toBe('%PDF')
    await curator.ingest(src.id)
    expect(prompts.length).toBeGreaterThan(1)
    expect(prompts[0]).toContain('documento que a pessoa trouxe')
    expect(w.source(src.id)).toMatchObject({ status: 'done', changes: prompts.length })
    expect(w.page('Cláusulas 1')!.body).toMatch(/Fontes: \[\[fontes\/.+\|Contrato Silva\]\]/)

    // a note: kept on purpose; a curator that fails marks the source as failed
    const broken = new WikiCurator({ wiki: w, db: { conversation: () => undefined, messagesAfter: () => [], messagesSaidAfter: () => [], message: () => undefined, saveMessage: () => {}, agents: () => [] }, settings: () => ({}) as Settings, llm: async () => { throw new Error('sem modelo') }, emitMessage: () => {} })
    const note = w.addSource({ title: 'Lembrete', text: 'O Marcos prefere WhatsApp depois das 18h.', kind: 'note', by: 'me', status: 'reading' })
    await broken.ingest(note.id)
    expect(w.source(note.id)).toMatchObject({ status: 'failed', error: 'sem modelo' })
  })
})
