import { errorEnvelopeSchema, type ErrorCode, type ErrorDetail } from "@learnapy/content-contracts";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "NETWORK",
    message: string,
    readonly correlationId: string | null,
    readonly details: ErrorDetail[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type TokenProvider = (forceRefresh?: boolean) => Promise<string | null>;

export interface ApiClient {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
  put<T>(path: string, body: unknown): Promise<T>;
  patch<T>(path: string, body: unknown): Promise<T>;
  delete(path: string): Promise<void>;
}

export function createApiClient(baseUrl: string, getToken: TokenProvider): ApiClient {
  async function request<T>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
    const token = await getToken(retried);
    // A Blob/File body is sent as-is (document uploads); anything else is JSON.
    const raw = body instanceof Blob;
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          accept: "application/json",
          ...(raw ? { "content-type": body.type || "application/octet-stream" } : body !== undefined ? { "content-type": "application/json" } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: raw ? body : body !== undefined ? JSON.stringify(body) : null,
      });
    } catch {
      throw new ApiError(0, "NETWORK", "Unable to reach Content Studio. Check your connection and try again.", null);
    }
    if (res.status === 401 && !retried && token) {
      return request<T>(method, path, body, true);
    }
    if (res.status === 204) return undefined as T;
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const parsed = errorEnvelopeSchema.safeParse(json);
      if (parsed.success) {
        const e = parsed.data.error;
        throw new ApiError(res.status, e.code, e.message, e.correlationId, e.details);
      }
      throw new ApiError(res.status, "INTERNAL", `Unexpected response (${res.status})`, res.headers.get("x-correlation-id"));
    }
    return json as T;
  }

  return {
    get: (path) => request("GET", path),
    post: (path, body) => request("POST", path, body),
    put: (path, body) => request("PUT", path, body),
    patch: (path, body) => request("PATCH", path, body),
    delete: (path) => request("DELETE", path),
  };
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}
