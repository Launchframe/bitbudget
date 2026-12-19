/** Default Chat Completions model for parsing, matching, and receipt extraction. */
export const OPENAI_CHAT_MODEL_DEFAULT = "gpt-6-luna"

/**
 * Resolved model ID: `OPENAI_CHAT_MODEL` env override or {@link OPENAI_CHAT_MODEL_DEFAULT}.
 */
export function resolveOpenAiChatModelId(): string {
  const override = process.env.OPENAI_CHAT_MODEL?.trim()
  return override || OPENAI_CHAT_MODEL_DEFAULT
}

export type OpenAiChatMessage = {
  role: "system" | "user" | "assistant" | "developer"
  content: string | Array<Record<string, unknown>>
}

export type OpenAiChatCompletionParams = {
  messages: OpenAiChatMessage[]
  maxCompletionTokens: number
  temperature?: number
  /** Defaults to {@link resolveOpenAiChatModelId}. */
  modelId?: string
}

/**
 * Request body for `POST /v1/chat/completions` against GPT-6 Luna (GPT-4.x migration).
 * Uses `reasoning_effort: "none"` for fast drop-in parity and `max_completion_tokens`
 * (preferred over deprecated `max_tokens` for reasoning-capable models).
 */
export function buildOpenAiChatCompletionBody(
  params: OpenAiChatCompletionParams,
): Record<string, unknown> {
  return {
    model: params.modelId ?? resolveOpenAiChatModelId(),
    messages: params.messages,
    reasoning_effort: "none",
    max_completion_tokens: params.maxCompletionTokens,
    temperature: params.temperature ?? 0,
  }
}

export async function fetchOpenAiChatCompletion(
  apiKey: string,
  params: OpenAiChatCompletionParams,
): Promise<Response> {
  return fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(buildOpenAiChatCompletionBody(params)),
  })
}