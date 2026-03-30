import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock('../../src/wp-client.js', () => ({
  WPClient: vi.fn().mockImplementation(() => ({
    get: mockGet,
    post: mockPost,
  })),
  WPClientError: class extends Error {
    statusCode: number;
    constructor(m: string, s: number) { super(m); this.statusCode = s; }
  },
}));

import {
  handleTemplatesList,
  handleTemplatesGet,
  handleTemplatesImport,
  handleTemplatesClone,
} from '../../src/tools/templates.js';
import type { AppConfig } from '../../src/types.js';

const mockConfig: AppConfig = {
  sites: {
    source: { url: 'https://source.example.com', username: 'admin', appPassword: 'pw1' },
    target: { url: 'https://target.example.com', username: 'admin', appPassword: 'pw2' },
  },
  settings: { timeout: 5000, max_retries: 0, backup_before_write: true },
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('handleTemplatesList', () => {
  it('should return templates list', async () => {
    const templates = [
      { id: 1, title: 'Hero Section', type: 'section', modified: '2024-01-01' },
    ];
    mockGet.mockResolvedValueOnce(templates);

    const result = await handleTemplatesList(mockConfig, 'source');
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('Hero Section');
  });
});

describe('handleTemplatesGet', () => {
  it('should return template with Elementor data', async () => {
    const template = {
      id: 1,
      title: 'Hero',
      type: 'section',
      modified: '2024-01-01',
      elementor_data: [{ id: 'abc1234', elType: 'container', settings: {}, elements: [] }],
    };
    mockGet.mockResolvedValueOnce(template);

    const result = await handleTemplatesGet(mockConfig, 'source', 1);
    expect(result.elementor_data).toHaveLength(1);
  });
});

describe('handleTemplatesImport', () => {
  it('should import template and return ID', async () => {
    mockPost.mockResolvedValueOnce({ template_id: 42 });

    const result = await handleTemplatesImport(
      mockConfig, 'target',
      [{ id: 'x', elType: 'container', settings: {}, elements: [] }],
      'My Template'
    );
    expect(result.template_id).toBe(42);
  });
});

describe('handleTemplatesClone', () => {
  it('should get from source and import to target', async () => {
    mockGet.mockResolvedValueOnce({
      id: 1,
      title: 'Hero',
      type: 'section',
      modified: '2024-01-01',
      elementor_data: [{ id: 'abc', elType: 'container', settings: {}, elements: [] }],
    });
    mockPost.mockResolvedValueOnce({ template_id: 99 });

    const result = await handleTemplatesClone(mockConfig, 'source', 1, 'target');
    expect(result.template_id).toBe(99);
  });

  it('should throw if source has no Elementor data', async () => {
    mockGet.mockResolvedValueOnce({
      id: 1, title: 'Empty', type: 'page', modified: '2024-01-01',
      elementor_data: null,
    });

    await expect(
      handleTemplatesClone(mockConfig, 'source', 1, 'target')
    ).rejects.toThrow('no Elementor data');
  });
});
