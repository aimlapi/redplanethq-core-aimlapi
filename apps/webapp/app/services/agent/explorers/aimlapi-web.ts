/**
 * AI/ML API Toolbox backend for the Web Explorer, used only when neither
 * EXA_API_KEY nor KEENABLE_API_KEY is set and AIMLAPI_API_KEY is. Plain fetch
 * to tools.aimlapi.com (POST /v1/tools/run), no SDK. The output strings match
 * the Exa path so the explorer prompt doesn't change.
 *
 * Runs are billed per call to the AI/ML API account.
 */
import { AIMLAPI_TOOLS_BASE_URL, aimlapiFetch } from "~/lib/aimlapi.server";

const SEARCH_TOOL = "web/search";
const FETCH_TOOL = "keenable/v1-fetch";

type AimlapiSearchHit = {
  title?: string;
  url?: string;
  snippet?: string;
};

type AimlapiFetchPage = {
  url?: string;
  title?: string;
  content?: string;
};

async function runAimlapiTool(
  apiKey: string,
  tool: string,
  input: Record<string, unknown>,
): Promise<any> {
  const response = await aimlapiFetch(`${AIMLAPI_TOOLS_BASE_URL}/tools/run`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ tool, input }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      data?.error?.message || data?.message || `HTTP ${response.status}`;
    throw new Error(
      `AI/ML API ${tool} failed (${response.status}): ${message}`,
    );
  }
  if (!data || data.is_error || data.status !== "completed") {
    const message = data?.error?.message || data?.status || "no output";
    throw new Error(`AI/ML API ${tool} failed: ${message}`);
  }
  return data.output;
}

export async function aimlapiWebSearch(
  apiKey: string,
  query: string,
  numResults: number,
): Promise<string> {
  const output = await runAimlapiTool(apiKey, SEARCH_TOOL, {
    query,
    max_results: numResults,
  });
  const hits: AimlapiSearchHit[] = Array.isArray(output?.results)
    ? output.results.filter((r: AimlapiSearchHit) => r && r.url)
    : [];
  if (hits.length === 0) {
    return "No results found";
  }
  return hits
    .map(
      (r, i) => `[${i + 1}] ${r.title || "Untitled"}
URL: ${r.url}
${(r.snippet || "").substring(0, 500)}`,
    )
    .join("\n\n");
}

export async function aimlapiGetContents(
  apiKey: string,
  urls: string[],
  maxCharacters = 3000,
): Promise<string> {
  // One run per URL. A page that can't be read is skipped; if every run
  // failed, surface the first error (bad key, no credits) to the tool handler.
  const settled = await Promise.allSettled(
    [...new Set(urls)].map((url) =>
      runAimlapiTool(apiKey, FETCH_TOOL, { url, max_chars: maxCharacters }),
    ),
  );
  const readable = settled
    .filter((s) => s.status === "fulfilled")
    .map((s) => (s as PromiseFulfilledResult<AimlapiFetchPage>).value)
    .filter((p) => p && p.content);
  if (readable.length === 0) {
    const failed = settled.find((s) => s.status === "rejected");
    if (failed) throw (failed as PromiseRejectedResult).reason;
    return "Could not fetch content from URLs";
  }
  return readable
    .map(
      (p) => `## ${p.title || "Untitled"}
URL: ${p.url}

${(p.content || "").substring(0, maxCharacters) || "No content available"}`,
    )
    .join("\n\n---\n\n");
}
