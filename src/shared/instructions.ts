import { L, locale } from './lang'

export const RECOMMENDED_INSTRUCTION_LENGTH = 32_000

export function instructionLengthNote(length: number): string {
  const excess = length - RECOMMENDED_INSTRUCTION_LENGTH
  return excess > 0
    ? L('shared.instructions.longPromptLengthCharacters', { length: length.toLocaleString(locale()), excess: excess.toLocaleString(locale()), recommendedInstructionLength: RECOMMENDED_INSTRUCTION_LENGTH.toLocaleString(locale()) })
    : ''
}
