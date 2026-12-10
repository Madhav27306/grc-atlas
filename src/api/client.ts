export type ApiError =
  | { code: 'bad_request'; message: string }
  | { code: 'not_found'; message: string }
  | { code: 'unavailable'; message: string }
  | { code: 'network'; message: string }
  | { code: 'invalid_response'; message: string }

export type ClientResult<T> =
  | { status: 'success'; data: T }
  | { status: 'error'; error: ApiError }
  | { status: 'aborted' }

export async function requestJson(path: string, signal?: AbortSignal): Promise<ClientResult<unknown>> {
  let response: Response
  try {
    response = await fetch(path, { signal, cache: 'no-store', headers: { Accept: 'application/json' } })
  } catch (error) {
    if (isAbort(error)) return { status: 'aborted' }
    return { status: 'error', error: { code: 'network', message: 'The catalog API could not be reached.' } }
  }

  if (!response.ok) {
    return { status: 'error', error: await readError(response) }
  }

  try {
    return { status: 'success', data: await response.json() }
  } catch {
    return {
      status: 'error',
      error: { code: 'invalid_response', message: 'The catalog API returned invalid JSON.' },
    }
  }
}

export function withParser<T>(
  result: ClientResult<unknown>,
  parse: (value: unknown) => T | null,
): ClientResult<T> {
  if (result.status !== 'success') return result
  const data = parse(result.data)
  if (!data) {
    return {
      status: 'error',
      error: { code: 'invalid_response', message: 'The catalog API returned an unexpected payload.' },
    }
  }
  return { status: 'success', data }
}

async function readError(response: Response): Promise<ApiError> {
  let message = response.statusText || 'The catalog request failed.'
  try {
    const body: unknown = await response.json()
    if (isRecord(body) && typeof body.error === 'string' && body.error.trim() !== '') {
      message = body.error
    }
  } catch {
    // Keep the status text when the body is not JSON.
  }
  if (response.status === 400) return { code: 'bad_request', message }
  if (response.status === 404) return { code: 'not_found', message }
  if (response.status === 503) return { code: 'unavailable', message }
  return { code: 'invalid_response', message }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}
