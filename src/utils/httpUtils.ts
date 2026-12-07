export class ApiUnavailableError extends Error {
  status: number;

  constructor(message: string, status = 404) {
    super(message);
    this.name = 'ApiUnavailableError';
    this.status = status;
  }
}

export function isApiUnavailableError(err: unknown): boolean {
  if (err instanceof ApiUnavailableError) return true;
  if (err instanceof TypeError) {
    // Browser network failures (e.g. fetch failed / offline)
    return true;
  }
  return false;
}

export async function safeParseJsonResponse<T = Record<string, unknown>>(
  resp: Response
): Promise<T> {
  const rawText = await resp.text();
  let parsed: unknown = null;

  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const preview = rawText.replace(/\s+/g, ' ').trim().slice(0, 120);
      if (resp.status === 413 || /too large|payload/i.test(preview)) {
        throw new Error(
          'Ukuran file PDF melebihi batas permintaan server. Sistem akan memproses secara terpisah per file.'
        );
      }
      if (resp.status === 404 || resp.status === 405) {
        throw new ApiUnavailableError(
          `Layanan server API tidak tersedia (HTTP ${resp.status}).`,
          resp.status
        );
      }
      throw new Error(
        `Respons server tidak valid (HTTP ${resp.status || 500}).`
      );
    }
  }

  if (!resp.ok) {
    const errObj = parsed as { error?: string } | null;
    if (resp.status === 404) {
      throw new ApiUnavailableError(
        errObj?.error || `Endpoint API tidak ditemukan (HTTP 404).`,
        404
      );
    }
    throw new Error(errObj?.error || `Permintaan gagal (HTTP ${resp.status}).`);
  }

  return (parsed ?? {}) as T;
}
