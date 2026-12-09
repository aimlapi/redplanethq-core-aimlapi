import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  aimlapiGetContents,
  aimlapiWebSearch,
} from "~/services/agent/explorers/aimlapi-web";

const fetchMock = vi.fn();

function runResponse(output: unknown, extra: Record<string, unknown> = {}) {
  return new Response(
    JSON.stringify({ status: "completed", is_error: false, output, ...extra }),
    { status: 200 },
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("aimlapiWebSearch", () => {
  it("runs web/search on tools.aimlapi.com and formats results like the Exa path", async () => {
    fetchMock.mockResolvedValueOnce(
      runResponse({
        results: [
          {
            title: "React hooks",
            url: "https://react.dev/hooks",
            snippet: "Hooks let you...",
          },
          { title: "", url: "https://b.com", snippet: "" },
          { title: "no url" },
        ],
      }),
    );
    const text = await aimlapiWebSearch("aiml-test", "react hooks", 5);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://tools.aimlapi.com/v1/tools/run");
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(init.headers.Authorization).toBe("Bearer aiml-test");
    expect(JSON.parse(init.body)).toEqual({
      tool: "web/search",
      input: { query: "react hooks", max_results: 5 },
    });
    expect(text).toBe(
      "[1] React hooks\nURL: https://react.dev/hooks\nHooks let you...\n\n[2] Untitled\nURL: https://b.com\n",
    );
  });

  it("returns 'No results found' on an empty result list", async () => {
    fetchMock.mockResolvedValueOnce(runResponse({ results: [] }));
    await expect(aimlapiWebSearch("aiml-test", "q", 5)).resolves.toBe(
      "No results found",
    );
  });

  it("throws with the API error message on a non-2xx", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "Invalid API key" } }), {
        status: 401,
      }),
    );
    await expect(aimlapiWebSearch("bad", "q", 5)).rejects.toThrow(
      "AI/ML API web/search failed (401): Invalid API key",
    );
  });

  it("throws when the run itself failed", async () => {
    fetchMock.mockResolvedValueOnce(
      runResponse(null, {
        status: "failed",
        is_error: true,
        error: { message: "upstream down" },
      }),
    );
    await expect(aimlapiWebSearch("aiml-test", "q", 5)).rejects.toThrow(
      "upstream down",
    );
  });
});

describe("aimlapiGetContents", () => {
  it("runs one fetch per unique URL and truncates content", async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const { input } = JSON.parse(String(init.body));
      return runResponse({
        url: input.url,
        title: `T ${input.url}`,
        content: "abcdefgh",
      });
    });
    const text = await aimlapiGetContents(
      "aiml-test",
      ["https://a.com", "https://b.com", "https://a.com"],
      4,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe("https://tools.aimlapi.com/v1/tools/run");
      expect(JSON.parse(init.body).tool).toBe("keenable/v1-fetch");
    }
    expect(text).toBe(
      "## T https://a.com\nURL: https://a.com\n\nabcd\n\n---\n\n## T https://b.com\nURL: https://b.com\n\nabcd",
    );
  });

  it("skips unreadable pages and rethrows when every run failed", async () => {
    fetchMock
      .mockResolvedValueOnce(runResponse({ url: "https://a.com", content: "" }))
      .mockResolvedValueOnce(new Response("{}", { status: 402 }));
    await expect(
      aimlapiGetContents("aiml-test", ["https://a.com", "https://b.com"]),
    ).rejects.toThrow("(402)");

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(
      runResponse({ url: "https://a.com", content: "" }),
    );
    await expect(
      aimlapiGetContents("aiml-test", ["https://a.com"]),
    ).resolves.toBe("Could not fetch content from URLs");
  });
});
