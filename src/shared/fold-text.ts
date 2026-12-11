// Text to compare without accents or case ("Último" = "ultimo", "AÇÕES" = "acoes"). Each composed Latin letter
// (NFC) gives back one letter, so positions match the text's own in NFC.
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}
