import { MockLanguageModelV4 } from 'ai/test';

export const usage = (input = 10, output = 5) => ({
  inputTokens: { total: input, noCache: input, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: output, text: output, reasoning: undefined },
});

type Step = { text: string } | { tool: string; input: object };

/** A scripted model: each call to generate() plays the next step (a tool call, or the final text). */
export function scriptedModel(steps: Step[] | ((callIndex: number) => Step)) {
  let i = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      const step = typeof steps === 'function' ? steps(i) : (steps[Math.min(i, steps.length - 1)] as Step);
      i++;
      if ('tool' in step) {
        return { content: [{ type: 'tool-call' as const, toolCallId: `call-${i}`, toolName: step.tool, input: JSON.stringify(step.input) }], finishReason: { unified: 'tool-calls' as const, raw: 'tool_calls' }, usage: usage(), warnings: [] };
      }
      return { content: [{ type: 'text' as const, text: step.text }], finishReason: { unified: 'stop' as const, raw: 'stop' }, usage: usage(), warnings: [] };
    },
  });
  return model;
}
