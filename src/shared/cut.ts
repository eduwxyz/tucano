// The first `most` UTF-16 units of a text, and whether it had more. The cut
// never leaves half of a character: half an emoji shows as �, and some JSON
// readers refuse it. Fit for a text of any size, since it doesn't go through
// every character.
export const cut = (text: string, most: number): { text: string; cut: boolean } => {
  if (text.length <= most) return { cut: false, text }
  return { cut: true, text: text.slice(0, most).replace(/[\uD800-\uDBFF]$/u, '') }
}

// The text of `cut`, as the source of a function: for code the app sends to run
// where this file can't be imported, inside a page or in Pi.
export const CUT_SOURCE = String.raw`(text, most) => text.length <= most ? text : text.slice(0, most).replace(/[\uD800-\uDBFF]$/u, "")`

// The last `most` UTF-16 units of a text, without the half of a character they
// may begin with.
export const lastOf = (text: string, most: number): string =>
  text.length <= most ? text : text.slice(text.length - most).replace(/^[\uDC00-\uDFFF]/u, '')
