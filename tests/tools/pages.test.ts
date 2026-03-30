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
  {
    id: 1,
    title: { rendered: 'Home' },
    slug: 'home',
    status: 'publish',
    modified: '2024-01-01T00:00:00',
  },
  {
    id: 2,
    title: { rendered: 'About' },
    slug: 'about',
    status: 'draft',
    modified: '2024-01-02T00:00:00',
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('handlePagesList', () => {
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

  it('should not pass status when "all" is specified', async () => {
    mockGet.mockResolvedValueOnce([]);

    await handlePagesList(mockConfig, 'testsite', 'all');
    const [, params] = mockGet.mock.calls[0];
    expect(params.status).toBeUndefined();
  });
});

describe('handlePagesGet', () => {
  it('should return page with Elementor data', async () => {
    mockGet
      .mockResolvedValueOnce(sampleWPPages[0]) // WP page
      .mockResolvedValueOnce({
        elementor_data: [
          { id: 'abc1234', elType: 'container', settings: {}, elements: [] },
        ],
      });

    const result = await handlePagesGet(mockConfig, 'testsite', 1);
    expect(result.id).toBe(1);
    expect(result.elementor_data).toHaveLength(1);
    expect(result.elementor_data![0].elType).toBe('container');
    expect(result.elementor).toBe(true);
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

describe('handlePagesUpdate', () => {
  it('should send backup flag when setting enabled', async () => {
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

describe('handlePagesCreate', () => {
  it('should create a page and return id + url', async () => {
    mockPost.mockResolvedValueOnce({
      id: 99,
      link: 'https://test.example.com/new-page',
    });

    const result = await handlePagesCreate(mockConfig, 'testsite', 'New Page');
    expect(result.page_id).toBe(99);
    expect(result.url).toBe('https://test.example.com/new-page');
  });

  it('should pass Elementor data when provided', async () => {
    const elemData = [
      {
        id: 'abc1234',
        elType: 'container' as const,
        settings: {},
        elements: [],
      },
    ];
    mockPost
      .mockResolvedValueOnce({
        id: 100,
        link: 'https://test.example.com/test',
      }) // WP page create
      .mockResolvedValueOnce({ success: true }); // Elementor data inject

    await handlePagesCreate(mockConfig, 'testsite', 'Test', elemData, 'draft');

    // First call creates the page
    expect(mockPost.mock.calls[0][1]).toMatchObject({
      title: 'Test',
      status: 'draft',
    });
    // Second call injects Elementor data
    expect(mockPost.mock.calls[1][0]).toContain('/elementor/page/100');
  });

  it('should not inject Elementor data when not provided', async () => {
    mockPost.mockResolvedValueOnce({
      id: 101,
      link: 'https://test.example.com/plain',
    });

    await handlePagesCreate(mockConfig, 'testsite', 'Plain Page');
    expect(mockPost).toHaveBeenCalledTimes(1); // Only WP page creation
  });
});
