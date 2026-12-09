import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
  exaSearch: vi.fn(),
}));

vi.mock("~/env.server", () => ({ env: state.env }));
vi.mock("~/services/logger.service", () => ({
  logger: { info: vi.fn(), log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("~/services/llm-provider.server", () => ({
  resolveModelForWorkspace: async () => ({
    modelId: "openai/test",
    apiKey: undefined,
  }),
}));
vi.mock("exa-js", () => ({
  default: class {
    searchAndContents = state.exaSearch;
  },
}));
// The agent just calls web_search once, so the test sees which backend ran.
vi.mock("~/lib/model.server", () => ({
  createAgent: (_model: string, _prompt: string, tools: any) => ({
    generate: async () => ({
      text: String(
        await tools.web_search.execute({
          query: "q",
          numResults: 1,
          useAutoprompt: true,
        }),
      ),
    }),
  }),
}));

import { runWebExplorer } from "~/services/agent/explorers/web-explorer";

const fetchMock = vi.fn();

beforeEach(() => {
  for (const k of Object.keys(state.env)) delete state.env[k];
  state.exaSearch.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("runWebExplorer backend selection", () => {
  it("uses AI/ML API only when neither Exa nor Keenable is configured", async () => {
    state.env.AIMLAPI_API_KEY = "aiml-test";
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "completed",
          output: {
            results: [{ title: "T", url: "https://x.com", snippet: "s" }],
          },
        }),
      ),
    );
    const result = await runWebExplorer("q");
    expect(result.success).toBe(true);
    expect(result.data).toContain("URL: https://x.com");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://tools.aimlapi.com/v1/tools/run",
    );
  });

  it("keeps Keenable ahead of AI/ML API, and the AI/ML API key never reaches it", async () => {
    state.env.KEENABLE_API_KEY = "kn-test";
    state.env.AIMLAPI_API_KEY = "aiml-test";
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ results: [] })),
    );
    await runWebExplorer("q");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.keenable.ai/v1/search");
    expect(JSON.stringify(init.headers)).not.toContain("aiml-test");
  });

  it("keeps Exa as the default when its key is set", async () => {
    state.env.EXA_API_KEY = "exa-test";
    state.env.AIMLAPI_API_KEY = "aiml-test";
    state.exaSearch.mockResolvedValueOnce({ results: [] });
    await runWebExplorer("q");
    expect(state.exaSearch).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports web search as unavailable with no keys at all", async () => {
    const result = await runWebExplorer("q");
    expect(result).toMatchObject({
      success: false,
      error: "Web search not configured",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
