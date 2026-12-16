import { L, locale } from './lang'

export const RECOMMENDED_SKILL_BODY_LENGTH = 10_000
// Past the recommendation a recipe is kept whole; this is only the ceiling for one that isn't a
// recipe at all (a file pasted by mistake, an agent writing on and on), far above any real one.
export const MAX_SKILL_BODY_LENGTH = 1_000_000
export const tooLongSkill = (): string =>
  L('shared.skills.recipeIsOverMaxskillbodylength', { maxSkillBodyLength: MAX_SKILL_BODY_LENGTH.toLocaleString(locale()) })

export function skillLengthNote(length: number): string {
  const excess = length - RECOMMENDED_SKILL_BODY_LENGTH
  return excess > 0
    ? L('shared.skills.longRecipeLengthCharacters', { length: length.toLocaleString(locale()), excess: excess.toLocaleString(locale()), recommendedSkillBodyLength: RECOMMENDED_SKILL_BODY_LENGTH.toLocaleString(locale()) })
    : ''
}

export const overlongSkillNote = (name: string, length: number): string => {
  const note = skillLengthNote(length)
  return note ? `${name} · ${note}` : ''
}
