export interface WPClientConfig {
  url: string;
  username: string;
  appPassword: string;
  timeout?: number;
  maxRetries?: number;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Logger {
  log(level: LogLevel, message: string, meta?: Record<string, unknown>): void;
}

const defaultLogger: Logger = {
  log(level, message, meta) {
    const timestamp = new Date().toISOString();
    const metaStr = meta ? ` ${JSON.stringify(meta)}` : '';
    console.error(`[${timestamp}] [${level.toUpperCase()}] ${message}${metaStr}`);
  },
};

export class WPClient {
  private baseUrl: string;
  private authHeader: string;
  private timeout: number;
  private maxRetries: number;
  private siteName: string;
  private logger: Logger;

  constructor(config: WPClientConfig, logger?: Logger) {
    this.baseUrl = config.url.replace(/\/+$/, '');
    this.siteName = new URL(this.baseUrl).hostname;
    this.authHeader =
      'Basic ' + Buffer.from(`${config.username}:${config.appPassword}`).toString('base64');
    this.timeout = config.timeout ?? 30000;
    this.maxRetries = config.maxRetries ?? 0;
    this.logger = logger ?? defaultLogger;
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
    return this.requestWithRetry<T>(url, { method: 'GET' });
  }

  async post<T>(endpoint: string, body: unknown): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    return this.requestWithRetry<T>(url, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    });
  }

  async put<T>(endpoint: string, body: unknown): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    return this.requestWithRetry<T>(url, {
      method: 'PUT',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    });
  }

  async delete<T>(endpoint: string): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    return this.requestWithRetry<T>(url, { method: 'DELETE' });
  }

  async ping(): Promise<boolean> {
    try {
      await this.get('/wp-json/');
      return true;
    } catch {
      return false;
    }
  }

  private async requestWithRetry<T>(url: string, init: RequestInit): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        if (attempt > 0) {
          // Exponential backoff: 1s, 2s, 4s...
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 10000);
          this.logger.log('info', `Retry ${attempt}/${this.maxRetries} for ${this.siteName}`, {
            url: url.replace(/\?.*$/, ''), // strip query params from log
            delay_ms: delay,
          });
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
        return await this.request<T>(url, init);
      } catch (error) {
        lastError = error as Error;
        const isRetryable = this.isRetryableError(error as Error);

        if (!isRetryable || attempt >= this.maxRetries) {
          throw error;
        }

        this.logger.log('warn', `Request failed (attempt ${attempt + 1}), will retry`, {
          site: this.siteName,
          error: (error as Error).message,
        });
      }
    }

    throw lastError;
  }

  private isRetryableError(error: Error): boolean {
    if (error instanceof WPClientError) {
      // Retry only on network errors (0) and server errors (5xx)
      return error.statusCode === 0 || error.statusCode >= 500;
    }
    // Retry on network/timeout errors
    return true;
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
