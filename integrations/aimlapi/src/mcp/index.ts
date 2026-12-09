import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

/**
 * AI/ML API hosted MCP server (streamable HTTP). The URL is fixed: the user's
 * API key is only ever sent to mcp.aimlapi.com, and redirects are not followed.
 *
 * Model lookups and account checks are free. Generation, chat, embeddings and
 * tool runs are billed pay-as-you-go to the user's AI/ML API account.
 */
export const AIMLAPI_MCP_URL = 'https://mcp.aimlapi.com/mcp';
const AIMLAPI_MCP_HOST = 'mcp.aimlapi.com';

interface MCPTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, any>;
  annotations?: Record<string, any>;
}

interface MCPToolCallResult {
  content: Array<{
    type: string;
    text?: string;
    [key: string]: any;
  }>;
  isError?: boolean;
}

/** fetch for the MCP transport: https://mcp.aimlapi.com only, no redirects. */
export function aimlapiMcpFetch(input: string | URL | Request, init?: RequestInit) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.protocol !== 'https:' || url.hostname !== AIMLAPI_MCP_HOST) {
    return Promise.reject(new Error(`Refusing to send AI/ML API credentials to ${url.origin}`));
  }
  return globalThis.fetch(input, { ...init, redirect: 'error' });
}

export async function createMCPClient(apiKey: string): Promise<Client> {
  const client = new Client({
    name: 'core-aimlapi-integration',
    version: '1.0.0',
  });

  const transport = new StreamableHTTPClientTransport(new URL(AIMLAPI_MCP_URL), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    },
    fetch: aimlapiMcpFetch,
  });

  await client.connect(transport);

  return client;
}

export async function getTools(config?: Record<string, any>): Promise<MCPTool[]> {
  if (!config?.api_key) {
    return [];
  }

  let client: Client | null = null;

  try {
    client = await createMCPClient(config.api_key);
    const { tools } = await client.listTools();

    return tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: tool.annotations,
    }));
  } catch (error: any) {
    console.error('Error fetching tools from AI/ML API MCP:', error.message);
    return [];
  } finally {
    if (client) {
      await client.close();
    }
  }
}

export async function callTool(
  name: string,
  args: Record<string, any>,
  credentials: Record<string, any>,
): Promise<MCPToolCallResult> {
  let client: Client | null = null;

  try {
    client = await createMCPClient(credentials.api_key);

    const result = await client.callTool({
      name,
      arguments: args,
    });

    return {
      content: result.content as MCPToolCallResult['content'],
      isError: result.isError as boolean,
    };
  } catch (error: any) {
    const errorMessage = error.message || 'Unknown error';

    return {
      content: [{ type: 'text', text: `Error calling tool '${name}': ${errorMessage}` }],
      isError: true,
    };
  } finally {
    if (client) {
      await client.close();
    }
  }
}
