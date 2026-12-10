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
import { deletePolicy, draftPolicy, getPolicy, listPolicies, reviewPolicy } from './policy.ts'
import {
  changeRemediationStatus,
  createRemediation,
  deleteRemediation,
  getDashboard,
  getRemediation,
  listRemediations,
  updateRemediation,
} from './remediations.ts'
import {
  createDueDiligenceNote,
  createVendor,
  createVendorReview,
  deleteDueDiligenceNote,
  deleteVendor,
  deleteVendorReview,
  getQuestionnaire,
  getVendor,
  listVendors,
  updateDueDiligenceNote,
  updateVendor,
  updateVendorReview,
} from './vendors.ts'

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
  const vendor = /^\/api\/vendors\/([A-Za-z0-9-]+)$/.exec(url.pathname)
  const vendorReviews = /^\/api\/vendors\/([A-Za-z0-9-]+)\/reviews$/.exec(url.pathname)
  const vendorNotes = /^\/api\/vendors\/([A-Za-z0-9-]+)\/notes$/.exec(url.pathname)
  const review = /^\/api\/reviews\/(\d+)$/.exec(url.pathname)
  const note = /^\/api\/notes\/(\d+)$/.exec(url.pathname)
  const remediation = /^\/api\/remediations\/([A-Za-z0-9-]+)$/.exec(url.pathname)
  const remediationStatus = /^\/api\/remediations\/([A-Za-z0-9-]+)\/status$/.exec(url.pathname)
  const policy = /^\/api\/policies\/(\d+)$/.exec(url.pathname)
  const policyReview = /^\/api\/policies\/(\d+)\/review$/.exec(url.pathname)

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

  if (method === 'GET' && url.pathname === '/api/vendors') return listVendors()
  if (method === 'POST' && url.pathname === '/api/vendors') return createVendor(await readBody(req))
  if (method === 'GET' && vendor?.[1]) return getVendor(vendor[1])
  if (method === 'PUT' && vendor?.[1]) return updateVendor(vendor[1], await readBody(req))
  if (method === 'DELETE' && vendor?.[1]) return deleteVendor(vendor[1])
  if (method === 'GET' && url.pathname === '/api/questionnaire') return getQuestionnaire()
  if (method === 'POST' && vendorReviews?.[1]) return createVendorReview(vendorReviews[1], await readBody(req))
  if (method === 'PUT' && review?.[1]) return updateVendorReview(Number(review[1]), await readBody(req))
  if (method === 'DELETE' && review?.[1]) return deleteVendorReview(Number(review[1]))
  if (method === 'POST' && vendorNotes?.[1]) return createDueDiligenceNote(vendorNotes[1], await readBody(req))
  if (method === 'PUT' && note?.[1]) return updateDueDiligenceNote(Number(note[1]), await readBody(req))
  if (method === 'DELETE' && note?.[1]) return deleteDueDiligenceNote(Number(note[1]))

  if (method === 'GET' && url.pathname === '/api/dashboard') return getDashboard()
  if (method === 'GET' && url.pathname === '/api/remediations') return listRemediations()
  if (method === 'POST' && url.pathname === '/api/remediations') return createRemediation(await readBody(req))
  if (method === 'GET' && remediation?.[1]) return getRemediation(remediation[1])
  if (method === 'PUT' && remediation?.[1]) return updateRemediation(remediation[1], await readBody(req))
  if (method === 'POST' && remediationStatus?.[1]) {
    return changeRemediationStatus(remediationStatus[1], await readBody(req))
  }
  if (method === 'DELETE' && remediation?.[1]) return deleteRemediation(remediation[1])

  if (method === 'GET' && url.pathname === '/api/policies') return listPolicies()
  if (method === 'POST' && url.pathname === '/api/policies/draft') return draftPolicy(await readBody(req))
  if (method === 'GET' && policy?.[1]) return getPolicy(Number(policy[1]))
  if (method === 'POST' && policyReview?.[1]) return reviewPolicy(Number(policyReview[1]), await readBody(req))
  if (method === 'DELETE' && policy?.[1]) return deletePolicy(Number(policy[1]))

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
