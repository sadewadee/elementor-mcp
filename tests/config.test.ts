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
    // Clean up any env vars set by dotenv.config() in tests
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('SITE_') && key.endsWith('_APP_PASSWORD')) {
        delete process.env[key];
      }
    }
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
