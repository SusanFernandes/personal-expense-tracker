import { createGroq } from "@ai-sdk/groq";
import { createXai } from "@ai-sdk/xai";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
export const DEFAULT_XAI_MODEL = "grok-4-1-fast-reasoning";

/**
 * Returns the chat model. Groq is used when GROQ_API_KEY is set,
 * otherwise Grok (xAI) when XAI_API_KEY is set, otherwise null.
 */
export function getChatModel() {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    return createGroq({ apiKey: groqKey })(process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL);
  }
  const xaiKey = process.env.XAI_API_KEY?.trim();
  if (xaiKey) {
    return createXai({ apiKey: xaiKey })(process.env.XAI_MODEL?.trim() || DEFAULT_XAI_MODEL);
  }
  return null;
}
