import { afterEach, describe, expect, it } from "vitest"
import {
  OPENAI_CHAT_MODEL_DEFAULT,
  buildOpenAiChatCompletionBody,
  resolveOpenAiChatModelId,
} from "../openai-chat"

describe("openai-chat", () => {
  afterEach(() => {
    delete process.env.OPENAI_CHAT_MODEL
  })

  it("defaults to gpt-6-luna", () => {
    expect(OPENAI_CHAT_MODEL_DEFAULT).toBe("gpt-6-luna")
    expect(resolveOpenAiChatModelId()).toBe("gpt-6-luna")
  })

  it("honors OPENAI_CHAT_MODEL override", () => {
    process.env.OPENAI_CHAT_MODEL = "  custom-model  "
    expect(resolveOpenAiChatModelId()).toBe("custom-model")
  })

  it("builds chat completion body with reasoning_effort none and max_completion_tokens", () => {
    const body = buildOpenAiChatCompletionBody({
      messages: [{ role: "user", content: "hi" }],
      maxCompletionTokens: 42,
    })
    expect(body).toEqual({
      model: "gpt-6-luna",
      messages: [{ role: "user", content: "hi" }],
      reasoning_effort: "none",
      max_completion_tokens: 42,
      temperature: 0,
    })
  })
})