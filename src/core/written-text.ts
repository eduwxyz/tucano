import { isUtf8 } from 'node:buffer'

// A text file as it was written: UTF-8, or the letters of Windows, one byte each, in which Excel saves a CSV and older
// programs a text. Those are read as Turkish, the same as the Western ones but for a few, such as the Icelandic ð and þ.
// UTF-8 with some broken characters stays UTF-8: what tells is whether more of its letters beyond the plain ones are
// broken than whole. One whole letter among broken ones isn't enough, as an É and the quote after it are also UTF-8.
export function writtenText(data: Buffer): string {
  const text = data.toString('utf8')
  if (isUtf8(data) || text.startsWith('\uFEFF')) return text
  const broken = text.match(/\uFFFD/g)?.length ?? 0
  const whole = text.match(/[^\0-\x7F\uFFFD]/gu)?.length ?? 0
  return broken > whole ? new TextDecoder('windows-1254').decode(data) : text
}
