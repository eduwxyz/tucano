// Texts with an emoji just before, across and just after a cut at `most`, and
// what is kept of them: the one the cut falls in is left out whole.
export const longAt = (most: number): string[] => [most - 2, most - 1, most].map((n) => `${'x'.repeat(n)}😀 and more`)

export const keptAt = (most: number): string[] => [`${'x'.repeat(most - 2)}😀`, 'x'.repeat(most - 1), 'x'.repeat(most)]
