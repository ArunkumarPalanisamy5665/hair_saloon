export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export class StyleAiClient {
  private accessToken: string | null = null;
  private refreshHandler: (() => Promise<string | null>) | null = null;
  private refreshingPromise: Promise<string | null> | null = null;

  constructor(private readonly baseUrl: string) {}

  setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  setRefreshHandler(handler: (() => Promise<string | null>) | null): void {
    this.refreshHandler = handler;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  async request<T>(path: string, init: RequestInit = {}, isRetry = false): Promise<T> {
    const headers: Record<string, string> = {
      ...(init.body && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {}),
      ...(init.headers as Record<string, string> | undefined),
    };

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (
      res.status === 401 &&
      !isRetry &&
      this.refreshHandler &&
      !path.startsWith('/auth/refresh') &&
      !path.startsWith('/auth/login') &&
      !path.startsWith('/auth/register')
    ) {
      if (!this.refreshingPromise) {
        this.refreshingPromise = this.refreshHandler().finally(() => {
          this.refreshingPromise = null;
        });
      }
      const nextToken = await this.refreshingPromise;
      if (nextToken) {
        this.accessToken = nextToken;
        return this.request<T>(path, init, true);
      }
    }

    if (!res.ok) {
      let errPayload: ApiErrorPayload | null = null;
      try {
        errPayload = (await res.json()) as ApiErrorPayload;
      } catch {
        // ignore non-json error body
      }
      throw new ApiClientError(
        res.status,
        errPayload?.error?.code ?? 'HTTP_ERROR',
        errPayload?.error?.message ?? `Request failed with status ${res.status}`,
        errPayload?.error?.details
      );
    }

    if (res.status === 204) {
      return undefined as T;
    }

    return (await res.json()) as T;
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  }

  post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'DELETE' });
  }
}
