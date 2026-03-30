import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock('../../src/wp-client.js', () => ({
  WPClient: vi.fn().mockImplementation(() => ({
    get: mockGet,
    post: mockPost,
    ping: vi.fn().mockResolvedValue(true),
  })),
  WPClientError: class extends Error {
    statusCode: number;
    constructor(m: string, s: number) { super(m); this.statusCode = s; }
  },
}));

import { handleStitchTranslate, handleStitchPreflight } from '../../src/tools/stitch.js';
import type { AppConfig, SiteCapabilities } from '../../src/types.js';

const mockConfig: AppConfig = {
  sites: {
    testsite: {
      url: 'https://test.example.com',
      username: 'admin',
      appPassword: 'pw',
    },
  },
  settings: { timeout: 5000, max_retries: 0, backup_before_write: true },
};

const mockCaps: SiteCapabilities = {
  wp_version: '6.7',
  php_version: '8.2',
  elementor_version: '3.35.0',
  pro_variant: null,
  pro_version: null,
  theme: 'hello-elementor',
  active_plugins: ['elementor/elementor.php'],
  available_widgets: ['heading', 'text-editor', 'image', 'button', 'video', 'html', 'icon-list'],
  post_types: ['page', 'post'],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockGet.mockResolvedValue(mockCaps);
});

describe('handleStitchTranslate', () => {
  it('should translate heading elements', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<h1>Hello World</h1>'
    );

    expect(result.elementor_data.length).toBeGreaterThan(0);
    // Find the heading widget
    const container = result.elementor_data[0];
    const heading = container.elements.find(
      (el) => el.widgetType === 'heading'
    );
    expect(heading).toBeDefined();
    expect(heading!.settings.title).toBe('Hello World');
    expect(result.report.compatible).toBeGreaterThan(0);
  });

  it('should translate paragraph elements', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<p>Some text</p>'
    );

    const container = result.elementor_data[0];
    const textEditor = container.elements.find(
      (el) => el.widgetType === 'text-editor'
    );
    expect(textEditor).toBeDefined();
  });

  it('should translate image elements', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<img src="https://example.com/photo.jpg" alt="Photo"/>'
    );

    const container = result.elementor_data[0];
    const image = container.elements.find((el) => el.widgetType === 'image');
    expect(image).toBeDefined();
    expect((image!.settings.image as { url: string }).url).toBe('https://example.com/photo.jpg');
  });

  it('should handle Pro-required widgets with fallback', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<form><input type="text"/></form>'
    );

    // form requires Pro, should fallback
    expect(result.report.pro_required).toContain('form');
    expect(result.report.fallback_html + result.report.approximate).toBeGreaterThan(0);
  });

  it('should wrap container elements correctly', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<section><h2>Title</h2><p>Content</p></section>'
    );

    const section = result.elementor_data[0];
    expect(section.elType).toBe('container');
    expect(section.elements.length).toBeGreaterThan(0);
  });

  it('should generate unique element IDs', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<h1>A</h1><h2>B</h2><p>C</p>'
    );

    const ids = new Set<string>();
    function collectIds(elements: typeof result.elementor_data) {
      for (const el of elements) {
        expect(ids.has(el.id)).toBe(false);
        ids.add(el.id);
        collectIds(el.elements);
      }
    }
    collectIds(result.elementor_data);
    expect(ids.size).toBeGreaterThan(0);
  });

  it('should apply inline styles to settings', async () => {
    const result = await handleStitchTranslate(
      mockConfig,
      'testsite',
      '<h1 style="color: red; font-size: 32px">Styled</h1>'
    );

    const container = result.elementor_data[0];
    const heading = container.elements.find((el) => el.widgetType === 'heading');
    expect(heading).toBeDefined();
    expect(heading!.settings.title_color).toBe('red');
    expect(heading!.settings.typography_font_size).toEqual({ size: 32, unit: 'px' });
  });
});

describe('handleStitchPreflight', () => {
  it('should return report without creating data', async () => {
    const report = await handleStitchPreflight(
      mockConfig, 'testsite', '<h1>Test</h1><p>Content</p>'
    );

    expect(report.total_elements).toBeGreaterThan(0);
    expect(report.compatible).toBeGreaterThan(0);
    expect(typeof report.approximate).toBe('number');
    expect(typeof report.fallback_html).toBe('number');
    expect(typeof report.skipped).toBe('number');
  });
});
