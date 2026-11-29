import Anthropic from '@anthropic-ai/sdk';

/** Thin wrapper so the rest of the app depends on one small interface and tests can stub it. */
export function createLlm({ apiKey, model, timeoutMs }) {
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 1 });
  return {
    async complete({ system, user, maxTokens }) {
      const res = await client.messages.create({
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: user }],
      });
      return res.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('');
    },
  };
}
