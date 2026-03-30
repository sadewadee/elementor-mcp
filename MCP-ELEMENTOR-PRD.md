# MCP Elementor — Project Documentation

## Overview

MCP server untuk manage multiple WordPress + Elementor sites dari Claude Code / Claude Desktop. Termasuk translation layer dari Google Stitch output ke Elementor page structure.

Arsitektur: stateless MCP server (local process) yang communicate ke WordPress sites via REST API. Nggak ada database, nggak ada dashboard, nggak ada hub server.

```
Claude Code / Claude Desktop
    ↓ spawn (stdio)
MCP Server (local Node.js process)
    ↓ read
config.yaml + .env
    ↓ HTTPS (Basic Auth)
WP Site A, B, C... (with MCP Bridge plugin)
```

---

## 1. Project Structure

```
mcp-elementor/
├── config.yaml              # site registry, non-sensitive settings
├── .env                     # credentials (gitignored)
├── .gitignore
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts             # entry point, MCP server init
│   ├── config.ts            # load config.yaml + .env, merge & validate
│   ├── wp-client.ts         # WP REST API client (Basic Auth)
│   └── tools/
│       ├── sites.ts         # site management tools (list, ping, capabilities)
│       ├── pages.ts         # page CRUD + Elementor data
│       ├── templates.ts     # Elementor template operations
│       ├── media.ts         # media library operations
│       ├── audit.ts         # site health, broken widgets, schema check
│       ├── settings.ts      # global colors, fonts, theme settings
│       └── stitch.ts        # Stitch HTML → Elementor JSON translation
└── wp-plugin/
    └── mcp-bridge/
        ├── mcp-bridge.php           # main plugin file
        ├── includes/
        │   ├── class-elementor-api.php   # Elementor data access
        │   ├── class-capabilities.php    # site capability scanner
        │   └── class-backup.php         # snapshot before writes
        └── readme.txt
```

---

## 2. Configuration

### config.yaml

```yaml
sites:
  finlease:
    url: https://finlease.com.au
    username: mcp-agent

  rejuvaus:
    url: https://au.rejuvaus.com
    username: mcp-agent

settings:
  timeout: 30000           # ms
  max_retries: 3
  backup_before_write: true
```

### .env

```bash
SITE_FINLEASE_APP_PASSWORD=xxxx xxxx xxxx xxxx
SITE_REJUVAUS_APP_PASSWORD=xxxx xxxx xxxx xxxx
```

Convention: `SITE_{UPPERCASE_KEY}_APP_PASSWORD` maps to site key di config.yaml.

### Config loader (src/config.ts)

- Read `config.yaml` with `js-yaml`
- Read `.env` with `dotenv`
- Merge: for each site in yaml, lookup matching env var
- Validate with `zod`: semua site harus punya url, username, dan resolved password
- Export typed config object

---

## 3. MCP Server (src/index.ts)

### Transport

Stdio (default for Claude Code). Nanti bisa extend ke SSE untuk remote access (Claude.ai).

### Tech Stack

- `@modelcontextprotocol/sdk` — MCP SDK
- `js-yaml` — config parser
- `dotenv` — env loader
- `zod` — validation

### Server Registration

Register semua tools dari `src/tools/`. Each tool file exports tool definitions.

---

## 4. WordPress Client (src/wp-client.ts)

Reusable HTTP client untuk communicate ke WP REST API.

### Authentication

WordPress Application Password via Basic Auth header:

```
Authorization: Basic base64(username:app_password)
```

### Interface

```typescript
class WPClient {
  constructor(siteConfig: { url: string; username: string; appPassword: string })

  // Generic REST methods
  get<T>(endpoint: string, params?: Record<string, any>): Promise<T>
  post<T>(endpoint: string, body: any): Promise<T>
  put<T>(endpoint: string, body: any): Promise<T>
  delete<T>(endpoint: string): Promise<T>

  // Convenience
  ping(): Promise<boolean>  // GET /wp-json/ — check site reachable
}
```

### Error Handling

- Network errors → return clear message with site URL
- 401 → "Authentication failed. Check Application Password for {site}"
- 403 → "Permission denied. Check user role for {site}"
- 404 → "Endpoint not found. Is MCP Bridge plugin activated on {site}?"
- 5xx → "Server error on {site}"

---

## 5. MCP Tools

Every tool yang accept `site` parameter harus validate site exists di config. Kalo cuma 1 site di config, `site` parameter optional (auto-select).

### 5.1 sites tools (src/tools/sites.ts)

**sites_list**
- Params: none
- Action: return semua sites dari config dengan status (pake ping)
- Response: `[{ key, url, status: "online"|"offline" }]`

**sites_capabilities**
- Params: `{ site: string }`
- Action: GET `/wp-json/mcp-bridge/v1/capabilities`
- Response: WP version, PHP version, Elementor version, Pro variant (pro/pro-elements/free), active plugins, available widgets, theme info

### 5.2 pages tools (src/tools/pages.ts)

**pages_list**
- Params: `{ site: string, status?: "publish"|"draft"|"all" }`
- Action: GET `/wp-json/wp/v2/pages` + filter by Elementor-built pages
- Response: `[{ id, title, slug, status, modified, elementor: true|false }]`

**pages_get**
- Params: `{ site: string, page_id: number }`
- Action: GET `/wp-json/wp/v2/pages/{id}` + GET `/wp-json/mcp-bridge/v1/elementor/page/{id}`
- Response: page meta + Elementor JSON structure (widgets, sections, styles)

**pages_update**
- Params: `{ site: string, page_id: number, elementor_data: object }`
- Action: auto-backup dulu (kalo setting enabled), lalu POST `/wp-json/mcp-bridge/v1/elementor/page/{id}`
- Response: `{ success, backup_id }`

**pages_create**
- Params: `{ site: string, title: string, elementor_data?: object, status?: string }`
- Action: POST `/wp-json/wp/v2/pages` + inject Elementor data via bridge
- Response: `{ page_id, url }`

**pages_clone**
- Params: `{ source_site: string, source_page_id: number, target_site: string, new_title?: string }`
- Action: GET page + Elementor data dari source, upload media assets ke target, POST ke target
- Response: `{ new_page_id, url, media_transferred: number }`

### 5.3 templates tools (src/tools/templates.ts)

**templates_list**
- Params: `{ site: string, type?: "page"|"section"|"popup"|"header"|"footer"|"all" }`
- Action: GET `/wp-json/mcp-bridge/v1/elementor/templates`
- Response: `[{ id, title, type, modified }]`

**templates_get**
- Params: `{ site: string, template_id: number }`
- Response: template meta + Elementor JSON

**templates_import**
- Params: `{ site: string, template_json: object, title: string }`
- Action: POST template ke site
- Response: `{ template_id }`

**templates_clone**
- Params: `{ source_site, template_id, target_site, new_title? }`
- Same cross-site logic as pages_clone

### 5.4 media tools (src/tools/media.ts)

**media_list**
- Params: `{ site: string, search?: string, mime_type?: string, per_page?: number }`
- Action: GET `/wp-json/wp/v2/media`
- Response: `[{ id, title, url, mime_type, filesize }]`

**media_upload**
- Params: `{ site: string, file_path: string, title?: string, alt_text?: string }`
- Action: POST `/wp-json/wp/v2/media` with file data
- Response: `{ id, url }`

**media_delete**
- Params: `{ site: string, media_id: number, force?: boolean }`
- Action: DELETE `/wp-json/wp/v2/media/{id}`

### 5.5 audit tools (src/tools/audit.ts)

**audit_run**
- Params: `{ site: string, checks?: string[] }`
- Action: GET `/wp-json/mcp-bridge/v1/audit`
- Available checks: `broken_widgets`, `missing_media`, `unused_media`, `schema_markup`, `widget_inventory`, `custom_css_report`, `global_colors_usage`
- Response: audit report object

### 5.6 settings tools (src/tools/settings.ts)

**settings_get**
- Params: `{ site: string }`
- Action: GET `/wp-json/mcp-bridge/v1/elementor/settings`
- Response: global colors, fonts, theme settings, container defaults

**settings_update**
- Params: `{ site: string, settings: object }`
- Action: POST with auto-backup

### 5.7 stitch tools (src/tools/stitch.ts)

**stitch_translate**
- Params: `{ site: string, html: string, css?: string }`
- Action:
  1. Parse HTML structure (DOM tree)
  2. GET site capabilities (available widgets)
  3. Map HTML elements → Elementor widgets (see Translation Mapping below)
  4. Apply CSS → Elementor style controls
  5. Return translated Elementor JSON + compatibility report
- Response: `{ elementor_data, report: { compatible, approximate, fallback_html, skipped, warnings[] } }`

**stitch_preflight**
- Params: `{ site: string, html: string }`
- Action: dry-run translation, return only the compatibility report without actual conversion
- Response: compatibility report only

**stitch_inject**
- Params: `{ site: string, elementor_data: object, title: string, status?: string }`
- Action: create page with translated Elementor data
- Response: `{ page_id, url }`

---

## 6. Stitch → Elementor Translation Engine

### HTML → Elementor Widget Mapping

```
HTML Element          → Elementor Widget         → Notes
─────────────────────────────────────────────────────────────
<h1>-<h6>            → heading                   → level from tag
<p>                   → text-editor               → wrap in <p> for TinyMCE
<img>                 → image                     → upload to media library first
<a> (standalone)      → button                    → if styled as button
<a> (inline)          → text-editor               → keep as inline link
<ul>, <ol>            → icon-list                 → or text-editor with list markup
<button>              → button                    → extract text, link
<form>                → form (Pro/ProElements)    → map inputs to form fields
<input>               → form field                → type mapping
<video>               → video                     → extract src
<iframe>              → html                      → pass through
<nav>                 → nav-menu (Pro)            → or html fallback
<table>               → html                      → tables nggak ada native widget
<svg>, <canvas>       → html                      → pass through as raw
<div> (container)     → container                 → map flex/grid layout
<section>             → container                 → top-level section
```

### CSS → Elementor Style Mapping

```
CSS Property          → Elementor Control         → Location
─────────────────────────────────────────────────────────────
margin                → margin                    → Advanced tab
padding               → padding                   → Advanced tab
background-color      → background_color          → Style tab
color                 → color / title_color        → Style tab
font-size             → typography → size          → Style tab
font-family           → typography → family        → Style tab
font-weight           → typography → weight        → Style tab
line-height           → typography → line_height   → Style tab
text-align            → align                     → Content/Style tab
border                → border_type + border_width → Advanced tab
border-radius         → border_radius             → Advanced tab
box-shadow            → box_shadow                → Advanced tab
width                 → _element_width / width     → Layout
max-width             → max_width                 → Layout
display: flex         → container flex settings   → Layout
flex-direction        → flex_direction             → Layout
justify-content       → flex_justify_content       → Layout
align-items           → flex_align_items           → Layout
gap                   → flex_gap                   → Layout
display: grid         → container + manual columns → Layout (approximate)
opacity               → _opacity                   → Advanced tab
position              → _position                  → Advanced tab (Pro)
z-index               → _z_index                   → Advanced tab
```

### Elementor JSON Structure Reference

Setiap Elementor page disimpen sebagai array of elements di postmeta `_elementor_data`:

```json
[
  {
    "id": "random7char",
    "elType": "container",
    "isInner": false,
    "settings": {
      "content_width": "full",
      "flex_direction": "column",
      "padding": { "top": "40", "right": "20", "bottom": "40", "left": "20", "unit": "px" }
    },
    "elements": [
      {
        "id": "random7char",
        "elType": "widget",
        "widgetType": "heading",
        "settings": {
          "title": "Hello World",
          "header_size": "h1",
          "title_color": "#333333",
          "typography_font_size": { "size": 32, "unit": "px" }
        },
        "elements": []
      },
      {
        "id": "random7char",
        "elType": "widget",
        "widgetType": "text-editor",
        "settings": {
          "editor": "<p>Body text goes here</p>"
        },
        "elements": []
      },
      {
        "id": "random7char",
        "elType": "widget",
        "widgetType": "image",
        "settings": {
          "image": { "id": 123, "url": "https://site.com/wp-content/uploads/image.jpg" },
          "image_size": "full"
        },
        "elements": []
      }
    ]
  }
]
```

Key rules:
- `id` harus unique 7-char alphanumeric, generate random
- Top level selalu `container` (Elementor 3.x+) atau `section` (legacy)
- Containers bisa nested (container inside container)
- Widgets selalu leaf nodes (elements array kosong)
- Semua unit values harus explicit (`{ "size": 20, "unit": "px" }`)

### Fallback Chain

Waktu translate, kalo target widget nggak available di site:

```
1. Exact match widget available?
   → YES: use it
   → NO: continue

2. Close alternative available?
   → YES: use it, add warning "approximate match"
   → NO: continue

3. Can render as HTML widget?
   → YES: wrap original HTML in html widget, add warning "html fallback"
   → NO: continue

4. Skip element, add warning "skipped: {reason}"
```

Preflight report format:

```json
{
  "total_elements": 20,
  "compatible": 14,
  "approximate": 3,
  "fallback_html": 2,
  "skipped": 1,
  "pro_required": ["form", "nav-menu"],
  "warnings": [
    { "element": "nav", "action": "fallback_html", "reason": "nav-menu widget requires Pro" },
    { "element": "table", "action": "fallback_html", "reason": "no native table widget" },
    { "element": "canvas", "action": "skipped", "reason": "interactive canvas not translatable" }
  ]
}
```

---

## 7. WordPress Plugin — MCP Bridge

### Plugin Header

```
Plugin Name: MCP Bridge for Elementor
Description: REST API endpoints for MCP server to manage Elementor data
Version: 0.1.0
Requires PHP: 7.4
Requires at least: 5.6
License: GPLv3
```

### REST Endpoints

All endpoints under `/wp-json/mcp-bridge/v1/`. Authentication handled by WordPress (Application Password). Permission callback: `current_user_can('edit_pages')`.

**GET /capabilities**
Return:
```json
{
  "wp_version": "6.7",
  "php_version": "8.2",
  "elementor_version": "3.35.0",
  "pro_variant": "pro-elements",
  "pro_version": "3.35.0",
  "theme": "hello-elementor",
  "active_plugins": ["elementor/elementor.php", "pro-elements/pro-elements.php"],
  "available_widgets": ["heading", "text-editor", "image", "button", "..."],
  "post_types": ["page", "post", "elementor_library"]
}
```

Implementation: use `\Elementor\Plugin::$instance->widgets_manager->get_widget_types()` for widget registry.

**GET /elementor/page/{id}**
Return Elementor JSON data for a page.
Implementation: `get_post_meta($id, '_elementor_data', true)` → json_decode.

**POST /elementor/page/{id}**
Accept Elementor JSON, update page.
Implementation:
1. If backup enabled: snapshot current `_elementor_data` + `_elementor_page_settings` to `_mcp_backup_{timestamp}`
2. `update_post_meta($id, '_elementor_data', wp_slash(json_encode($data)))`
3. `update_post_meta($id, '_elementor_edit_mode', 'builder')`
4. Clear Elementor CSS cache: `\Elementor\Plugin::$instance->files_manager->clear_cache()`

**GET /elementor/templates**
Return all Elementor templates.
Implementation: query `elementor_library` post type.

**POST /elementor/templates**
Create template with Elementor data.

**GET /elementor/settings**
Return global Elementor settings.
Implementation:
- `get_option('elementor_active_kit')` → get kit ID
- `get_post_meta($kit_id, '_elementor_page_settings', true)` for global colors, fonts

**POST /elementor/settings**
Update global settings with backup.

**GET /audit**
Accept `checks[]` query param, run requested audits.

Audit implementations:
- `broken_widgets`: scan all Elementor pages, check each widget type against registered widgets
- `missing_media`: scan image widget references, verify attachment exists
- `unused_media`: compare media library against all Elementor data references
- `widget_inventory`: count widget usage across all pages
- `custom_css_report`: extract custom CSS from all pages + global
- `global_colors_usage`: scan where each global color is referenced

**POST /backup/restore/{backup_id}**
Restore from a previous backup snapshot.

**GET /backup/list/{page_id}**
List available backups for a page.

---

## 8. Security Notes

### WordPress Side

- Create dedicated user `mcp-agent` with Editor role (or custom role with minimal caps)
- Application Password scoped to this user only
- Plugin endpoints check `current_user_can()` on every request
- Rate limiting: rely on WordPress/server-level (Wordfence, server config)

### MCP Side

- Credentials in `.env`, gitignored
- Config in `config.yaml`, safe to commit (no secrets)
- All requests over HTTPS only — reject http:// URLs in config validation
- Backup before write operations (configurable)

### WP User Setup (per client site)

```bash
# Via WP-CLI (if available)
wp user create mcp-agent mcp@internal.local --role=editor
wp user application-password create mcp-agent "MCP Bridge" --porcelain
# → outputs: xxxx xxxx xxxx xxxx (save to .env)
```

Or manually: WP Admin → Users → Add New → role Editor → Application Passwords → generate.

---

## 9. Resources & Prompts (MCP)

### Resources

MCP resources expose read-only context to Claude.

**site-info://{site_key}**
- Returns site capabilities, Elementor version, available widgets
- Use: Claude can check what's available before suggesting operations

**widget-map://reference**
- Returns the HTML → Elementor widget mapping table
- Use: Claude understands translation possibilities

### Prompts

Pre-built prompt templates for common workflows.

**audit-site**
- Arguments: `{ site: string }`
- Template: "Run a full audit on {site}: check broken widgets, missing media, unused media, widget inventory, and custom CSS report. Summarize findings and recommend actions."

**clone-page**
- Arguments: `{ source_site, source_page, target_site }`
- Template: "Clone page {source_page} from {source_site} to {target_site}. Handle media transfer. Report any compatibility issues."

**stitch-to-elementor**
- Arguments: `{ site, html }`
- Template: "Translate this Stitch HTML output to Elementor for {site}. Run preflight first, show compatibility report, then proceed with translation if acceptable."

---

## 10. Development & Testing Roadmap

### Phase 1 — Core (MVP)
1. Config loader (yaml + env)
2. WP client with Basic Auth
3. WP plugin: capabilities + page read/write endpoints
4. MCP tools: sites_list, sites_capabilities, pages_list, pages_get, pages_update

### Phase 2 — Templates & Media
5. Template CRUD (plugin endpoints + MCP tools)
6. Media operations
7. Cross-site clone (pages + templates)
8. Backup/restore system

### Phase 3 — Stitch Translation
9. HTML parser + element extraction
10. Widget mapping engine
11. CSS → Elementor style translation
12. Preflight compatibility checker
13. stitch_translate + stitch_inject tools

### Phase 4 — Audit & Settings
14. Audit endpoints + tools
15. Global settings management
16. Bulk operations (search & replace across pages)

### Phase 5 — Production Hardening
17. Error handling + retry logic
18. SSE transport option (for remote access)
19. Logging & operation history
20. Performance optimization (batch API calls)

---

## 11. Claude Code / Claude Desktop Configuration

### Claude Code (claude_code_config.json atau .mcp.json)

```json
{
  "mcpServers": {
    "elementor": {
      "command": "node",
      "args": ["path/to/mcp-elementor/dist/index.js"],
      "env": {
        "SITE_FINLEASE_APP_PASSWORD": "xxxx xxxx xxxx xxxx",
        "SITE_REJUVAUS_APP_PASSWORD": "xxxx xxxx xxxx xxxx"
      }
    }
  }
}
```

Or with env file:

```json
{
  "mcpServers": {
    "elementor": {
      "command": "node",
      "args": ["path/to/mcp-elementor/dist/index.js"],
      "envFile": "path/to/mcp-elementor/.env"
    }
  }
}
```

### Usage Examples (what Claude sees)

```
User: "list all sites"
→ Tool call: sites_list
→ Response: [{ key: "finlease", url: "...", status: "online" }, ...]

User: "show me all pages on finlease"
→ Tool call: pages_list { site: "finlease" }
→ Response: [{ id: 42, title: "Home", status: "publish", elementor: true }, ...]

User: "what widgets does rejuvaus have?"
→ Tool call: sites_capabilities { site: "rejuvaus" }
→ Response: { elementor_version: "3.35.0", pro_variant: "pro-elements", available_widgets: [...] }

User: "convert this Stitch HTML to a page on finlease"
→ Tool call: stitch_preflight { site: "finlease", html: "..." }
→ Response: { compatible: 12, approximate: 2, fallback_html: 1, ... }
→ Tool call: stitch_translate { site: "finlease", html: "..." }
→ Tool call: stitch_inject { site: "finlease", elementor_data: {...}, title: "New Landing Page" }
```
