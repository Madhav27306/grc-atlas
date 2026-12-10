import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { ApiError } from '../api/client.ts'
import { loadDashboard } from '../api/remediations.ts'
import { riskTierLabel, statusLabel, type DashboardSummary } from '../../shared/models.ts'
import { formatDate } from './ControlListPage.tsx'

type PageState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; data: DashboardSummary }

export function DashboardPage() {
  const [state, setState] = useState<PageState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    void loadDashboard(controller.signal).then((result) => {
      if (result.status === 'aborted') return
      if (result.status === 'error') {
        setState({ status: 'error', error: result.error })
        return
      }
      setState({ status: 'ready', data: result.data })
    })
    return () => controller.abort()
  }, [])

  return (
    <div className="stack">
      {state.status === 'loading' ? <p className="muted">Loading dashboard…</p> : null}
      {state.status === 'error' ? <p className="banner">{state.error.message}</p> : null}
      {state.status === 'ready' ? <Dashboard data={state.data} /> : null}
    </div>
  )
}

function Dashboard({ data }: { data: DashboardSummary }) {
  return (
    <>
      <p className="stats">
        Snapshot for <strong>{formatDate(data.generatedOn)}</strong>
      </p>
      <div className="dashboard-grid">
        <section className="dash-card">
          <h2>Controls by status</h2>
          <ul className="dash-counts">
            {(Object.keys(data.controlsByStatus) as Array<keyof typeof data.controlsByStatus>).map((status) => (
              <li key={status}>
                <span>{statusLabel(status)}</span>
                <strong>{data.controlsByStatus[status]}</strong>
              </li>
            ))}
          </ul>
          <p className={`dash-footnote${data.staleControls > 0 ? ' past' : ''}`}>
            {data.staleControls} stale control{data.staleControls === 1 ? '' : 's'}
          </p>
          <Link className="dash-link" to="/controls">
            Open control library
          </Link>
        </section>

        <section className={`dash-card${data.remediations.overdue > 0 ? ' dash-card-alert' : ''}`}>
          <h2>Remediations</h2>
          <ul className="dash-counts">
            <li>
              <span>Open</span>
              <strong>{data.remediations.open}</strong>
            </li>
            <li>
              <span>Overdue</span>
              <strong className={data.remediations.overdue > 0 ? 'past' : undefined}>{data.remediations.overdue}</strong>
            </li>
            <li>
              <span>Resolved</span>
              <strong>{data.remediations.resolved}</strong>
            </li>
            <li>
              <span>Accepted</span>
              <strong>{data.remediations.accepted}</strong>
            </li>
          </ul>
          <p className="dash-footnote">{data.remediations.total} total items</p>
          <Link className="dash-link" to="/remediations">
            Open remediation tracker
          </Link>
        </section>

        <section className="dash-card">
          <h2>Vendors by tier</h2>
          <ul className="dash-counts">
            <li>
              <span>{riskTierLabel('low')}</span>
              <strong>{data.vendorsByTier.low}</strong>
            </li>
            <li>
              <span>{riskTierLabel('medium')}</span>
              <strong>{data.vendorsByTier.medium}</strong>
            </li>
            <li>
              <span>{riskTierLabel('high')}</span>
              <strong>{data.vendorsByTier.high}</strong>
            </li>
            <li>
              <span>Unreviewed</span>
              <strong>{data.vendorsByTier.unreviewed}</strong>
            </li>
          </ul>
          <Link className="dash-link" to="/vendors">
            Open vendor risk
          </Link>
        </section>
      </div>
    </>
  )
}
