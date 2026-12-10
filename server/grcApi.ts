import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, Plugin } from 'vite'
import {
  CatalogMissingError,
  cisCatalog,
  createAssessment,
  createEvidence,
  csfCatalog,
  deleteAssessment,
  deleteEvidence,
  exportAuditCsv,
  getControl,
  listControls,
  updateAssessment,
  updateEvidence,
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
    .then((result) => {
      if (result.ok && result.kind === 'csv') {
        sendCsv(res, result.status, result.body)
        return
      }
      sendJson(res, result.status, result.ok ? result.body : { error: result.error })
    })
    .catch((error: unknown) => {
      if (res.headersSent) return
      if (error instanceof CatalogMissingError) {
        sendJson(res, 503, { error: error.message })
        return
      }
      if (error instanceof SyntaxError) {
        sendJson(res, 400, { error: 'Request body must be JSON.' })
        return
      }
      sendJson(res, 500, { error: 'The local catalog could not be used.' })
    })
}

type RouteResult =
  | (ApiResult<unknown> & { kind?: 'json' })
  | { ok: true; status: number; kind: 'csv'; body: string }
  | { ok: false; status: number; kind?: 'json'; error: string }

async function route(req: IncomingMessage, url: URL): Promise<RouteResult> {
  const method = req.method ?? 'GET'
  const control = /^\/api\/controls\/([A-Za-z0-9-]+)$/.exec(url.pathname)
  const controlAssessments = /^\/api\/controls\/([A-Za-z0-9-]+)\/assessments$/.exec(url.pathname)
  const controlEvidence = /^\/api\/controls\/([A-Za-z0-9-]+)\/evidence$/.exec(url.pathname)
  const assessment = /^\/api\/assessments\/(\d+)$/.exec(url.pathname)
  const evidence = /^\/api\/evidence\/(\d+)$/.exec(url.pathname)

  if (method === 'GET' && url.pathname === '/api/controls') return listControls(url.searchParams.get('framework'))
  if (method === 'GET' && control?.[1]) return getControl(control[1])
  if (method === 'GET' && url.pathname === '/api/catalog/csf') return csfCatalog()
  if (method === 'GET' && url.pathname === '/api/catalog/cis') return cisCatalog()
  if (method === 'GET' && url.pathname === '/api/export/audit.csv') {
    const csv = exportAuditCsv()
    if (!csv.ok) return csv
    return { ok: true, status: 200, kind: 'csv', body: csv.body }
  }

  if (method === 'POST' && controlAssessments?.[1]) {
    return createAssessment(controlAssessments[1], await readBody(req))
  }
  if (method === 'PUT' && assessment?.[1]) {
    return updateAssessment(Number(assessment[1]), await readBody(req))
  }
  if (method === 'DELETE' && assessment?.[1]) {
    return deleteAssessment(Number(assessment[1]))
  }

  if (method === 'POST' && controlEvidence?.[1]) {
    return createEvidence(controlEvidence[1], await readBody(req))
  }
  if (method === 'PUT' && evidence?.[1]) {
    return updateEvidence(Number(evidence[1]), await readBody(req))
  }
  if (method === 'DELETE' && evidence?.[1]) {
    return deleteEvidence(Number(evidence[1]))
  }

  if (method === 'GET') return { ok: false, status: 404, error: 'Unknown catalog endpoint.' }
  if (['POST', 'PUT', 'DELETE'].includes(method)) {
    return { ok: false, status: 404, error: 'Unknown catalog endpoint.' }
  }
  return { ok: false, status: 405, error: 'Unsupported method for catalog routes.' }
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > 1_000_000) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (raw === '') {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new SyntaxError('invalid json'))
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

function sendCsv(res: ServerResponse, status: number, body: string): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', 'attachment; filename="grc-atlas-audit.csv"')
  res.end(body)
}
