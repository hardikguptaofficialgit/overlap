export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

/** Builds a standardized JSON error response `{ error: { code, message } }`. */
export function apiError(
  status: number,
  code: string,
  message: string,
  headers?: HeadersInit
): Response {
  const body: ApiErrorBody = {
    error: { code, message },
  };
  return Response.json(body, { status, headers });
}
