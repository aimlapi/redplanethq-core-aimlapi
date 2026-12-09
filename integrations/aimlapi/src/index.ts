import {
  IntegrationCLI,
  IntegrationEventPayload,
  IntegrationEventType,
  Spec,
} from '@redplanethq/sdk';

import { integrationCreate } from './account-create';
import { callTool, getTools } from './mcp';
import { fileURLToPath } from 'url';

export async function run(eventPayload: IntegrationEventPayload) {
  switch (eventPayload.event) {
    case IntegrationEventType.SETUP:
      return await integrationCreate(eventPayload.eventBody);

    case IntegrationEventType.GET_TOOLS: {
      try {
        const config = eventPayload.config as Record<string, any>;
        const tools = await getTools(config);
        return tools;
      } catch (e: any) {
        return { message: `Error ${e.message}` };
      }
    }

    case IntegrationEventType.CALL_TOOL: {
      const integrationDefinition = eventPayload.integrationDefinition;

      if (!integrationDefinition) {
        return null;
      }

      const config = eventPayload.config as any;
      const { name, arguments: args } = eventPayload.eventBody;

      const result = await callTool(name, args, config);
      return result;
    }

    default:
      return { message: `The event payload type is ${eventPayload.event}` };
  }
}

class AimlapiCLI extends IntegrationCLI {
  constructor() {
    super('aimlapi', '1.0.0');
  }

  protected async handleEvent(eventPayload: IntegrationEventPayload): Promise<any> {
    return await run(eventPayload);
  }

  protected async getSpec(): Promise<Spec> {
    return {
      name: 'AI/ML API',
      key: 'aimlapi',
      description:
        'Connect the AI/ML API hosted MCP server: web search, crawling, document parsing, social and SEO data, plus chat, image, video and speech models. Model lookups and account checks are free; generation, chat, embeddings and tool runs are billed to your AI/ML API account.',
      icon: 'aimlapi',
      auth: {
        api_key: {
          fields: [
            {
              name: 'api_key',
              label: 'API Key',
              placeholder: '...',
              description: 'Create an API key at https://aimlapi.com/app/keys.',
            },
          ],
        },
      },
    };
  }
}

function main() {
  const aimlapiCLI = new AimlapiCLI();
  aimlapiCLI.parse();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
