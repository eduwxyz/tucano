// What a table has under a word of its own. A word from outside (a service, a model) may be one that every
// object has, as `constructor`, and `table[word]` then finds a function where the table has nothing.
export const ownValue = <T>(table: Readonly<Record<string, T>>, word: string): T | undefined => (Object.hasOwn(table, word) ? table[word] : undefined)
