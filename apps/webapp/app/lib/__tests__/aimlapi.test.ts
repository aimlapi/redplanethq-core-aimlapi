import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateText } from "ai";

vi.mock("~/services/llm-provider.server", () => ({
  getDefaultChatProviderType: () => "openai",
  getDefaultChatModelId: () => "gpt-5.2-2025-12-11",
  getProviderConfig: () => ({}),
  resolveApiKey: (provider: string) =>
    provider === "aimlapi" ? "aiml-test-key" : undefined,
}));
vi.mock("~/services/logger.service", () => ({
  logger: { info: vi.fn(), log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("~/services/localEmbeddings.server", () => ({ embedLocal: vi.fn() }));
vi.mock("~/services/tokenUsage.server", () => ({ recordTokenUsage: vi.fn() }));

import { aimlapiFetch, createAimlapiChatModel } from "../aimlapi.server";
import { getModel, getProvider, getModelId } from "../model.server";

const fetchMock = vi.fn();

function chatCompletion(text: string) {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-1",
      object: "chat.completion",
      created: 0,
      model: "openai/gpt-5-mini",
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: text },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function headerOf(init: RequestInit | undefined, name: string) {
  return new Headers(init?.headers).get(name);
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("aimlapiFetch", () => {
  it("allows the exact AI/ML API hosts and never follows redirects", async () => {
    fetchMock.mockResolvedValue(new Response("{}"));
    await aimlapiFetch("https://api.aimlapi.com/v1/chat/completions", {
      headers: { Authorization: "Bearer k" },
    });
    await aimlapiFetch(new URL("https://tools.aimlapi.com/v1/tools/run"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.redirect).toBe("error");
    }
  });

  it.each([
    "https://evil.example/v1/chat/completions",
    "https://api.aimlapi.com.evil.example/v1",
    "https://evil-api.aimlapi.com/v1",
    "https://aimlapi.com/v1",
    "http://api.aimlapi.com/v1/chat/completions",
  ])("refuses to send credentials to %s", async (url) => {
    await expect(
      aimlapiFetch(url, { headers: { Authorization: "Bearer k" } }),
    ).rejects.toThrow("Refusing to send AI/ML API credentials");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("AI/ML API chat model", () => {
  it("posts chat/completions to api.aimlapi.com with the key as Bearer", async () => {
    fetchMock.mockResolvedValue(chatCompletion("hi"));
    const { text } = await generateText({
      model: createAimlapiChatModel("openai/gpt-5-mini", "byok-key"),
      prompt: "ping",
    });
    expect(text).toBe("hi");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.aimlapi.com/v1/chat/completions");
    expect(headerOf(init, "authorization")).toBe("Bearer byok-key");
    expect(init.redirect).toBe("error");
    expect(JSON.parse(init.body).model).toBe("openai/gpt-5-mini");
  });

  it("routes aimlapi/ model strings through getModel with AIMLAPI_API_KEY", async () => {
    expect(getProvider("aimlapi/anthropic/claude-sonnet-4.5")).toBe("aimlapi");
    expect(getModelId("aimlapi/anthropic/claude-sonnet-4.5")).toBe(
      "anthropic/claude-sonnet-4.5",
    );
    fetchMock.mockResolvedValue(chatCompletion("ok"));
    await generateText({
      model: getModel("aimlapi/anthropic/claude-sonnet-4.5") as any,
      prompt: "ping",
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.aimlapi.com/v1/chat/completions");
    expect(headerOf(init, "authorization")).toBe("Bearer aiml-test-key");
    expect(JSON.parse(init.body).model).toBe("anthropic/claude-sonnet-4.5");
  });

  it("does not follow a redirect off api.aimlapi.com", async () => {
    // A real fetch with redirect: "error" rejects on any 3xx; emulate that.
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      if (init.redirect === "error")
        throw new TypeError("fetch failed: redirect");
      return chatCompletion("leaked");
    });
    await expect(
      generateText({
        model: createAimlapiChatModel("openai/gpt-5-mini", "byok-key"),
        prompt: "ping",
        maxRetries: 0,
      }),
    ).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      String(fetchMock.mock.calls[0][0]).startsWith("https://api.aimlapi.com/"),
    ).toBe(true);
  });

  it("leaves other providers on their existing paths", () => {
    expect(getProvider("openrouter/anthropic/claude-3.5-haiku")).toBe(
      "openrouter",
    );
    expect(getProvider("gpt-5.2-2025-12-11")).toBe("openai");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
