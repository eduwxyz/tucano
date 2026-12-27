// Text to compare without accents or case ("Último" = "ultimo", "AÇÕES" = "acoes"). Each composed Latin letter
// (NFC) gives back one letter, so positions match the text's own in NFC.
export function foldText(text: string): string {
  // The message search folds thousands of messages at a time, and looking for marks in the whole of an accented
  // text costs many times what the accented letters alone do. In a script written mostly outside ASCII (Greek,
  // Cyrillic, Chinese) it's the other way around: the whole text at once is faster. Both give the same result.
  return (DENSE.test(text) ? bare(text) : text.replace(NOT_ASCII, bareChar)).toLowerCase()
}

const DENSE = /[\u0370-\u1fff\u3000-\ud7ff]/
const NOT_ASCII = /[\ud800-\udbff][\udc00-\udfff]|[^\x00-\x7f]/g // not the u flag: it is slow on a text with emoji
const bare = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '')

const seen = new Map<string, string>()
function bareChar(char: string): string {
  let found = seen.get(char)
  if (found === undefined) seen.set(char, (found = bare(char)))
  return found
}
