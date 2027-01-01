// A CSV as Excel saves it where the comma is the decimal sign: a semicolon between the columns and, unless asked for
// UTF-8, the letters of Windows. The table a person opens and what an agent reads have to agree on both.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { extractAttachment, extractFile, parseCsv } from '../src/core/wiki-extract'

const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { document, window, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')
const { FileViewer } = await import('../src/renderer/src/components/FileViewer')

let close = async (): Promise<void> => {}
afterEach(() => close())
// The table a person sees, row by row.
async function seen(text: string, name = 'clientes.csv'): Promise<string[][]> {
  const root = createRoot(document.getElementById('root')!)
  close = () => act(async () => root.unmount())
  await act(async () => root.render(<FileViewer url="tucano://f" kind="csv" name={name} title={name} size={1} loadText={async () => text} />))
  return [...document.querySelectorAll('table.csv tr')].map((r) => [...r.children].map((c) => c.textContent!))
}

const FILES: [string, string, string[][]][] = [
  [
    'semicolons, with a comma in a name of the first line',
    'Cliente;Cidade,UF;Valor\nAna;Recife,PE;10,50',
    [
      ['Cliente', 'Cidade,UF', 'Valor'],
      ['Ana', 'Recife,PE', '10,50']
    ]
  ],
  ['one column, with a semicolon in most of its texts', 'Comments\nGreat; fast\nGood; cheap\nSlow; bad', [['Comments'], ['Great; fast'], ['Good; cheap'], ['Slow; bad']]],
  [
    'semicolons, with a comma in a value',
    'Cliente;Preço;Pagamento\r\nSão João;R$ 1.234,56;à vista\r\n',
    [
      ['Cliente', 'Preço', 'Pagamento'],
      ['São João', 'R$ 1.234,56', 'à vista']
    ]
  ],
  [
    'semicolons, with a comma from the first line on',
    'São João;R$ 1.234,56;à vista\r\nAna;9,90;a prazo',
    [
      ['São João', 'R$ 1.234,56', 'à vista'],
      ['Ana', '9,90', 'a prazo']
    ]
  ],
  [
    'semicolons, with a comma and a space in every line',
    'Nome;Cidade, UF\nAna;Recife, PE',
    [
      ['Nome', 'Cidade, UF'],
      ['Ana', 'Recife, PE']
    ]
  ],
  [
    'semicolons, with a comma between quotes',
    '"Recife,PE";10\n"Natal,RN";7',
    [
      ['Recife,PE', '10'],
      ['Natal,RN', '7']
    ]
  ],
  ['semicolons, under a title', 'Vendas\nCliente;Valor\nAna;10,50', [['Vendas'], ['Cliente', 'Valor'], ['Ana', '10,50']]],
  ['semicolons, under a title with a comma', 'Saldo: 1.234,56\nData;Valor\n01/12;10,50', [['Saldo: 1.234,56'], ['Data', 'Valor'], ['01/12', '10,50']]],
  [
    'semicolons, with a space after each',
    'Nome; Cidade; Valor\nAna; Recife; 10,50',
    [
      ['Nome', ' Cidade', ' Valor'],
      ['Ana', ' Recife', ' 10,50']
    ]
  ],
  [
    'commas, with semicolons in a value',
    'Nome,Nota\nAna,bom;rápido;barato',
    [
      ['Nome', 'Nota'],
      ['Ana', 'bom;rápido;barato']
    ]
  ],
  [
    'commas, with more semicolons than commas in every line',
    'Nome,Notas (P1;P2;P3)\nAna,7;8;9\nBia,5;6;7',
    [
      ['Nome', 'Notas (P1;P2;P3)'],
      ['Ana', '7;8;9'],
      ['Bia', '5;6;7']
    ]
  ],
  [
    'commas, with semicolons between quotes',
    '"a;b;c",d\n"x;y",2',
    [
      ['a;b;c', 'd'],
      ['x;y', '2']
    ]
  ],
  [
    'commas, with a space after each',
    'Nome, Tags\nAna, a;b\nBia, c;d',
    [
      ['Nome', ' Tags'],
      ['Ana', ' a;b'],
      ['Bia', ' c;d']
    ]
  ],
  [
    'commas, and numbers alone',
    '1,2,3\n4,5,6',
    [
      ['1', '2', '3'],
      ['4', '5', '6']
    ]
  ],
  ['one column', 'Nome\nAna', [['Nome'], ['Ana']]]
]

describe('the columns of a CSV', () => {
  it.each(FILES)('%s: a person sees each value in its own', async (_, text, rows) => {
    expect(await seen(text)).toEqual(rows)
  })
  it.each(FILES)('%s: an agent reads each value in its own', (_, text, rows) => {
    expect(parseCsv(text)).toEqual(rows)
  })
  it('leaves a file separated by tabs as it was', async () => {
    expect(await seen('Nome\tTags\nAna\ta;b', 'nomes.tsv')).toEqual([
      ['Nome', 'Tags'],
      ['Ana', 'a;b']
    ])
  })
})

describe('the letters of a text file', () => {
  const windows = (text: string): Buffer => Buffer.from(text, 'latin1') // the same bytes as Windows' for these letters
  const TABLE = '| Cliente | Valor |\n| --- | --- |\n| São João | 10,50 |'

  it('reads a CSV that Excel saved in the letters of Windows', async () => {
    expect(await extractFile('a.csv', windows('Cliente;Valor\r\nSão João;10,50\r\n'))).toBe(TABLE)
    expect(await extractAttachment('a.csv', windows('Cliente;Valor\r\nSão João;10,50\r\n'))).toBe(TABLE)
  })
  it('reads one in UTF-8 as before', async () => {
    expect(await extractFile('a.csv', Buffer.from('Cliente;Valor\r\nSão João;10,50\r\n'))).toBe(TABLE)
  })
  it('reads the quotes and the letters that only Windows has there, and the Turkish ones', async () => {
    expect(await extractFile('a.txt', Buffer.concat([Buffer.from([0x93]), windows('AÇAÍ DO CAFÉ'), Buffer.from([0x94])]))).toBe('“AÇAÍ DO CAFÉ”')
    expect(await extractFile('a.txt', Buffer.from([0x49, 0xfe, 0xfd, 0x6b, 0x20, 0xdd, 0xe7]))).toBe('Işık İç')
  })
  it('keeps UTF-8 with a broken character as UTF-8', async () => {
    expect(await extractFile('a.txt', Buffer.concat([Buffer.from('São Paulo '), Buffer.from([0xff])]))).toBe('São Paulo \uFFFD')
    expect(await extractFile('a.txt', Buffer.from('S\uFFFDo Paulo'))).toBe('S\uFFFDo Paulo')
  })
})
