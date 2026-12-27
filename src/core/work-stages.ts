// `work_stages`: the agent says what a longer piece of work is made of and where it is, and the person follows it on the
// work's card and in its panel (src/shared/work-view.ts). It changes nothing and asks nothing: an agent that never
// calls it is followed by what it does.
import { L } from '../shared/lang'
import { MAX_STAGES, MAX_STAGE_TITLE, MIN_STAGES } from '../shared/work-plan'
import type { ToolDef } from './gateway'

export const WORK_STAGES: ToolDef = {
  name: 'work_stages',
  get description() {
    return L('core.workStages.description')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        stages: {
          type: 'array',
          minItems: MIN_STAGES,
          maxItems: MAX_STAGES,
          items: {
            type: 'object',
            properties: { title: { type: 'string', maxLength: MAX_STAGE_TITLE, description: L('core.workStages.title') }, state: { type: 'string', enum: ['done', 'now', 'next'] } },
            required: ['title', 'state']
          }
        }
      },
      required: ['stages']
    }
  }
}
