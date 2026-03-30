#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { loadConfig } from './config.js';
import { handleSitesList, handleSitesCapabilities } from './tools/sites.js';
import { handlePagesList, handlePagesGet, handlePagesUpdate, handlePagesCreate } from './tools/pages.js';
import type { AppConfig } from './types.js';

function createServer(config: AppConfig): McpServer {
  const server = new McpServer({
    name: 'mcp-elementor',
    version: '0.1.0',
  });

  // --- Sites Tools ---

  server.tool(
    'sites_list',
    'List all configured WordPress sites with their online/offline status',
    {},
    async () => {
      try {
        const sites = await handleSitesList(config);
        return { content: [{ type: 'text', text: JSON.stringify(sites, null, 2) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: `Error: ${(error as Error).message}` }], isError: true };
      }
    }
  );

  server.tool(
    'sites_capabilities',
    'Get detailed capabilities of a WordPress site (WP version, Elementor version, available widgets, etc.)',
    {
      site: z.string().optional().describe('Site key from config. Optional if only one site configured.'),
    },
    async ({ site }) => {
      try {
        const caps = await handleSitesCapabilities(config, site ?? '');
        return { content: [{ type: 'text', text: JSON.stringify(caps, null, 2) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: `Error: ${(error as Error).message}` }], isError: true };
      }
    }
  );

  // --- Pages Tools ---

  server.tool(
    'pages_list',
    'List all pages on a WordPress site, optionally filtered by status',
    {
      site: z.string().optional().describe('Site key from config. Optional if only one site configured.'),
      status: z.enum(['publish', 'draft', 'all']).optional().describe('Filter by page status'),
    },
    async ({ site, status }) => {
      try {
        const pages = await handlePagesList(config, site ?? '', status);
        return { content: [{ type: 'text', text: JSON.stringify(pages, null, 2) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: `Error: ${(error as Error).message}` }], isError: true };
      }
    }
  );

  server.tool(
    'pages_get',
    'Get a page with its Elementor data (widget structure, styles, layout)',
    {
      site: z.string().optional().describe('Site key from config. Optional if only one site configured.'),
      page_id: z.number().describe('WordPress page ID'),
    },
    async ({ site, page_id }) => {
      try {
        const page = await handlePagesGet(config, site ?? '', page_id);
        return { content: [{ type: 'text', text: JSON.stringify(page, null, 2) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: `Error: ${(error as Error).message}` }], isError: true };
      }
    }
  );

  server.tool(
    'pages_update',
    'Update Elementor data for a page (auto-backup before write if configured)',
    {
      site: z.string().optional().describe('Site key from config. Optional if only one site configured.'),
      page_id: z.number().describe('WordPress page ID'),
      elementor_data: z.array(z.any()).describe('Elementor JSON element array'),
    },
    async ({ site, page_id, elementor_data }) => {
      try {
        const result = await handlePagesUpdate(config, site ?? '', page_id, elementor_data);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: `Error: ${(error as Error).message}` }], isError: true };
      }
    }
  );

  server.tool(
    'pages_create',
    'Create a new page, optionally with Elementor data',
    {
      site: z.string().optional().describe('Site key from config. Optional if only one site configured.'),
      title: z.string().describe('Page title'),
      elementor_data: z.array(z.any()).optional().describe('Elementor JSON element array'),
      status: z.enum(['publish', 'draft']).optional().describe('Page status (default: draft)'),
    },
    async ({ site, title, elementor_data, status }) => {
      try {
        const result = await handlePagesCreate(config, site ?? '', title, elementor_data, status);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: `Error: ${(error as Error).message}` }], isError: true };
      }
    }
  );

  return server;
}

async function main() {
  try {
    const config = loadConfig();
    const server = createServer(config);
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error('MCP Elementor server started (stdio transport)');
  } catch (error) {
    console.error('Failed to start MCP server:', (error as Error).message);
    process.exit(1);
  }
}

main();
