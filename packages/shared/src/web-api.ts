export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

// A proxy challenge is independent of the app session. Retrying it with a
// refresh cookie can't unlock the proxy and can clear a valid app session.
export function isAccessChallenge(res: Response): boolean {
  return res.status === 401 && res.headers?.get('X-Dezzlr-Gate') === 'required';
}

export async function readApiBody(res: Response): Promise<Record<string, unknown>> {
  if (isAccessChallenge(res)) {
    throw new ApiError(401, 'ACCESS_REQUIRED', 'Staging access expired. Reload the page and enter the access code again.');
  }

  const text = await res.text();
  if (!text) return {};
  try {
    const body = JSON.parse(text);
    if (res.ok) return body;
    if (body && typeof body === 'object' &&
        !(typeof body.message === 'string' && /<\/?[a-z!][^>]*>/i.test(body.message))) {
      return body;
    }
  } catch {
    // A proxy or upstream may return an HTML page, even with HTTP 200.
  }
  throw new ApiError(res.status, 'INVALID_RESPONSE', 'We couldn’t load this information. Please try again in a moment.');
}
