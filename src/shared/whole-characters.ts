// A long text is cut by its UTF-16 units, and the cut can fall in the middle of an emoji. JSON.stringify writes
// the half that is left as an escape ("\ud83d"), which strict JSON readers refuse, and the whole message with it.
export const wholeCharacters = (text: string): string => text.replace(/\p{Surrogate}/gu, '')

// For JSON.stringify: every text in what is sent.
export const wholeText = (_key: string, value: unknown): unknown => (typeof value === 'string' ? wholeCharacters(value) : value)
