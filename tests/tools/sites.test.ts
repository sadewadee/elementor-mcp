import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleSitesList, handleSitesCapabilities, resolveSiteKey } from '../../src/tools/sites.js';
import type { AppConfig, SiteCapabilities } from '../../src/types.js';

const mockPing = vi.fn();
const mockGet = vi.fn();

vi.mock('../../src/wp-client.js', () => ({
  WPClient: vi.fn().mockImplementation(() => ({
    ping: mockPing,
    get: mockGet,
  })),
  WPClientError: class extends Error {
    statusCode: number;
    constructor(m: string, s: number) {
      super(m);
      this.statusCode = s;
    }
  },
}));

const mockConfig: AppConfig = {
  sites: {
    site_a: {
      url: 'https://site-a.example.com',
      username: 'admin',
      appPassword: 'pw1',
    },
    site_b: {
      url: 'https://site-b.example.com',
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

const singleSiteConfig: AppConfig = {
  sites: {
    only_site: {
      url: 'https://only.example.com',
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

beforeEach(() => {
  vi.clearAllMocks();
});

describe('resolveSiteKey', () => {
  it('should return site key when it exists', () => {
    expect(resolveSiteKey(mockConfig, 'site_a')).toBe('site_a');
  });

  it('should throw for unknown site key', () => {
    expect(() => resolveSiteKey(mockConfig, 'nonexistent')).toThrow('not found in config');
  });

  it('should auto-select when only one site and no key provided', () => {
    expect(resolveSiteKey(singleSiteConfig)).toBe('only_site');
  });

  it('should throw when multiple sites and no key provided', () => {
    expect(() => resolveSiteKey(mockConfig)).toThrow('Multiple sites');
  });
});

describe('handleSitesList', () => {
  it('should return all sites with ping status', async () => {
    mockPing.mockResolvedValue(true);

    const result = await handleSitesList(mockConfig);
    expect(result).toHaveLength(2);
    expect(result[0].status).toBe('online');
  });

  it('should show offline for failed ping', async () => {
    mockPing.mockResolvedValue(false);

    const result = await handleSitesList(mockConfig);
    expect(result[0].status).toBe('offline');
  });
});

describe('handleSitesCapabilities', () => {
  it('should return capabilities for a valid site', async () => {
    const mockCaps: SiteCapabilities = {
      wp_version: '6.7',
      php_version: '8.2',
      elementor_version: '3.35.0',
      pro_variant: 'pro-elements',
      pro_version: '3.35.0',
      theme: 'hello-elementor',
      active_plugins: ['elementor/elementor.php'],
      available_widgets: ['heading', 'text-editor'],
      post_types: ['page', 'post'],
    };
    mockGet.mockResolvedValueOnce(mockCaps);

    const result = await handleSitesCapabilities(mockConfig, 'site_a');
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
