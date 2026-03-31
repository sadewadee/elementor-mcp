#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { loadConfig } from './config.js';
import { handleSitesList, handleSitesCapabilities, resolveSiteKey, createClient } from './tools/sites.js';
import {
  handlePagesList, handlePagesGet, handlePagesUpdate, handlePagesCreate,
  handlePagesClone, handleBackupList, handleBackupRestore
} from './tools/pages.js';
import { handleTemplatesList, handleTemplatesGet, handleTemplatesImport, handleTemplatesClone } from './tools/templates.js';
import { handleMediaList, handleMediaUpload, handleMediaDelete } from './tools/media.js';
import { handleAuditRun, getAvailableChecks } from './tools/audit.js';
import { handleSettingsGet, handleSettingsUpdate } from './tools/settings.js';
import { handleStitchTranslate, handleStitchPreflight, handleStitchInject, type StitchResult } from './tools/stitch.js';
import type { AppConfig } from './types.js';

function toolResponse(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

function toolError(error: unknown) {
  return { content: [{ type: 'text' as const, text: `Error: ${(error as Error).message}` }], isError: true as const };
}

function siteParam() {
  return z.string().optional().describe('Site key from config. Optional if only one site configured.');
}

function createServer(config: AppConfig): McpServer {
  const server = new McpServer({
    name: 'mcp-elementor',
    version: '0.1.0',
  });

  // ===== Sites Tools =====

  server.tool(
    'sites_list',
    'List all configured WordPress sites with their online/offline status',
    {},
    async () => {
      try { return toolResponse(await handleSitesList(config)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'sites_capabilities',
    'Get detailed capabilities of a WordPress site (WP version, Elementor version, available widgets, etc.)',
    { site: siteParam() },
    async ({ site }) => {
      try { return toolResponse(await handleSitesCapabilities(config, site ?? '')); }
      catch (e) { return toolError(e); }
    }
  );

  // ===== Pages Tools =====

  server.tool(
    'pages_list',
    'List all pages on a WordPress site, optionally filtered by status',
    {
      site: siteParam(),
      status: z.enum(['publish', 'draft', 'all']).optional().describe('Filter by page status'),
    },
    async ({ site, status }) => {
      try { return toolResponse(await handlePagesList(config, site ?? '', status)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'pages_get',
    'Get a page with its Elementor data (widget structure, styles, layout)',
    { site: siteParam(), page_id: z.number().describe('WordPress page ID') },
    async ({ site, page_id }) => {
      try { return toolResponse(await handlePagesGet(config, site ?? '', page_id)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'pages_update',
    'Update Elementor data for a page (auto-backup before write if configured)',
    {
      site: siteParam(),
      page_id: z.number().describe('WordPress page ID'),
      elementor_data: z.array(z.any()).describe('Elementor JSON element array'),
    },
    async ({ site, page_id, elementor_data }) => {
      try { return toolResponse(await handlePagesUpdate(config, site ?? '', page_id, elementor_data)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'pages_create',
    'Create a new page, optionally with Elementor data',
    {
      site: siteParam(),
      title: z.string().describe('Page title'),
      elementor_data: z.array(z.any()).optional().describe('Elementor JSON element array'),
      status: z.enum(['publish', 'draft']).optional().describe('Page status (default: draft)'),
    },
    async ({ site, title, elementor_data, status }) => {
      try { return toolResponse(await handlePagesCreate(config, site ?? '', title, elementor_data, status)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'pages_clone',
    'Clone a page from one site to another, including Elementor data',
    {
      source_site: z.string().describe('Source site key'),
      source_page_id: z.number().describe('Source page ID'),
      target_site: z.string().describe('Target site key'),
      new_title: z.string().optional().describe('Title for cloned page'),
    },
    async ({ source_site, source_page_id, target_site, new_title }) => {
      try { return toolResponse(await handlePagesClone(config, source_site, source_page_id, target_site, new_title)); }
      catch (e) { return toolError(e); }
    }
  );

  // ===== Backup Tools =====

  server.tool(
    'backup_list',
    'List available backups for a page',
    { site: siteParam(), page_id: z.number().describe('WordPress page ID') },
    async ({ site, page_id }) => {
      try { return toolResponse(await handleBackupList(config, site ?? '', page_id)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'backup_restore',
    'Restore a page from a previous backup',
    { site: siteParam(), backup_id: z.string().describe('Backup ID to restore') },
    async ({ site, backup_id }) => {
      try { return toolResponse(await handleBackupRestore(config, site ?? '', backup_id)); }
      catch (e) { return toolError(e); }
    }
  );

  // ===== Templates Tools =====

  server.tool(
    'templates_list',
    'List Elementor templates on a site',
    {
      site: siteParam(),
      type: z.enum(['page', 'section', 'popup', 'header', 'footer', 'all']).optional().describe('Filter by template type'),
    },
    async ({ site, type }) => {
      try { return toolResponse(await handleTemplatesList(config, site ?? '', type)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'templates_get',
    'Get a template with its Elementor data',
    { site: siteParam(), template_id: z.number().describe('Template ID') },
    async ({ site, template_id }) => {
      try { return toolResponse(await handleTemplatesGet(config, site ?? '', template_id)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'templates_import',
    'Import an Elementor template to a site',
    {
      site: siteParam(),
      title: z.string().describe('Template title'),
      template_json: z.array(z.any()).describe('Elementor JSON template data'),
      type: z.enum(['page', 'section', 'popup', 'header', 'footer']).optional().describe('Template type (default: page)'),
    },
    async ({ site, title, template_json, type }) => {
      try { return toolResponse(await handleTemplatesImport(config, site ?? '', template_json, title, type)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'templates_clone',
    'Clone a template from one site to another',
    {
      source_site: z.string().describe('Source site key'),
      template_id: z.number().describe('Source template ID'),
      target_site: z.string().describe('Target site key'),
      new_title: z.string().optional().describe('Title for cloned template'),
    },
    async ({ source_site, template_id, target_site, new_title }) => {
      try { return toolResponse(await handleTemplatesClone(config, source_site, template_id, target_site, new_title)); }
      catch (e) { return toolError(e); }
    }
  );

  // ===== Media Tools =====

  server.tool(
    'media_list',
    'List media items in the WordPress media library',
    {
      site: siteParam(),
      search: z.string().optional().describe('Search term'),
      mime_type: z.string().optional().describe('Filter by MIME type (e.g., image/jpeg)'),
      per_page: z.number().optional().describe('Results per page (default: 50)'),
    },
    async ({ site, search, mime_type, per_page }) => {
      try { return toolResponse(await handleMediaList(config, site ?? '', search, mime_type, per_page)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'media_upload',
    'Upload a file to the WordPress media library',
    {
      site: siteParam(),
      file_path: z.string().describe('Local file path to upload'),
      title: z.string().optional().describe('Media title'),
      alt_text: z.string().optional().describe('Alt text for images'),
    },
    async ({ site, file_path, title, alt_text }) => {
      try { return toolResponse(await handleMediaUpload(config, site ?? '', file_path, title, alt_text)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'media_delete',
    'Delete a media item from the WordPress media library',
    {
      site: siteParam(),
      media_id: z.number().describe('Media ID to delete'),
      force: z.boolean().optional().describe('Force permanent deletion (default: false)'),
    },
    async ({ site, media_id, force }) => {
      try { return toolResponse(await handleMediaDelete(config, site ?? '', media_id, force)); }
      catch (e) { return toolError(e); }
    }
  );

  // ===== Audit Tools =====

  server.tool(
    'audit_run',
    `Run site audit checks. Available: ${getAvailableChecks().join(', ')}`,
    {
      site: siteParam(),
      checks: z.array(z.string()).optional().describe('Specific checks to run (default: all)'),
    },
    async ({ site, checks }) => {
      try { return toolResponse(await handleAuditRun(config, site ?? '', checks)); }
      catch (e) { return toolError(e); }
    }
  );

  // ===== Settings Tools =====

  server.tool(
    'settings_get',
    'Get global Elementor settings (colors, fonts, theme settings)',
    { site: siteParam() },
    async ({ site }) => {
      try { return toolResponse(await handleSettingsGet(config, site ?? '')); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'settings_update',
    'Update global Elementor settings (auto-backup before write)',
    {
      site: siteParam(),
      settings: z.record(z.string(), z.any()).describe('Settings object to update'),
    },
    async ({ site, settings }) => {
      try { return toolResponse(await handleSettingsUpdate(config, site ?? '', settings)); }
      catch (e) { return toolError(e); }
    }
  );

  // ===== Stitch Translation Tools =====

  server.tool(
    'stitch_translate',
    'Translate HTML (from Google Stitch or similar) into Elementor JSON structure',
    {
      site: siteParam(),
      html: z.string().describe('HTML string to translate'),
      css: z.string().optional().describe('CSS string to apply during translation'),
    },
    async ({ site, html, css }) => {
      try { return toolResponse(await handleStitchTranslate(config, site ?? '', html, css)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'stitch_preflight',
    'Dry-run translation check: shows compatibility report without converting',
    {
      site: siteParam(),
      html: z.string().describe('HTML string to check'),
    },
    async ({ site, html }) => {
      try { return toolResponse(await handleStitchPreflight(config, site ?? '', html)); }
      catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'stitch_inject',
    'Create a new page with translated Elementor data',
    {
      site: siteParam(),
      elementor_data: z.array(z.any()).describe('Elementor JSON element array'),
      title: z.string().describe('Page title'),
      status: z.enum(['publish', 'draft']).optional().describe('Page status (default: draft)'),
    },
    async ({ site, elementor_data, title, status }) => {
      try { return toolResponse(await handleStitchInject(config, site ?? '', elementor_data, title, status)); }
      catch (e) { return toolError(e); }
    }
  );

  // ===== Debug & Introspection Tools =====

  server.tool(
    'elementor_inspect',
    'Inspect a page\'s Elementor structure with annotated debug info (element hierarchy, widget types, settings summary)',
    { site: siteParam(), page_id: z.number().describe('WordPress page ID to inspect') },
    async ({ site, page_id }) => {
      try {
        const siteKey = resolveSiteKey(config, site ?? '');
        const client = createClient(config, siteKey);
        const debug = await client.get(`/wp-json/mcp-bridge/v1/elementor/page/${page_id}/debug`);
        return toolResponse(debug);
      } catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'widget_schemas',
    'Get Elementor widget schemas \u2014 what settings each widget accepts. Pass widget name for detailed schema, omit for summary of all widgets.',
    {
      site: siteParam(),
      widget: z.string().optional().describe('Specific widget type name (e.g. "heading", "image"). Omit for all widgets summary.'),
    },
    async ({ site, widget }) => {
      try {
        const siteKey = resolveSiteKey(config, site ?? '');
        const client = createClient(config, siteKey);
        const params: Record<string, unknown> = {};
        if (widget) params.widget = widget;
        const schemas = await client.get('/wp-json/mcp-bridge/v1/widget-schemas', params);
        return toolResponse(schemas);
      } catch (e) { return toolError(e); }
    }
  );

  server.tool(
    'stitch_debug',
    'Translate HTML to Elementor with full debug trace \u2014 shows exactly how each HTML element was translated, what CSS was applied, and what decisions were made',
    {
      site: siteParam(),
      html: z.string().describe('HTML string to translate'),
      css: z.string().optional().describe('CSS string to apply during translation'),
    },
    async ({ site, html, css }) => {
      try {
        const result = await handleStitchTranslate(config, site ?? '', html, css);
        // Return both the result and the trace from the report
        return toolResponse({
          elementor_data: result.elementor_data,
          report: result.report,
          element_count: result.elementor_data.length,
          debug_summary: {
            total: result.report.total_elements,
            exact_match: result.report.compatible,
            approximate: result.report.approximate,
            html_fallback: result.report.fallback_html,
            skipped: result.report.skipped,
            pro_required: result.report.pro_required,
            trace: (result.report as any).trace ?? [],
          },
        });
      } catch (e) { return toolError(e); }
    }
  );

  // ===== MCP Resources =====

  server.resource(
    'widget-map',
    'widget-map://reference',
    async () => ({
      contents: [{
        uri: 'widget-map://reference',
        mimeType: 'text/plain',
        text: `HTML Element → Elementor Widget Mapping Reference

h1-h6 → heading (level from tag)
p → text-editor (wrap in <p> for TinyMCE)
img → image (upload to media library first)
a (standalone) → button (if styled as button)
a (inline) → text-editor (keep as inline link)
ul, ol → icon-list (or text-editor with list markup)
button → button (extract text, link)
form → form (Pro/ProElements required)
input → form field (type mapping)
video → video (extract src)
iframe → html (pass through)
nav → nav-menu (Pro, or html fallback)
table → html (no native widget)
svg, canvas → html (pass through as raw)
div (container) → container (map flex/grid layout)
section → container (top-level section)`,
      }],
    })
  );

  // ===== MCP Prompts =====

  server.prompt(
    'audit-site',
    { site: z.string().describe('Site key to audit') },
    ({ site }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Run a full audit on ${site}: check broken widgets, missing media, unused media, widget inventory, and custom CSS report. Summarize findings and recommend actions.`,
        },
      }],
    })
  );

  server.prompt(
    'clone-page',
    {
      source_site: z.string().describe('Source site key'),
      source_page: z.string().describe('Source page ID'),
      target_site: z.string().describe('Target site key'),
    },
    ({ source_site, source_page, target_site }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Clone page ${source_page} from ${source_site} to ${target_site}. Handle media transfer. Report any compatibility issues.`,
        },
      }],
    })
  );

  server.prompt(
    'stitch-to-elementor',
    {
      site: z.string().describe('Target site key'),
      html: z.string().describe('HTML to translate'),
    },
    ({ site, html }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Translate this Stitch HTML output to Elementor for ${site}. Run preflight first, show compatibility report, then proceed with translation if acceptable.\n\nHTML:\n${html}`,
        },
      }],
    })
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
