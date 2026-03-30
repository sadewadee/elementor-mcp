# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

MCP (Model Context Protocol) server for managing multiple WordPress + Elementor sites from Claude Code / Claude Desktop. Includes a translation layer that converts Google Stitch HTML output into Elementor page structures. The PRD is written in mixed Indonesian/English.

**Two components:**
1. **Node.js MCP Server** (TypeScript, stdio transport) — local process spawned by Claude
2. **WordPress Plugin** (`mcp-bridge`, PHP) — installed on each managed WP site, exposes REST endpoints under `/wp-json/mcp-bridge/v1/`

## Architecture

```
Claude Code / Claude Desktop
    ↓ spawn (stdio)
MCP Server (local Node.js process)
    ↓ read
config.yaml + .env
    ↓ HTTPS (Basic Auth)
WP Site A, B, C... (with MCP Bridge plugin)
```

Stateless design — no database or dashboard on the MCP side; all state lives in WordPress.

## Build & Run Commands

```bash
npm install          # install dependencies
npm run build        # compile TypeScript → dist/
node dist/index.js   # run the MCP server (stdio transport)
```

## Project Structure

- `src/index.ts` — MCP server entry point, registers all tools
- `src/config.ts` — loads `config.yaml` + `.env`, validates with zod
- `src/wp-client.ts` — WP REST API client (Basic Auth, generic CRUD methods)
- `src/tools/` — one file per tool module (sites, pages, templates, media, audit, settings, stitch)
- `wp-plugin/mcp-bridge/` — PHP WordPress plugin with Elementor API endpoints

## Key Tech Stack

- `@modelcontextprotocol/sdk` — MCP SDK
- `js-yaml` + `dotenv` — config loading
- `zod` — schema validation
- PHP 7.4+ / WordPress 5.6+ / Elementor 3.x+ on the plugin side

## Configuration Pattern

- `config.yaml` — site URLs and usernames (safe to commit)
- `.env` — credentials using convention `SITE_{UPPERCASE_KEY}_APP_PASSWORD` (gitignored)
- Config loader merges both, validates all sites have url + username + resolved password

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

1. Exact match widget available → use it
2. Close alternative available → use it + "approximate match" warning
3. Can render as HTML widget → wrap in html widget + "html fallback" warning
4. Skip element + "skipped" warning

### Plugin Endpoints

All under `/wp-json/mcp-bridge/v1/`. Auth via WordPress Application Passwords. Permission: `current_user_can('edit_pages')`.

Key implementation details:
- Writing Elementor data: `update_post_meta($id, '_elementor_data', wp_slash(json_encode($data)))` then set `_elementor_edit_mode` to `'builder'` and clear CSS cache
- Reading settings: get kit ID via `get_option('elementor_active_kit')`, then read `_elementor_page_settings` from kit post
- Widget registry: `\Elementor\Plugin::$instance->widgets_manager->get_widget_types()`

## Development Phases

The PRD defines a 5-phase roadmap. Phase 1 (MVP): config loader, WP client, basic page CRUD tools. See `MCP-ELEMENTOR-PRD.md` for full details.

## Tool Design Conventions

- Every tool accepting a `site` parameter must validate the site exists in config
- If only 1 site in config, `site` parameter is auto-selected (optional)
- Write operations auto-backup before mutation (when `backup_before_write: true`)
- HTTPS only — reject `http://` URLs in config validation
