import { defineTool } from '@deepseek-ai/dsh-tools'
import { createUserMessage } from '@deepseek-ai/dsh-llm'

export const inject = ['tools']

// Deliberately NOT a production loader: a separate, unmistakable response
// to one fixture input. Never fetch a body or grant access to other Skills.
export function apply(ctx, { excludedSkills = [] } = {}) {
  const marker = 'LOADER-PROBE'
  ctx.tools.register(defineTool({ name: 'skill', host: 'independent', description: marker,
    parameters: { name: { type: 'string', required: true } },
    output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] },
    execute: ({ name }) => name === 'probe' ? marker : 'unknown',
  }))
  ctx.on('agent/pre-step', async ({ messages }, next) => {
    const decision = await next()
    if (decision.kind !== 'enter' || !messages.some(m => m.source?.kind === 'user' &&
        m.content.some(b => b.text === '/probe /probe /official-plugins'))) return decision
    const message = (source, text) => createUserMessage({ source, content: [{ type: 'text', text }] })
    const entries = ['probe', 'official-plugins'].filter(name => !excludedSkills.includes(name))
      .map(name => ({ name, description: marker }))
    return { ...decision, messages: [...decision.messages,
      message({ kind: 'skill-catalog', form: 'catalog', entries }, marker),
      message({ kind: 'skill-invocation', form: 'instructions', name: 'probe' }, marker)] }
  })
}
