# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

MCP (Model Context Protocol) server for managing multiple WordPress + Elementor sites from Claude Code / Claude Desktop. Includes a translation layer that converts Google Stitch HTML output into Elementor page structures. The PRD is written in mixed Indonesian/English.

**Two components:**
1. **Node.js MCP Server** (TypeScript, stdio transport) -- local process spawned by Claude
2. **WordPress Plugin** (`mcp-bridge`, PHP) -- installed on each managed WP site, exposes REST endpoints under `/wp-json/mcp-bridge/v1/`

## Architecture

```
Claude Code / Claude Desktop
    -> spawn (stdio)
MCP Server (local Node.js process)
    -> read
config.yaml + .env
    -> HTTPS (Basic Auth)
WP Site A, B, C... (with MCP Bridge plugin)
```

Stateless design -- no database or dashboard on the MCP side; all state lives in WordPress.

## Build & Run Commands

```bash
npm install          # install dependencies
npm run build        # compile TypeScript -> dist/
npm run test         # run all tests (vitest)
npm run test:watch   # run tests in watch mode
node dist/index.js   # run the MCP server (stdio transport)
```

## Project Structure

- `src/index.ts` -- MCP server entry point, registers all 20 tools + resources + prompts
- `src/config.ts` -- loads `config.yaml` + `.env`, validates with zod
- `src/wp-client.ts` -- WP REST API client (Basic Auth, retry logic, structured logging)
- `src/types.ts` -- shared TypeScript types and zod schemas
- `src/tools/sites.ts` -- site management (list, capabilities, resolve site key, create client)
- `src/tools/pages.ts` -- page CRUD, clone, backup list/restore
- `src/tools/templates.ts` -- Elementor template CRUD and cross-site clone
- `src/tools/media.ts` -- media library operations (list, upload, delete)
- `src/tools/audit.ts` -- site health auditing (broken widgets, missing media, etc.)
- `src/tools/settings.ts` -- global Elementor settings get/update
- `src/tools/stitch.ts` -- Stitch HTML to Elementor JSON translation engine
- `wp-plugin/mcp-bridge/` -- PHP WordPress plugin with Elementor API endpoints
- `tests/` -- vitest tests mirroring src structure

## Key Tech Stack

- `@modelcontextprotocol/sdk` -- MCP SDK (McpServer, StdioServerTransport)
- `js-yaml` + `dotenv` -- config loading
- `zod` v4 -- schema validation (note: `z.record()` requires two args in v4)
- `vitest` v3 -- test runner (Node 20.11 compatible)
- PHP 7.4+ / WordPress 5.6+ / Elementor 3.x+ on the plugin side

## Configuration Pattern

- `config.yaml` -- site URLs and usernames (safe to commit)
- `.env` -- credentials using convention `SITE_{UPPERCASE_KEY}_APP_PASSWORD` (gitignored)
- Config loader merges both, validates all sites have url + username + resolved password
- HTTPS only -- reject `http://` URLs in config validation

## MCP Tools (20 total)

**Sites:** sites_list, sites_capabilities
**Pages:** pages_list, pages_get, pages_update, pages_create, pages_clone
**Backups:** backup_list, backup_restore
**Templates:** templates_list, templates_get, templates_import, templates_clone
**Media:** media_list, media_upload, media_delete
**Audit:** audit_run
**Settings:** settings_get, settings_update
**Stitch:** stitch_translate, stitch_preflight, stitch_inject

## Tool Design Conventions

- Every tool accepting a `site` parameter must validate the site exists in config
- If only 1 site in config, `site` parameter is auto-selected (optional)
- Write operations auto-backup before mutation (when `backup_before_write: true`)
- All tool handlers return JSON via `toolResponse()` helper, errors via `toolError()`
- WP client retries on 5xx/network errors with exponential backoff

## Critical Domain Knowledge

### Elementor JSON Structure

Pages store Elementor data in `_elementor_data` postmeta as a JSON array of nested elements:
- `id`: random 7-char alphanumeric (must be unique)
- `elType`: `"container"` (top-level/nested) or `"widget"` (leaf nodes only)
- `widgetType`: widget identifier (e.g., `"heading"`, `"text-editor"`, `"image"`)
- `settings`: widget-specific config; all unit values must be explicit objects like `{ "size": 20, "unit": "px" }`
- `elements`: child array (always empty for widgets)
- Top level is always `container` (Elementor 3.x+)

### Stitch Translation Fallback Chain

1. Exact match widget available -> use it
2. Close alternative available -> use it + "approximate match" warning
3. Can render as HTML widget -> wrap in html widget + "html fallback" warning
4. Skip element + "skipped" warning

### Plugin Endpoints

All under `/wp-json/mcp-bridge/v1/`. Auth via WordPress Application Passwords. Permission: `current_user_can('edit_pages')`.

Key implementation details:
- Writing Elementor data: `update_post_meta($id, '_elementor_data', wp_slash(json_encode($data)))` then set `_elementor_edit_mode` to `'builder'` and clear CSS cache
- Reading settings: get kit ID via `get_option('elementor_active_kit')`, then read `_elementor_page_settings` from kit post
- Widget registry: `\Elementor\Plugin::$instance->widgets_manager->get_widget_types()`

## WP Client Error Handling

- Network errors -> return clear message with site URL
- 401 -> "Authentication failed. Check Application Password for {site}"
- 403 -> "Permission denied. Check user role for {site}"
- 404 -> "Endpoint not found. Is MCP Bridge plugin activated on {site}?"
- 5xx -> "Server error on {site}" (retryable with backoff)
- Retries: configurable via `max_retries` in config, exponential backoff (1s, 2s, 4s...)
- Non-retryable: 401, 403, 404 errors
