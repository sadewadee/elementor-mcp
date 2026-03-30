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

describe('WPClient retry logic', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should retry on 5xx errors up to maxRetries', async () => {
    const retryClient = new WPClient({
      url: 'https://example.com',
      username: 'admin',
      appPassword: 'pw',
      timeout: 5000,
      maxRetries: 2,
    });

    mockFetch
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ message: 'Server error' }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ message: 'Server error' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });

    const result = await retryClient.get('/wp-json/test');
    expect(result).toEqual({ success: true });
    expect(mockFetch).toHaveBeenCalledTimes(3);
  }, 15000);

  it('should not retry on 401 errors', async () => {
    const retryClient = new WPClient({
      url: 'https://example.com',
      username: 'admin',
      appPassword: 'pw',
      timeout: 5000,
      maxRetries: 2,
    });

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Unauthorized' }),
    });

    await expect(retryClient.get('/wp-json/test')).rejects.toThrow('Authentication failed');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('should retry on network errors', async () => {
    const retryClient = new WPClient({
      url: 'https://example.com',
      username: 'admin',
      appPassword: 'pw',
      timeout: 5000,
      maxRetries: 1,
    });

    mockFetch
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ recovered: true }),
      });

    const result = await retryClient.get('/wp-json/test');
    expect(result).toEqual({ recovered: true });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  }, 10000);
});
