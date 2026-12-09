import { createHash } from 'crypto';

import { createMCPClient } from './mcp';

export async function integrationCreate(data: Record<string, string>) {
  const { api_key } = data;

  // Validate the key: connecting runs MCP initialize, listing tools is free.
  const client = await createMCPClient(api_key);
  try {
    await client.listTools();
  } finally {
    await client.close();
  }

  const keyId = createHash('sha256').update(api_key).digest('hex').slice(0, 12);

  return [
    {
      type: 'account',
      data: {
        settings: {},
        accountId: `aimlapi-${keyId}`,
        config: {
          api_key,
        },
      },
    },
  ];
}
