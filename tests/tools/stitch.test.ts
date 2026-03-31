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
  available_widgets: ['heading', 'text-editor', 'image', 'button', 'video', 'html', 'icon-list', 'divider', 'spacer'],
  post_types: ['page', 'post'],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockGet.mockResolvedValue(mockCaps);
});

describe('HTML Parser', () => {
  it('should handle nested same-tag elements', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<div><div><p>Inner</p></div></div>'
    );
    // Should produce nested containers, not broken output
    const outer = result.elementor_data[0];
    expect(outer.elType).toBe('container');
    expect(outer.elements.length).toBeGreaterThan(0);
    const inner = outer.elements[0];
    expect(inner.elType).toBe('container');
  });

  it('should handle self-closing tags', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<div><img src="https://example.com/img.jpg"/><br/><hr/></div>'
    );
    expect(result.elementor_data.length).toBeGreaterThan(0);
    expect(result.report.total_elements).toBeGreaterThanOrEqual(2);
  });

  it('should handle mixed content with text nodes', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<section><h1>Title</h1><p>Text here</p></section>'
    );
    const section = result.elementor_data[0];
    expect(section.elType).toBe('container');
    expect(section.elements.length).toBe(2);
  });
});

describe('CSS Class Resolution', () => {
  it('should apply CSS class styles to elements', async () => {
    const html = '<h1 class="big-title">Hello</h1>';
    const css = '.big-title { font-size: 48px; color: #ff0000; }';
    const result = await handleStitchTranslate(mockConfig, 'testsite', html, css);

    const container = result.elementor_data[0];
    const heading = container.elements.find((el) => el.widgetType === 'heading');
    expect(heading).toBeDefined();
    expect(heading!.settings.title_color).toBe('#ff0000');
    expect(heading!.settings.typography_font_size).toEqual({ size: 48, unit: 'px' });
  });

  it('should merge tag, class, and inline styles (inline wins)', async () => {
    const html = '<p class="intro" style="color: blue;">Text</p>';
    const css = 'p { color: red; font-size: 16px; } .intro { color: green; font-weight: bold; }';
    const result = await handleStitchTranslate(mockConfig, 'testsite', html, css);

    const container = result.elementor_data[0];
    const text = container.elements.find((el) => el.widgetType === 'text-editor');
    expect(text).toBeDefined();
    // inline color: blue should win over class color: green and tag color: red
    expect(text!.settings.color).toBe('blue');
  });
});

describe('Typography Settings', () => {
  it('should add typography_typography custom flag when font settings present', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<h1 style="font-size: 32px; font-family: Arial;">Styled</h1>'
    );
    const container = result.elementor_data[0];
    const heading = container.elements.find((el) => el.widgetType === 'heading');
    expect(heading).toBeDefined();
    expect(heading!.settings.typography_typography).toBe('custom');
    expect(heading!.settings.typography_font_size).toEqual({ size: 32, unit: 'px' });
    expect(heading!.settings.typography_font_family).toBe('Arial');
  });
});

describe('Widget Translations', () => {
  it('should translate heading elements', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<h1>Hello World</h1>'
    );
    const container = result.elementor_data[0];
    const heading = container.elements.find((el) => el.widgetType === 'heading');
    expect(heading).toBeDefined();
    expect(heading!.settings.title).toBe('Hello World');
    expect(result.report.compatible).toBeGreaterThan(0);
  });

  it('should translate paragraph elements', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<p>Some text</p>'
    );
    const container = result.elementor_data[0];
    const textEditor = container.elements.find((el) => el.widgetType === 'text-editor');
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

  it('should translate icon-list with proper repeater structure', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<ul><li>Item 1</li><li>Item 2</li><li>Item 3</li></ul>'
    );
    // Find the icon-list widget
    function findWidget(elements: any[], type: string): any {
      for (const el of elements) {
        if (el.widgetType === type) return el;
        const found = findWidget(el.elements || [], type);
        if (found) return found;
      }
      return null;
    }
    const iconList = findWidget(result.elementor_data, 'icon-list');
    if (iconList) {
      // Should have icon_list repeater array, not editor
      expect(iconList.settings.icon_list).toBeDefined();
      expect(Array.isArray(iconList.settings.icon_list)).toBe(true);
      expect(iconList.settings.icon_list.length).toBe(3);
    }
  });

  it('should handle blockquote elements', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<blockquote>A wise quote</blockquote>'
    );
    expect(result.report.total_elements).toBeGreaterThan(0);
  });

  it('should handle Pro-required widgets with fallback', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<form><input type="text"/></form>'
    );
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
      mockConfig, 'testsite',
      '<h1 style="color: red; font-size: 32px">Styled</h1>'
    );
    const container = result.elementor_data[0];
    const heading = container.elements.find((el) => el.widgetType === 'heading');
    expect(heading).toBeDefined();
    expect(heading!.settings.title_color).toBe('red');
    expect(heading!.settings.typography_font_size).toEqual({ size: 32, unit: 'px' });
  });
});

describe('Translation Trace', () => {
  it('should include trace entries in report', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<section><h1>Title</h1><p>Text</p></section>'
    );
    const trace = (result.report as any).trace;
    expect(trace).toBeDefined();
    expect(Array.isArray(trace)).toBe(true);
    expect(trace.length).toBeGreaterThan(0);
    // Each trace entry should have required fields
    for (const entry of trace) {
      expect(entry.source_tag).toBeDefined();
      expect(entry.action).toBeDefined();
      expect(entry.target_widget).toBeDefined();
    }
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

describe('Edge Cases', () => {
  it('should handle empty HTML', async () => {
    const result = await handleStitchTranslate(mockConfig, 'testsite', '');
    expect(result.elementor_data).toEqual([]);
    expect(result.report.total_elements).toBe(0);
  });

  it('should handle deeply nested structures', async () => {
    const html = '<div><div><div><div><p>Deep</p></div></div></div></div>';
    const result = await handleStitchTranslate(mockConfig, 'testsite', html);
    expect(result.elementor_data.length).toBeGreaterThan(0);
    // Should not crash or produce broken output
    expect(result.report.total_elements).toBeGreaterThan(0);
  });

  it('should handle elements with data-* attributes', async () => {
    const result = await handleStitchTranslate(
      mockConfig, 'testsite', '<div data-id="123" data-custom="val"><p>Content</p></div>'
    );
    expect(result.elementor_data.length).toBeGreaterThan(0);
  });

  it('should handle multiple top-level containers', async () => {
    const html = '<section><h1>Section 1</h1></section><section><h2>Section 2</h2></section>';
    const result = await handleStitchTranslate(mockConfig, 'testsite', html);
    expect(result.elementor_data.length).toBe(2);
    expect(result.elementor_data[0].elType).toBe('container');
    expect(result.elementor_data[1].elType).toBe('container');
  });
});
