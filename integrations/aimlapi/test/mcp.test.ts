import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

import { AIMLAPI_MCP_URL, aimlapiMcpFetch, getTools } from '../src/mcp';
import { IntegrationEventType } from '@redplanethq/sdk';

import { run } from '../src/index';

const realFetch = globalThis.fetch;
let calls: Array<{ url: string; init?: RequestInit }> = [];

function jsonRpc(id: unknown, result: unknown) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Minimal streamable-HTTP MCP server: initialize, initialized, tools/list.
function fakeMcpServer(input: string | URL | Request, init?: RequestInit) {
  calls.push({ url: String(input instanceof Request ? input.url : input), init });
  if (init?.method !== 'POST') return Promise.resolve(new Response(null, { status: 405 }));
  const msg = JSON.parse(String(init.body));
  if (msg.method === 'initialize') {
    return Promise.resolve(
      jsonRpc(msg.id, {
        protocolVersion: msg.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'fake', version: '0' },
      }),
    );
  }
  if (msg.method === 'tools/list') {
    return Promise.resolve(
      jsonRpc(msg.id, { tools: [{ name: 'models_search', inputSchema: { type: 'object' } }] }),
    );
  }
  return Promise.resolve(new Response(null, { status: 202 }));
}

beforeEach(() => {
  calls = [];
  globalThis.fetch = mock(fakeMcpServer) as any;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('AI/ML API MCP', () => {
  it('lists tools from https://mcp.aimlapi.com/mcp with the key as Bearer, no redirects', async () => {
    const tools = await getTools({ api_key: 'aiml-test' });
    expect(tools.map((t) => t.name)).toEqual(['models_search']);
    expect(calls.length).toBeGreaterThan(0);
    for (const { url, init } of calls) {
      expect(url).toBe(AIMLAPI_MCP_URL);
      expect(init?.redirect).toBe('error');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer aiml-test');
    }
  });

  it('returns no tools and makes no request without a key', async () => {
    expect(await getTools({})).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  for (const url of [
    'https://evil.example/mcp',
    'https://mcp.aimlapi.com.evil.example/mcp',
    'https://api.aimlapi.com/mcp',
    'http://mcp.aimlapi.com/mcp',
  ]) {
    it(`refuses to send credentials to ${url}`, async () => {
      await expect(
        aimlapiMcpFetch(url, { headers: { Authorization: 'Bearer aiml-test' } }),
      ).rejects.toThrow('Refusing to send AI/ML API credentials');
      expect(calls).toHaveLength(0);
    });
  }

  it('SETUP validates the key over MCP and stores it as config.api_key', async () => {
    const accounts: any = await run({
      event: IntegrationEventType.SETUP,
      eventBody: { api_key: 'aiml-test' },
    } as any);
    expect(accounts[0].data.config).toEqual({ api_key: 'aiml-test' });
    expect(accounts[0].data.accountId).toMatch(/^aimlapi-[0-9a-f]{12}$/);
    expect(accounts[0].data.accountId).not.toContain('aiml-test');
  });
});
