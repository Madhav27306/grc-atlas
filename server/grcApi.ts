import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, Plugin } from 'vite'
import {
  CatalogMissingError,
  cisCatalog,
  csfCatalog,
  getControl,
  listControls,
  type ApiResult,
} from './api.ts'

export function grcApiPlugin(): Plugin {
  return {
    name: 'grc-atlas-api',
    configureServer(server) {
      server.middlewares.use(handleRequest)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleRequest)
    },
  }
}

function handleRequest(req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction): void {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (!url.pathname.startsWith('/api/')) {
    next()
    return
  }
  void route(req, url)
    .then((result) => send(res, result.status, result.ok ? result.body : { error: result.error }))
    .catch((error: unknown) => {
      if (res.headersSent) return
      if (error instanceof CatalogMissingError) {
        send(res, 503, { error: error.message })
        return
      }
      send(res, 500, { error: 'The local catalog could not be used.' })
    })
}

async function route(req: IncomingMessage, url: URL): Promise<ApiResult<unknown>> {
  const method = req.method ?? 'GET'
  const control = /^\/api\/controls\/([A-Za-z0-9-]+)$/.exec(url.pathname)
  if (method === 'GET' && url.pathname === '/api/controls') return listControls(url.searchParams.get('framework'))
  if (method === 'GET' && control?.[1]) return getControl(control[1])
  if (method === 'GET' && url.pathname === '/api/catalog/csf') return csfCatalog()
  if (method === 'GET' && url.pathname === '/api/catalog/cis') return cisCatalog()
  if (method !== 'GET') return { ok: false, status: 405, error: 'Use GET for catalog routes.' }
  return { ok: false, status: 404, error: 'Unknown catalog endpoint.' }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}
