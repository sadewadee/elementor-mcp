# MCP Elementor Phase 1 (MVP) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a working MCP server that can list WordPress sites, query capabilities, and perform page CRUD with Elementor data via a companion WordPress plugin.

**Architecture:** Stateless Node.js MCP server (stdio transport) reads config from `config.yaml` + `.env`, communicates with WordPress sites over HTTPS using Basic Auth (Application Passwords). A PHP plugin (`mcp-bridge`) installed on each WP site exposes REST endpoints for Elementor data access. No database on the MCP side -- all state lives in WordPress.

**Tech Stack:** TypeScript, `@modelcontextprotocol/sdk`, `js-yaml`, `dotenv`, `zod`, `vitest` for testing; PHP 7.4+ / WordPress 5.6+ / Elementor 3.x+ on the plugin side.

---

## File Structure

### Node.js MCP Server

| File | Responsibility |
|------|---------------|
| `package.json` | Dependencies, scripts (build, dev, test) |
| `tsconfig.json` | TypeScript config targeting ES2022, NodeNext modules |
| `.gitignore` | Ignore node_modules, dist, .env |
| `.env.example` | Template showing credential format |
| `config.yaml` | Example site registry (safe to commit) |
| `src/index.ts` | MCP server entry point -- load config, create server, register tools |
| `src/config.ts` | Config loader: read yaml + env, merge, validate with zod |
| `src/wp-client.ts` | WP REST API client class (Basic Auth, generic HTTP methods, error mapping) |
| `src/tools/sites.ts` | `sites_list` and `sites_capabilities` tool definitions |
| `src/tools/pages.ts` | `pages_list`, `pages_get`, `pages_update`, `pages_create` tool definitions |
| `src/types.ts` | Shared TypeScript types and zod schemas |
| `tests/config.test.ts` | Config loader tests |
| `tests/wp-client.test.ts` | WP client tests (mocked HTTP) |
| `tests/tools/sites.test.ts` | Sites tools tests |
| `tests/tools/pages.test.ts` | Pages tools tests |

### WordPress Plugin

| File | Responsibility |
|------|---------------|
| `wp-plugin/mcp-bridge/mcp-bridge.php` | Main plugin file -- register REST routes, bootstrap |
| `wp-plugin/mcp-bridge/includes/class-elementor-api.php` | Elementor data read/write (postmeta access, cache clearing) |
| `wp-plugin/mcp-bridge/includes/class-capabilities.php` | Site capability scanner (WP/PHP/Elementor versions, widgets) |
| `wp-plugin/mcp-bridge/includes/class-backup.php` | Snapshot Elementor data before writes |
| `wp-plugin/mcp-bridge/readme.txt` | WordPress plugin readme |

---

## Task 1: Project Scaffolding

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `.gitignore`
- Create: `.env.example`
- Create: `config.yaml`

- [ ] **Step 1: Initialize git repo**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
git init
```

- [ ] **Step 2: Create .gitignore**

```gitignore
node_modules/
dist/
.env
*.js.map
.DS_Store
```

- [ ] **Step 3: Create package.json**

```json
{
  "name": "mcp-elementor",
  "version": "0.1.0",
  "description": "MCP server for managing WordPress + Elementor sites",
  "type": "module",
  "main": "dist/index.js",
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch",
    "start": "node dist/index.js",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "keywords": ["mcp", "wordpress", "elementor"],
  "license": "MIT",
  "engines": {
    "node": ">=18.0.0"
  }
}
```

- [ ] **Step 4: Install dependencies**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npm install @modelcontextprotocol/sdk zod js-yaml dotenv
npm install -D typescript @types/node @types/js-yaml vitest
```

- [ ] **Step 5: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "tests"]
}
```

- [ ] **Step 6: Create .env.example**

```bash
# Credentials for each site in config.yaml
# Convention: SITE_{UPPERCASE_KEY}_APP_PASSWORD
SITE_FINLEASE_APP_PASSWORD=xxxx xxxx xxxx xxxx
SITE_REJUVAUS_APP_PASSWORD=xxxx xxxx xxxx xxxx
```

- [ ] **Step 7: Create config.yaml with example sites**

```yaml
sites:
  finlease:
    url: https://finlease.com.au
    username: mcp-agent

  rejuvaus:
    url: https://au.rejuvaus.com
    username: mcp-agent

settings:
  timeout: 30000
  max_retries: 3
  backup_before_write: true
```

- [ ] **Step 8: Verify project builds (empty)**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
mkdir -p src
echo 'console.log("placeholder");' > src/index.ts
npx tsc --noEmit
```

Expected: no errors (just placeholder).

- [ ] **Step 9: Commit scaffolding**

```bash
git add package.json tsconfig.json .gitignore .env.example config.yaml package-lock.json
git commit -m "chore: initialize project scaffolding with dependencies"
```

---

## Task 2: Shared Types and Zod Schemas

**Files:**
- Create: `src/types.ts`

- [ ] **Step 1: Create types and schemas**

Create `src/types.ts` with all shared types:

```typescript
import { z } from 'zod';

// --- Config Schemas ---

export const SiteConfigSchema = z.object({
  url: z.string().url().refine((url) => url.startsWith('https://'), {
    message: 'Only HTTPS URLs are allowed',
  }),
  username: z.string().min(1),
  appPassword: z.string().min(1),
});

export const SettingsSchema = z.object({
  timeout: z.number().positive().default(30000),
  max_retries: z.number().int().min(0).default(3),
  backup_before_write: z.boolean().default(true),
});

export const AppConfigSchema = z.object({
  sites: z.record(z.string(), SiteConfigSchema),
  settings: SettingsSchema,
});

export type SiteConfig = z.infer<typeof SiteConfigSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type AppConfig = z.infer<typeof AppConfigSchema>;

// --- WP/Elementor Types ---

export interface SiteStatus {
  key: string;
  url: string;
  status: 'online' | 'offline';
}

export interface SiteCapabilities {
  wp_version: string;
  php_version: string;
  elementor_version: string;
  pro_variant: 'pro' | 'pro-elements' | 'free' | null;
  pro_version: string | null;
  theme: string;
  active_plugins: string[];
  available_widgets: string[];
  post_types: string[];
}

export interface PageSummary {
  id: number;
  title: string;
  slug: string;
  status: string;
  modified: string;
  elementor: boolean;
}

export interface PageDetail {
  id: number;
  title: string;
  slug: string;
  status: string;
  modified: string;
  elementor: boolean;
  elementor_data: ElementorElement[] | null;
}

export interface ElementorElement {
  id: string;
  elType: 'container' | 'widget' | 'section' | 'column';
  widgetType?: string;
  isInner?: boolean;
  settings: Record<string, unknown>;
  elements: ElementorElement[];
}

export interface BackupResult {
  backup_id: string;
  page_id: number;
  timestamp: string;
}

// --- WP REST API Types ---

export interface WPPage {
  id: number;
  title: { rendered: string };
  slug: string;
  status: string;
  modified: string;
  meta?: Record<string, unknown>;
}

export interface WPError {
  code: string;
  message: string;
  data?: { status: number };
}
```

- [ ] **Step 2: Verify types compile**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx tsc --noEmit
```

Expected: PASS (no errors)

- [ ] **Step 3: Commit**

```bash
git add src/types.ts
git commit -m "feat: add shared types and zod schemas for config and Elementor data"
```

---

## Task 3: Config Loader

**Files:**
- Create: `src/config.ts`
- Create: `tests/config.test.ts`

- [ ] **Step 1: Write config loader tests**

Create `tests/config.test.ts`:

```typescript
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

describe('loadConfig', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
    vi.unstubAllEnvs();
  });

  function writeYaml(content: string) {
    fs.writeFileSync(path.join(tmpDir, 'config.yaml'), content);
  }

  function writeEnv(content: string) {
    fs.writeFileSync(path.join(tmpDir, '.env'), content);
  }

  it('should load and merge config.yaml with .env credentials', () => {
    writeYaml(`
sites:
  mysite:
    url: https://example.com
    username: admin
settings:
  timeout: 5000
`);
    writeEnv('SITE_MYSITE_APP_PASSWORD=test-password-123');

    const config = loadConfig(tmpDir);
    expect(config.sites.mysite.url).toBe('https://example.com');
    expect(config.sites.mysite.username).toBe('admin');
    expect(config.sites.mysite.appPassword).toBe('test-password-123');
    expect(config.settings.timeout).toBe(5000);
  });

  it('should reject http:// URLs', () => {
    writeYaml(`
sites:
  mysite:
    url: http://example.com
    username: admin
`);
    writeEnv('SITE_MYSITE_APP_PASSWORD=pw');

    expect(() => loadConfig(tmpDir)).toThrow('HTTPS');
  });

  it('should throw if password env var is missing', () => {
    writeYaml(`
sites:
  mysite:
    url: https://example.com
    username: admin
`);
    writeEnv('');

    expect(() => loadConfig(tmpDir)).toThrow();
  });

  it('should use default settings when not specified', () => {
    writeYaml(`
sites:
  mysite:
    url: https://example.com
    username: admin
`);
    writeEnv('SITE_MYSITE_APP_PASSWORD=pw');

    const config = loadConfig(tmpDir);
    expect(config.settings.timeout).toBe(30000);
    expect(config.settings.max_retries).toBe(3);
    expect(config.settings.backup_before_write).toBe(true);
  });

  it('should handle multiple sites', () => {
    writeYaml(`
sites:
  alpha:
    url: https://alpha.com
    username: user1
  beta:
    url: https://beta.com
    username: user2
`);
    writeEnv(`SITE_ALPHA_APP_PASSWORD=pw1
SITE_BETA_APP_PASSWORD=pw2`);

    const config = loadConfig(tmpDir);
    expect(Object.keys(config.sites)).toHaveLength(2);
    expect(config.sites.alpha.appPassword).toBe('pw1');
    expect(config.sites.beta.appPassword).toBe('pw2');
  });

  it('should read password from process.env if not in .env file', () => {
    writeYaml(`
sites:
  mysite:
    url: https://example.com
    username: admin
`);
    // No .env file
    vi.stubEnv('SITE_MYSITE_APP_PASSWORD', 'from-process-env');

    const config = loadConfig(tmpDir);
    expect(config.sites.mysite.appPassword).toBe('from-process-env');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx vitest run tests/config.test.ts
```

Expected: FAIL (loadConfig not found)

- [ ] **Step 3: Implement config loader**

Create `src/config.ts`:

```typescript
import * as fs from 'node:fs';
import * as path from 'node:path';
import yaml from 'js-yaml';
import dotenv from 'dotenv';
import { AppConfigSchema, type AppConfig } from './types.js';

interface RawYamlConfig {
  sites?: Record<string, { url?: string; username?: string }>;
  settings?: Record<string, unknown>;
}

export function loadConfig(basePath?: string): AppConfig {
  const dir = basePath ?? process.cwd();
  const yamlPath = path.join(dir, 'config.yaml');
  const envPath = path.join(dir, '.env');

  // Load .env file if it exists (populates process.env)
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }

  // Load config.yaml
  if (!fs.existsSync(yamlPath)) {
    throw new Error(`Config file not found: ${yamlPath}`);
  }

  const rawYaml = yaml.load(
    fs.readFileSync(yamlPath, 'utf-8')
  ) as RawYamlConfig;

  if (!rawYaml?.sites || typeof rawYaml.sites !== 'object') {
    throw new Error('config.yaml must contain a "sites" object');
  }

  // Merge credentials from env vars
  const sites: Record<string, { url: string; username: string; appPassword: string }> = {};

  for (const [key, site] of Object.entries(rawYaml.sites)) {
    const envKey = `SITE_${key.toUpperCase()}_APP_PASSWORD`;
    const appPassword = process.env[envKey];

    if (!appPassword) {
      throw new Error(
        `Missing credential for site "${key}". Set ${envKey} in .env or environment.`
      );
    }

    sites[key] = {
      url: site.url ?? '',
      username: site.username ?? '',
      appPassword,
    };
  }

  // Validate with zod
  const config = AppConfigSchema.parse({
    sites,
    settings: rawYaml.settings ?? {},
  });

  return config;
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx vitest run tests/config.test.ts
```

Expected: all 6 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/config.ts tests/config.test.ts
git commit -m "feat: implement config loader with yaml+env merge and zod validation"
```

---

## Task 4: WP REST API Client

**Files:**
- Create: `src/wp-client.ts`
- Create: `tests/wp-client.test.ts`

- [ ] **Step 1: Write WP client tests**

Create `tests/wp-client.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WPClient } from '../src/wp-client.js';

// Mock global fetch
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

describe('WPClient', () => {
  let client: WPClient;

  beforeEach(() => {
    vi.clearAllMocks();
    client = new WPClient({
      url: 'https://example.com',
      username: 'admin',
      appPassword: 'test-pw',
      timeout: 5000,
    });
  });

  it('should send Basic Auth header on requests', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ name: 'Test Site' }),
    });

    await client.get('/wp-json/wp/v2/pages');

    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe('https://example.com/wp-json/wp/v2/pages');
    const authHeader = (options.headers as Record<string, string>)['Authorization'];
    const expected = 'Basic ' + Buffer.from('admin:test-pw').toString('base64');
    expect(authHeader).toBe(expected);
  });

  it('should append query params for GET requests', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ([]),
    });

    await client.get('/wp-json/wp/v2/pages', { status: 'publish', per_page: 10 });

    const [url] = mockFetch.mock.calls[0];
    expect(url).toContain('status=publish');
    expect(url).toContain('per_page=10');
  });

  it('should send JSON body for POST requests', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ id: 1 }),
    });

    await client.post('/wp-json/wp/v2/pages', { title: 'Test' });

    const [, options] = mockFetch.mock.calls[0];
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({ title: 'Test' });
    expect((options.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('should throw descriptive error for 401', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ code: 'rest_forbidden', message: 'Unauthorized' }),
    });

    await expect(client.get('/wp-json/wp/v2/pages')).rejects.toThrow(
      'Authentication failed'
    );
  });

  it('should throw descriptive error for 403', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ code: 'rest_forbidden', message: 'Forbidden' }),
    });

    await expect(client.get('/wp-json/wp/v2/pages')).rejects.toThrow(
      'Permission denied'
    );
  });

  it('should throw descriptive error for 404', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ code: 'rest_no_route', message: 'Not found' }),
    });

    await expect(client.get('/wp-json/mcp-bridge/v1/capabilities')).rejects.toThrow(
      'Endpoint not found'
    );
  });

  it('should throw descriptive error for 5xx', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ code: 'internal_error', message: 'Server error' }),
    });

    await expect(client.get('/wp-json/wp/v2/pages')).rejects.toThrow(
      'Server error'
    );
  });

  it('should throw on network errors', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));

    await expect(client.get('/wp-json/wp/v2/pages')).rejects.toThrow(
      'example.com'
    );
  });

  it('ping should return true when site is reachable', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ name: 'Test Site' }),
    });

    const result = await client.ping();
    expect(result).toBe(true);
  });

  it('ping should return false when site is unreachable', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));

    const result = await client.ping();
    expect(result).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx vitest run tests/wp-client.test.ts
```

Expected: FAIL (WPClient not found)

- [ ] **Step 3: Implement WP client**

Create `src/wp-client.ts`:

```typescript
export interface WPClientConfig {
  url: string;
  username: string;
  appPassword: string;
  timeout?: number;
}

export class WPClient {
  private baseUrl: string;
  private authHeader: string;
  private timeout: number;
  private siteName: string;

  constructor(config: WPClientConfig) {
    // Remove trailing slash from URL
    this.baseUrl = config.url.replace(/\/+$/, '');
    this.siteName = new URL(this.baseUrl).hostname;
    this.authHeader =
      'Basic ' + Buffer.from(`${config.username}:${config.appPassword}`).toString('base64');
    this.timeout = config.timeout ?? 30000;
  }

  async get<T>(endpoint: string, params?: Record<string, unknown>): Promise<T> {
    let url = `${this.baseUrl}${endpoint}`;
    if (params) {
      const searchParams = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
          searchParams.set(key, String(value));
        }
      }
      const qs = searchParams.toString();
      if (qs) url += `?${qs}`;
    }
    return this.request<T>(url, { method: 'GET' });
  }

  async post<T>(endpoint: string, body: unknown): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    return this.request<T>(url, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    });
  }

  async put<T>(endpoint: string, body: unknown): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    return this.request<T>(url, {
      method: 'PUT',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    });
  }

  async delete<T>(endpoint: string): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    return this.request<T>(url, { method: 'DELETE' });
  }

  async ping(): Promise<boolean> {
    try {
      await this.get('/wp-json/');
      return true;
    } catch {
      return false;
    }
  }

  private async request<T>(url: string, init: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: this.authHeader,
      ...(init.headers as Record<string, string> ?? {}),
    };

    try {
      const response = await fetch(url, {
        ...init,
        headers,
        signal: AbortSignal.timeout(this.timeout),
      });

      if (!response.ok) {
        await this.handleErrorResponse(response);
      }

      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof WPClientError) throw error;
      throw new WPClientError(
        `Network error connecting to ${this.siteName}: ${(error as Error).message}`,
        0
      );
    }
  }

  private async handleErrorResponse(response: Response): Promise<never> {
    let errorBody: string;
    try {
      const json = await response.json();
      errorBody = json.message || JSON.stringify(json);
    } catch {
      errorBody = response.statusText;
    }

    switch (response.status) {
      case 401:
        throw new WPClientError(
          `Authentication failed for ${this.siteName}. Check Application Password. (${errorBody})`,
          401
        );
      case 403:
        throw new WPClientError(
          `Permission denied on ${this.siteName}. Check user role. (${errorBody})`,
          403
        );
      case 404:
        throw new WPClientError(
          `Endpoint not found on ${this.siteName}. Is MCP Bridge plugin activated? (${errorBody})`,
          404
        );
      default:
        if (response.status >= 500) {
          throw new WPClientError(
            `Server error on ${this.siteName} (HTTP ${response.status}): ${errorBody}`,
            response.status
          );
        }
        throw new WPClientError(
          `HTTP ${response.status} from ${this.siteName}: ${errorBody}`,
          response.status
        );
    }
  }
}

export class WPClientError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'WPClientError';
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx vitest run tests/wp-client.test.ts
```

Expected: all 10 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/wp-client.ts tests/wp-client.test.ts
git commit -m "feat: implement WP REST API client with Basic Auth and error handling"
```

---

## Task 5: Sites Tools

**Files:**
- Create: `src/tools/sites.ts`
- Create: `tests/tools/sites.test.ts`

- [ ] **Step 1: Write sites tools tests**

Create `tests/tools/sites.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleSitesList, handleSitesCapabilities } from '../../src/tools/sites.js';
import type { AppConfig, SiteCapabilities } from '../../src/types.js';

// Mock WPClient
vi.mock('../../src/wp-client.js', () => ({
  WPClient: vi.fn().mockImplementation((config: { url: string }) => ({
    ping: vi.fn().mockResolvedValue(config.url.includes('online')),
    get: vi.fn().mockResolvedValue({
      wp_version: '6.7',
      php_version: '8.2',
      elementor_version: '3.35.0',
      pro_variant: 'pro-elements',
      pro_version: '3.35.0',
      theme: 'hello-elementor',
      active_plugins: ['elementor/elementor.php'],
      available_widgets: ['heading', 'text-editor'],
      post_types: ['page', 'post'],
    } satisfies SiteCapabilities),
  })),
  WPClientError: class extends Error { statusCode: number; constructor(m: string, s: number) { super(m); this.statusCode = s; } },
}));

const mockConfig: AppConfig = {
  sites: {
    online_site: {
      url: 'https://online.example.com',
      username: 'admin',
      appPassword: 'pw1',
    },
    offline_site: {
      url: 'https://offline.example.com',
      username: 'admin',
      appPassword: 'pw2',
    },
  },
  settings: {
    timeout: 5000,
    max_retries: 0,
    backup_before_write: true,
  },
};

describe('sites_list', () => {
  it('should return all sites with their online/offline status', async () => {
    const result = await handleSitesList(mockConfig);
    expect(result).toHaveLength(2);
    const onlineSite = result.find((s) => s.key === 'online_site');
    expect(onlineSite?.status).toBe('online');
  });

  it('should include site URL in results', async () => {
    const result = await handleSitesList(mockConfig);
    const site = result.find((s) => s.key === 'online_site');
    expect(site?.url).toBe('https://online.example.com');
  });
});

describe('sites_capabilities', () => {
  it('should return capabilities for a valid site', async () => {
    const result = await handleSitesCapabilities(mockConfig, 'online_site');
    expect(result.wp_version).toBe('6.7');
    expect(result.elementor_version).toBe('3.35.0');
    expect(result.available_widgets).toContain('heading');
  });

  it('should throw for unknown site key', async () => {
    await expect(
      handleSitesCapabilities(mockConfig, 'nonexistent')
    ).rejects.toThrow('not found in config');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx vitest run tests/tools/sites.test.ts
```

Expected: FAIL

- [ ] **Step 3: Implement sites tools**

Create `src/tools/sites.ts`:

```typescript
import { WPClient } from '../wp-client.js';
import type { AppConfig, SiteStatus, SiteCapabilities } from '../types.js';

export function resolveSiteKey(config: AppConfig, site?: string): string {
  const keys = Object.keys(config.sites);
  if (!site) {
    if (keys.length === 1) return keys[0];
    throw new Error('Multiple sites configured. Please specify a site key.');
  }
  if (!config.sites[site]) {
    throw new Error(`Site "${site}" not found in config. Available: ${keys.join(', ')}`);
  }
  return site;
}

export function createClient(config: AppConfig, siteKey: string): WPClient {
  const site = config.sites[siteKey];
  return new WPClient({
    url: site.url,
    username: site.username,
    appPassword: site.appPassword,
    timeout: config.settings.timeout,
  });
}

export async function handleSitesList(config: AppConfig): Promise<SiteStatus[]> {
  const results: SiteStatus[] = [];

  const entries = Object.entries(config.sites);
  const pings = await Promise.allSettled(
    entries.map(async ([key, site]) => {
      const client = new WPClient({
        url: site.url,
        username: site.username,
        appPassword: site.appPassword,
        timeout: config.settings.timeout,
      });
      const online = await client.ping();
      return { key, url: site.url, status: online ? 'online' : 'offline' } as SiteStatus;
    })
  );

  for (const result of pings) {
    if (result.status === 'fulfilled') {
      results.push(result.value);
    }
  }

  return results;
}

export async function handleSitesCapabilities(
  config: AppConfig,
  site: string
): Promise<SiteCapabilities> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);
  return client.get<SiteCapabilities>('/wp-json/mcp-bridge/v1/capabilities');
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx vitest run tests/tools/sites.test.ts
```

Expected: all 4 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/tools/sites.ts tests/tools/sites.test.ts
git commit -m "feat: implement sites_list and sites_capabilities tools"
```

---

## Task 6: Pages Tools

**Files:**
- Create: `src/tools/pages.ts`
- Create: `tests/tools/pages.test.ts`

- [ ] **Step 1: Write pages tools tests**

Create `tests/tools/pages.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  handlePagesList,
  handlePagesGet,
  handlePagesUpdate,
  handlePagesCreate,
} from '../../src/tools/pages.js';
import type { AppConfig, WPPage } from '../../src/types.js';

const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock('../../src/wp-client.js', () => ({
  WPClient: vi.fn().mockImplementation(() => ({
    get: mockGet,
    post: mockPost,
  })),
  WPClientError: class extends Error { statusCode: number; constructor(m: string, s: number) { super(m); this.statusCode = s; } },
}));

const mockConfig: AppConfig = {
  sites: {
    testsite: {
      url: 'https://test.example.com',
      username: 'admin',
      appPassword: 'pw',
    },
  },
  settings: {
    timeout: 5000,
    max_retries: 0,
    backup_before_write: true,
  },
};

const sampleWPPages: WPPage[] = [
  { id: 1, title: { rendered: 'Home' }, slug: 'home', status: 'publish', modified: '2024-01-01T00:00:00' },
  { id: 2, title: { rendered: 'About' }, slug: 'about', status: 'draft', modified: '2024-01-02T00:00:00' },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('pages_list', () => {
  it('should return formatted page list', async () => {
    mockGet.mockResolvedValueOnce(sampleWPPages);

    const result = await handlePagesList(mockConfig, 'testsite');
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(1);
    expect(result[0].title).toBe('Home');
  });

  it('should pass status filter to WP API', async () => {
    mockGet.mockResolvedValueOnce([]);

    await handlePagesList(mockConfig, 'testsite', 'publish');
    const [, params] = mockGet.mock.calls[0];
    expect(params.status).toBe('publish');
  });
});

describe('pages_get', () => {
  it('should return page with Elementor data', async () => {
    mockGet
      .mockResolvedValueOnce(sampleWPPages[0]) // WP page
      .mockResolvedValueOnce({ elementor_data: [{ id: 'abc1234', elType: 'container', settings: {}, elements: [] }] }); // Elementor data

    const result = await handlePagesGet(mockConfig, 'testsite', 1);
    expect(result.id).toBe(1);
    expect(result.elementor_data).toHaveLength(1);
    expect(result.elementor_data![0].elType).toBe('container');
  });

  it('should handle pages without Elementor data', async () => {
    mockGet
      .mockResolvedValueOnce(sampleWPPages[0])
      .mockResolvedValueOnce({ elementor_data: null });

    const result = await handlePagesGet(mockConfig, 'testsite', 1);
    expect(result.elementor_data).toBeNull();
    expect(result.elementor).toBe(false);
  });
});

describe('pages_update', () => {
  it('should create backup before update when setting enabled', async () => {
    mockPost.mockResolvedValue({ success: true, backup_id: 'bk_123' });

    const result = await handlePagesUpdate(mockConfig, 'testsite', 1, []);
    expect(mockPost).toHaveBeenCalledWith(
      '/wp-json/mcp-bridge/v1/elementor/page/1',
      expect.objectContaining({ backup: true })
    );
    expect(result.success).toBe(true);
  });

  it('should skip backup when setting disabled', async () => {
    const noBackupConfig = {
      ...mockConfig,
      settings: { ...mockConfig.settings, backup_before_write: false },
    };
    mockPost.mockResolvedValue({ success: true, backup_id: null });

    await handlePagesUpdate(noBackupConfig, 'testsite', 1, []);
    expect(mockPost).toHaveBeenCalledWith(
      '/wp-json/mcp-bridge/v1/elementor/page/1',
      expect.objectContaining({ backup: false })
    );
  });
});

describe('pages_create', () => {
  it('should create a page and return id + url', async () => {
    mockPost.mockResolvedValueOnce({ id: 99, link: 'https://test.example.com/new-page' });

    const result = await handlePagesCreate(mockConfig, 'testsite', 'New Page');
    expect(result.page_id).toBe(99);
    expect(result.url).toBe('https://test.example.com/new-page');
  });

  it('should pass Elementor data when provided', async () => {
    const elemData = [{ id: 'abc1234', elType: 'container' as const, settings: {}, elements: [] }];
    mockPost
      .mockResolvedValueOnce({ id: 100, link: 'https://test.example.com/test' }) // WP page create
      .mockResolvedValueOnce({ success: true }); // Elementor data inject

    await handlePagesCreate(mockConfig, 'testsite', 'Test', elemData, 'draft');

    // First call creates the page
    expect(mockPost.mock.calls[0][1]).toMatchObject({ title: 'Test', status: 'draft' });
    // Second call injects Elementor data
    expect(mockPost.mock.calls[1][0]).toContain('/elementor/page/100');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx vitest run tests/tools/pages.test.ts
```

Expected: FAIL

- [ ] **Step 3: Implement pages tools**

Create `src/tools/pages.ts`:

```typescript
import { WPClient } from '../wp-client.js';
import { resolveSiteKey, createClient } from './sites.js';
import type {
  AppConfig,
  PageSummary,
  PageDetail,
  ElementorElement,
  WPPage,
} from '../types.js';

export async function handlePagesList(
  config: AppConfig,
  site: string,
  status?: string
): Promise<PageSummary[]> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  const params: Record<string, unknown> = {
    per_page: 100,
    _fields: 'id,title,slug,status,modified,meta',
  };
  if (status && status !== 'all') {
    params.status = status;
  }

  const pages = await client.get<WPPage[]>('/wp-json/wp/v2/pages', params);

  return pages.map((page) => ({
    id: page.id,
    title: page.title.rendered,
    slug: page.slug,
    status: page.status,
    modified: page.modified,
    elementor: Boolean(page.meta?.['_elementor_edit_mode']),
  }));
}

export async function handlePagesGet(
  config: AppConfig,
  site: string,
  pageId: number
): Promise<PageDetail> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  const [page, elemResponse] = await Promise.all([
    client.get<WPPage>(`/wp-json/wp/v2/pages/${pageId}`),
    client.get<{ elementor_data: ElementorElement[] | null }>(
      `/wp-json/mcp-bridge/v1/elementor/page/${pageId}`
    ),
  ]);

  const elementorData = elemResponse.elementor_data;

  return {
    id: page.id,
    title: page.title.rendered,
    slug: page.slug,
    status: page.status,
    modified: page.modified,
    elementor: elementorData !== null && elementorData.length > 0,
    elementor_data: elementorData,
  };
}

export async function handlePagesUpdate(
  config: AppConfig,
  site: string,
  pageId: number,
  elementorData: ElementorElement[]
): Promise<{ success: boolean; backup_id: string | null }> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  const result = await client.post<{ success: boolean; backup_id: string | null }>(
    `/wp-json/mcp-bridge/v1/elementor/page/${pageId}`,
    {
      elementor_data: elementorData,
      backup: config.settings.backup_before_write,
    }
  );

  return result;
}

export async function handlePagesCreate(
  config: AppConfig,
  site: string,
  title: string,
  elementorData?: ElementorElement[],
  status?: string
): Promise<{ page_id: number; url: string }> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  // Create the WordPress page
  const page = await client.post<{ id: number; link: string }>('/wp-json/wp/v2/pages', {
    title,
    status: status ?? 'draft',
  });

  // If Elementor data provided, inject it via bridge
  if (elementorData && elementorData.length > 0) {
    await client.post(`/wp-json/mcp-bridge/v1/elementor/page/${page.id}`, {
      elementor_data: elementorData,
      backup: false, // New page, nothing to backup
    });
  }

  return {
    page_id: page.id,
    url: page.link,
  };
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx vitest run tests/tools/pages.test.ts
```

Expected: all 7 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/tools/pages.ts tests/tools/pages.test.ts
git commit -m "feat: implement pages_list, pages_get, pages_update, pages_create tools"
```

---

## Task 7: MCP Server Entry Point

**Files:**
- Create: `src/index.ts`

- [ ] **Step 1: Implement MCP server entry point**

Create `src/index.ts`:

```typescript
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
      const sites = await handleSitesList(config);
      return { content: [{ type: 'text', text: JSON.stringify(sites, null, 2) }] };
    }
  );

  server.tool(
    'sites_capabilities',
    'Get detailed capabilities of a WordPress site (WP version, Elementor version, available widgets, etc.)',
    {
      site: z.string().optional().describe('Site key from config. Optional if only one site configured.'),
    },
    async ({ site }) => {
      const caps = await handleSitesCapabilities(config, site ?? '');
      return { content: [{ type: 'text', text: JSON.stringify(caps, null, 2) }] };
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
      const pages = await handlePagesList(config, site ?? '', status);
      return { content: [{ type: 'text', text: JSON.stringify(pages, null, 2) }] };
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
      const page = await handlePagesGet(config, site ?? '', page_id);
      return { content: [{ type: 'text', text: JSON.stringify(page, null, 2) }] };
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
      const result = await handlePagesUpdate(config, site ?? '', page_id, elementor_data);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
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
      const result = await handlePagesCreate(config, site ?? '', title, elementor_data, status);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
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
```

- [ ] **Step 2: Verify project compiles**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx tsc
```

Expected: compiles to `dist/` with no errors

- [ ] **Step 3: Commit**

```bash
git add src/index.ts
git commit -m "feat: implement MCP server entry point with tool registration"
```

---

## Task 8: WordPress Plugin - Main File and REST Routes

**Files:**
- Create: `wp-plugin/mcp-bridge/mcp-bridge.php`

- [ ] **Step 1: Create plugin main file**

Create `wp-plugin/mcp-bridge/mcp-bridge.php`:

```php
<?php
/**
 * Plugin Name: MCP Bridge for Elementor
 * Description: REST API endpoints for MCP server to manage Elementor data
 * Version: 0.1.0
 * Requires PHP: 7.4
 * Requires at least: 5.6
 * License: GPLv3
 * Author: MCP Elementor
 */

defined('ABSPATH') || exit;

define('MCP_BRIDGE_VERSION', '0.1.0');
define('MCP_BRIDGE_PATH', plugin_dir_path(__FILE__));

// Load includes
require_once MCP_BRIDGE_PATH . 'includes/class-elementor-api.php';
require_once MCP_BRIDGE_PATH . 'includes/class-capabilities.php';
require_once MCP_BRIDGE_PATH . 'includes/class-backup.php';

/**
 * Register REST API routes.
 */
add_action('rest_api_init', function () {
    $namespace = 'mcp-bridge/v1';

    // Check Elementor is active
    if (!did_action('elementor/loaded')) {
        // Register a minimal route that reports Elementor is not active
        register_rest_route($namespace, '/capabilities', [
            'methods'             => 'GET',
            'callback'            => function () {
                return new WP_Error(
                    'elementor_not_active',
                    'Elementor plugin is not active on this site.',
                    ['status' => 503]
                );
            },
            'permission_callback' => 'mcp_bridge_permission_check',
        ]);
        return;
    }

    $elementor_api  = new MCP_Bridge_Elementor_API();
    $capabilities   = new MCP_Bridge_Capabilities();
    $backup         = new MCP_Bridge_Backup();

    // GET /capabilities
    register_rest_route($namespace, '/capabilities', [
        'methods'             => 'GET',
        'callback'            => [$capabilities, 'get_capabilities'],
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // GET /elementor/page/(?P<id>\d+)
    register_rest_route($namespace, '/elementor/page/(?P<id>\\d+)', [
        'methods'             => 'GET',
        'callback'            => [$elementor_api, 'get_page_data'],
        'permission_callback' => 'mcp_bridge_permission_check',
        'args'                => [
            'id' => [
                'validate_callback' => function ($param) {
                    return is_numeric($param) && (int) $param > 0;
                },
            ],
        ],
    ]);

    // POST /elementor/page/(?P<id>\d+)
    register_rest_route($namespace, '/elementor/page/(?P<id>\\d+)', [
        'methods'             => 'POST',
        'callback'            => function ($request) use ($elementor_api, $backup) {
            $page_id       = (int) $request->get_param('id');
            $elementor_data = $request->get_json_params()['elementor_data'] ?? null;
            $do_backup      = $request->get_json_params()['backup'] ?? true;

            if ($elementor_data === null) {
                return new WP_Error('missing_data', 'elementor_data is required.', ['status' => 400]);
            }

            // Validate page exists
            $page = get_post($page_id);
            if (!$page || $page->post_type !== 'page') {
                return new WP_Error('invalid_page', 'Page not found.', ['status' => 404]);
            }

            // Backup if requested
            $backup_id = null;
            if ($do_backup) {
                $backup_id = $backup->create_backup($page_id);
            }

            // Update Elementor data
            $result = $elementor_api->update_page_data($page_id, $elementor_data);

            if (is_wp_error($result)) {
                return $result;
            }

            return rest_ensure_response([
                'success'   => true,
                'backup_id' => $backup_id,
            ]);
        },
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // GET /backup/list/(?P<page_id>\d+)
    register_rest_route($namespace, '/backup/list/(?P<page_id>\\d+)', [
        'methods'             => 'GET',
        'callback'            => [$backup, 'list_backups'],
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // POST /backup/restore/(?P<backup_id>[a-zA-Z0-9_]+)
    register_rest_route($namespace, '/backup/restore/(?P<backup_id>[a-zA-Z0-9_]+)', [
        'methods'             => 'POST',
        'callback'            => [$backup, 'restore_backup'],
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);
});

/**
 * Permission callback — require edit_pages capability.
 */
function mcp_bridge_permission_check() {
    if (!current_user_can('edit_pages')) {
        return new WP_Error(
            'rest_forbidden',
            'You do not have permission to access this endpoint.',
            ['status' => 403]
        );
    }
    return true;
}
```

- [ ] **Step 2: Commit**

```bash
git add wp-plugin/mcp-bridge/mcp-bridge.php
git commit -m "feat: add MCP Bridge plugin main file with REST route registration"
```

---

## Task 9: WordPress Plugin - Elementor API Class

**Files:**
- Create: `wp-plugin/mcp-bridge/includes/class-elementor-api.php`

- [ ] **Step 1: Implement Elementor API class**

Create `wp-plugin/mcp-bridge/includes/class-elementor-api.php`:

```php
<?php
defined('ABSPATH') || exit;

/**
 * Handles Elementor data read/write operations.
 */
class MCP_Bridge_Elementor_API {

    /**
     * Get Elementor JSON data for a page.
     *
     * @param WP_REST_Request $request
     * @return WP_REST_Response|WP_Error
     */
    public function get_page_data($request) {
        $page_id = (int) $request->get_param('id');

        $page = get_post($page_id);
        if (!$page || $page->post_type !== 'page') {
            return new WP_Error('invalid_page', 'Page not found.', ['status' => 404]);
        }

        $raw_data = get_post_meta($page_id, '_elementor_data', true);

        if (empty($raw_data)) {
            return rest_ensure_response([
                'elementor_data' => null,
            ]);
        }

        $elementor_data = json_decode($raw_data, true);

        if (json_last_error() !== JSON_ERROR_NONE) {
            return new WP_Error(
                'invalid_elementor_data',
                'Failed to decode Elementor data: ' . json_last_error_msg(),
                ['status' => 500]
            );
        }

        return rest_ensure_response([
            'elementor_data' => $elementor_data,
        ]);
    }

    /**
     * Update Elementor data for a page.
     *
     * @param int   $page_id
     * @param array $elementor_data
     * @return true|WP_Error
     */
    public function update_page_data($page_id, $elementor_data) {
        // Validate the data is a proper array
        if (!is_array($elementor_data)) {
            return new WP_Error('invalid_data', 'elementor_data must be an array.', ['status' => 400]);
        }

        // Encode and save — wp_slash is required because update_post_meta strips slashes
        $json = wp_json_encode($elementor_data);
        if ($json === false) {
            return new WP_Error('encode_failed', 'Failed to encode Elementor data.', ['status' => 500]);
        }

        update_post_meta($page_id, '_elementor_data', wp_slash($json));

        // Set edit mode so Elementor knows to render from data
        update_post_meta($page_id, '_elementor_edit_mode', 'builder');

        // Set Elementor version if available
        if (defined('ELEMENTOR_VERSION')) {
            update_post_meta($page_id, '_elementor_version', ELEMENTOR_VERSION);
        }

        // Clear Elementor CSS cache for this page
        $this->clear_css_cache($page_id);

        return true;
    }

    /**
     * Clear Elementor CSS cache.
     *
     * @param int $page_id
     */
    private function clear_css_cache($page_id) {
        if (!class_exists('\Elementor\Plugin')) {
            return;
        }

        // Clear page-specific CSS
        $post_css = \Elementor\Core\Files\CSS\Post::create($page_id);
        $post_css->delete();

        // Clear global cache
        \Elementor\Plugin::$instance->files_manager->clear_cache();
    }
}
```

- [ ] **Step 2: Commit**

```bash
git add wp-plugin/mcp-bridge/includes/class-elementor-api.php
git commit -m "feat: add Elementor API class for page data read/write"
```

---

## Task 10: WordPress Plugin - Capabilities Class

**Files:**
- Create: `wp-plugin/mcp-bridge/includes/class-capabilities.php`

- [ ] **Step 1: Implement Capabilities class**

Create `wp-plugin/mcp-bridge/includes/class-capabilities.php`:

```php
<?php
defined('ABSPATH') || exit;

/**
 * Scans site capabilities for MCP server.
 */
class MCP_Bridge_Capabilities {

    /**
     * Return site capabilities.
     *
     * @param WP_REST_Request $request
     * @return WP_REST_Response
     */
    public function get_capabilities($request) {
        global $wp_version;

        // Determine Elementor Pro variant
        $pro_variant = null;
        $pro_version = null;

        if (defined('ELEMENTOR_PRO_VERSION')) {
            $pro_variant = 'pro';
            $pro_version = ELEMENTOR_PRO_VERSION;
        }

        // Check for pro-elements fork
        if (
            is_plugin_active('pro-elements/pro-elements.php') ||
            defined('PRO_ELEMENTS_VERSION')
        ) {
            $pro_variant = 'pro-elements';
            $pro_version = defined('PRO_ELEMENTS_VERSION')
                ? PRO_ELEMENTS_VERSION
                : $pro_version;
        }

        // Get available widgets
        $available_widgets = [];
        if (class_exists('\Elementor\Plugin')) {
            $widget_types = \Elementor\Plugin::$instance->widgets_manager->get_widget_types();
            $available_widgets = array_keys($widget_types);
        }

        // Get active plugins
        $active_plugins = get_option('active_plugins', []);

        // Get theme
        $theme = wp_get_theme();

        // Get supported post types
        $post_types = get_post_types(['public' => true], 'names');

        return rest_ensure_response([
            'wp_version'        => $wp_version,
            'php_version'       => phpversion(),
            'elementor_version' => defined('ELEMENTOR_VERSION') ? ELEMENTOR_VERSION : null,
            'pro_variant'       => $pro_variant,
            'pro_version'       => $pro_version,
            'theme'             => $theme->get_stylesheet(),
            'active_plugins'    => array_values($active_plugins),
            'available_widgets' => $available_widgets,
            'post_types'        => array_values($post_types),
        ]);
    }
}
```

- [ ] **Step 2: Commit**

```bash
git add wp-plugin/mcp-bridge/includes/class-capabilities.php
git commit -m "feat: add Capabilities class for site capability scanning"
```

---

## Task 11: WordPress Plugin - Backup Class

**Files:**
- Create: `wp-plugin/mcp-bridge/includes/class-backup.php`

- [ ] **Step 1: Implement Backup class**

Create `wp-plugin/mcp-bridge/includes/class-backup.php`:

```php
<?php
defined('ABSPATH') || exit;

/**
 * Handles Elementor data backup/restore.
 */
class MCP_Bridge_Backup {

    /**
     * Create a backup of current Elementor data for a page.
     *
     * @param int $page_id
     * @return string|null Backup ID or null on failure.
     */
    public function create_backup($page_id) {
        $elementor_data = get_post_meta($page_id, '_elementor_data', true);
        $page_settings  = get_post_meta($page_id, '_elementor_page_settings', true);

        if (empty($elementor_data)) {
            return null; // Nothing to backup
        }

        $backup_id = 'mcp_backup_' . $page_id . '_' . time();

        $backup_data = [
            'page_id'          => $page_id,
            'timestamp'        => gmdate('c'),
            'elementor_data'   => $elementor_data,
            'page_settings'    => $page_settings,
        ];

        update_post_meta($page_id, '_' . $backup_id, wp_json_encode($backup_data));

        return $backup_id;
    }

    /**
     * List backups for a page.
     *
     * @param WP_REST_Request $request
     * @return WP_REST_Response
     */
    public function list_backups($request) {
        $page_id = (int) $request->get_param('page_id');

        $page = get_post($page_id);
        if (!$page) {
            return new WP_Error('invalid_page', 'Page not found.', ['status' => 404]);
        }

        global $wpdb;

        $meta_key_pattern = '_mcp_backup_' . $page_id . '_%';
        $results = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT meta_key, meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key LIKE %s ORDER BY meta_key DESC",
                $page_id,
                $meta_key_pattern
            )
        );

        $backups = [];
        foreach ($results as $row) {
            $data = json_decode($row->meta_value, true);
            if ($data) {
                $backups[] = [
                    'backup_id' => ltrim($row->meta_key, '_'),
                    'page_id'   => $page_id,
                    'timestamp' => $data['timestamp'] ?? 'unknown',
                ];
            }
        }

        return rest_ensure_response($backups);
    }

    /**
     * Restore a backup.
     *
     * @param WP_REST_Request $request
     * @return WP_REST_Response|WP_Error
     */
    public function restore_backup($request) {
        $backup_id = $request->get_param('backup_id');

        // Extract page_id from backup_id format: mcp_backup_{page_id}_{timestamp}
        if (!preg_match('/^mcp_backup_(\d+)_(\d+)$/', $backup_id, $matches)) {
            return new WP_Error('invalid_backup_id', 'Invalid backup ID format.', ['status' => 400]);
        }

        $page_id = (int) $matches[1];
        $meta_key = '_' . $backup_id;

        $backup_json = get_post_meta($page_id, $meta_key, true);
        if (empty($backup_json)) {
            return new WP_Error('backup_not_found', 'Backup not found.', ['status' => 404]);
        }

        $backup_data = json_decode($backup_json, true);
        if (!$backup_data || !isset($backup_data['elementor_data'])) {
            return new WP_Error('corrupt_backup', 'Backup data is corrupt.', ['status' => 500]);
        }

        // Create a backup of current state before restoring
        $this->create_backup($page_id);

        // Restore Elementor data (it's stored as raw JSON string in backup)
        update_post_meta($page_id, '_elementor_data', wp_slash($backup_data['elementor_data']));

        // Restore page settings if present
        if (!empty($backup_data['page_settings'])) {
            update_post_meta($page_id, '_elementor_page_settings', $backup_data['page_settings']);
        }

        // Set edit mode
        update_post_meta($page_id, '_elementor_edit_mode', 'builder');

        // Clear CSS cache
        if (class_exists('\Elementor\Plugin')) {
            $post_css = \Elementor\Core\Files\CSS\Post::create($page_id);
            $post_css->delete();
            \Elementor\Plugin::$instance->files_manager->clear_cache();
        }

        return rest_ensure_response([
            'success'  => true,
            'restored' => $backup_id,
            'page_id'  => $page_id,
        ]);
    }
}
```

- [ ] **Step 2: Commit**

```bash
git add wp-plugin/mcp-bridge/includes/class-backup.php
git commit -m "feat: add Backup class for Elementor data snapshot/restore"
```

---

## Task 12: WordPress Plugin - Readme

**Files:**
- Create: `wp-plugin/mcp-bridge/readme.txt`

- [ ] **Step 1: Create plugin readme**

Create `wp-plugin/mcp-bridge/readme.txt`:

```
=== MCP Bridge for Elementor ===
Contributors: mcp-elementor
Tags: elementor, rest-api, mcp, automation
Requires at least: 5.6
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 0.1.0
License: GPLv3
License URI: https://www.gnu.org/licenses/gpl-3.0.html

REST API endpoints for MCP server to manage Elementor data.

== Description ==

MCP Bridge exposes REST API endpoints that allow an MCP (Model Context Protocol) server to read and write Elementor page data, query site capabilities, and manage backups.

**Requires:**
* WordPress 5.6+
* Elementor 3.x+
* PHP 7.4+

**Endpoints:**
* GET /wp-json/mcp-bridge/v1/capabilities — site info and available widgets
* GET /wp-json/mcp-bridge/v1/elementor/page/{id} — read Elementor data
* POST /wp-json/mcp-bridge/v1/elementor/page/{id} — write Elementor data
* GET /wp-json/mcp-bridge/v1/backup/list/{page_id} — list backups
* POST /wp-json/mcp-bridge/v1/backup/restore/{backup_id} — restore backup

All endpoints require authentication via WordPress Application Passwords and the `edit_pages` capability.

== Installation ==

1. Upload the `mcp-bridge` folder to `/wp-content/plugins/`
2. Activate the plugin through the Plugins menu
3. Create an Application Password for your MCP agent user (Users > Your Profile > Application Passwords)

== Changelog ==

= 0.1.0 =
* Initial release with capabilities, page CRUD, and backup endpoints
```

- [ ] **Step 2: Commit**

```bash
git add wp-plugin/mcp-bridge/readme.txt
git commit -m "docs: add WordPress plugin readme"
```

---

## Task 13: Vitest Configuration and Final Build Verification

**Files:**
- Create: `vitest.config.ts`

- [ ] **Step 1: Create vitest config**

Create `vitest.config.ts`:

```typescript
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts'],
    },
  },
});
```

- [ ] **Step 2: Run all tests**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx vitest run
```

Expected: all tests PASS (config: 6, wp-client: 10, sites: 4, pages: 7 = ~27 tests)

- [ ] **Step 3: Run full build**

```bash
cd "/Users/sadewadee/Downloads/Plugin Pro/mcp-elementor"
npx tsc
ls dist/
```

Expected: `dist/` contains `index.js`, `config.js`, `wp-client.js`, `types.js`, `tools/sites.js`, `tools/pages.js` and their `.d.ts` and `.js.map` files.

- [ ] **Step 4: Commit vitest config**

```bash
git add vitest.config.ts
git commit -m "chore: add vitest configuration"
```

- [ ] **Step 5: Final commit with dist ignored**

Verify `.gitignore` includes `dist/`, then make a final cleanup commit if needed.

---

## Summary

After completing all 13 tasks, Phase 1 delivers:

**Node.js MCP Server:**
- Config loader (yaml + env merge + zod validation)
- WP REST API client (Basic Auth, full error mapping)
- 5 MCP tools: `sites_list`, `sites_capabilities`, `pages_list`, `pages_get`, `pages_update`, `pages_create`
- ~27 unit tests with full coverage of business logic

**WordPress Plugin (mcp-bridge):**
- REST endpoints for capabilities, page read/write, backup/restore
- Elementor data access (read/write postmeta, CSS cache clearing)
- Site capability scanner (WP/PHP/Elementor versions, widgets, plugins)
- Backup system (snapshot before writes, list, restore)
- Proper permission checks (`edit_pages` capability)

**Ready for:** Phase 2 (Templates & Media), which adds template CRUD, media operations, and cross-site cloning.
