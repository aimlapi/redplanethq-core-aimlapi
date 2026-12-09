/**
 * AI/ML API (https://aimlapi.com) — OpenAI-compatible model gateway and
 * Toolbox. Model IDs use the `aimlapi/<model>` prefix, e.g.
 * `aimlapi/openai/gpt-5.2-2025-12-11`; everything after the first "/" is sent
 * as-is to the chat/completions endpoint.
 *
 * The base URLs are fixed on purpose: AIMLAPI_API_KEY is only ever sent to
 * api.aimlapi.com / tools.aimlapi.com. Redirects are not followed, so the key
 * can't be forwarded to another host.
 */
import { createOpenAI } from "@ai-sdk/openai";

export const AIMLAPI_BASE_URL = "https://api.aimlapi.com/v1";
export const AIMLAPI_TOOLS_BASE_URL = "https://tools.aimlapi.com/v1";

const AIMLAPI_HOSTS = new Set(["api.aimlapi.com", "tools.aimlapi.com"]);

function requestUrl(input: RequestInfo | URL): URL {
  if (input instanceof URL) return input;
  if (typeof input === "string") return new URL(input);
  return new URL(input.url);
}

/**
 * fetch wrapper for every request that carries an AI/ML API key: https only,
 * exact AI/ML API hosts only, no redirects.
 */
export function aimlapiFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url = requestUrl(input);
  if (url.protocol !== "https:" || !AIMLAPI_HOSTS.has(url.hostname)) {
    return Promise.reject(
      new Error(`Refusing to send AI/ML API credentials to ${url.origin}`),
    );
  }
  return globalThis.fetch(input, { ...init, redirect: "error" });
}

/** Chat model on AI/ML API's OpenAI-compatible chat/completions endpoint. */
export function createAimlapiChatModel(modelId: string, apiKey: string) {
  const client = createOpenAI({
    name: "aimlapi",
    baseURL: AIMLAPI_BASE_URL,
    apiKey,
    fetch: aimlapiFetch as typeof fetch,
  });
  return client.chat(modelId);
}
