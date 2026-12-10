import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { ApiError } from '../api/client.ts'
import { loadRemediations } from '../api/remediations.ts'
import {
  remediationSeverityLabel,
  remediationStatusLabel,
  type RemediationItem,
  type RemediationListResult,
} from '../../shared/models.ts'
import { formatDate } from './ControlListPage.tsx'

type PageState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; data: RemediationListResult }

export function RemediationListPage() {
  const [state, setState] = useState<PageState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    void loadRemediations(controller.signal).then((result) => {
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
      {state.status === 'loading' ? <p className="muted">Loading remediations…</p> : null}
      {state.status === 'error' ? <p className="banner">{state.error.message}</p> : null}
      {state.status === 'ready' ? <RemediationLibrary data={state.data} /> : null}
    </div>
  )
}

function RemediationLibrary({ data }: { data: RemediationListResult }) {
  const { stats, remediations } = data
  const overdue = remediations.filter((item) => item.overdue)
  return (
    <>
      <p className="stats">
        <strong>{stats.total}</strong> remediations
        <span aria-hidden="true"> · </span>
        <strong>{stats.open}</strong> open
        <span aria-hidden="true"> · </span>
        <strong className={stats.overdue > 0 ? 'past' : undefined}>{stats.overdue}</strong> overdue
        <span aria-hidden="true"> · </span>
        <strong>{stats.resolved}</strong> resolved
        <span aria-hidden="true"> · </span>
        <strong>{stats.accepted}</strong> accepted
      </p>

      {overdue.length > 0 ? (
        <section className="panel alert-panel" aria-labelledby="overdue-heading">
          <h2 id="overdue-heading">Overdue</h2>
          <ul className="control-list">
            {overdue.map((item) => (
              <li key={`overdue-${item.code}`}>
                <RemediationRow item={item} />
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="notice">No overdue remediations.</p>
      )}

      <section className="group" aria-labelledby="all-remediations-heading">
        <h2 id="all-remediations-heading">All remediations</h2>
        <ul className="control-list">
          {remediations.map((item) => (
            <li key={item.code}>
              <RemediationRow item={item} />
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

function RemediationRow({ item }: { item: RemediationItem }) {
  return (
    <Link className={`control-row remediation-row${item.overdue ? ' stale-row' : ''}`} to={`/remediations/${item.code}`}>
      <span className="control-code">{item.code}</span>
      <span className="control-main">
        <span className="control-title">
          {item.title}
          {item.overdue ? <span className="stale-flag">Overdue</span> : null}
        </span>
        <span className="muted">
          {item.controlCode} · {item.controlTitle}
        </span>
      </span>
      <span className="tier-stack">
        <span className={`severity severity-${item.severity}`}>{remediationSeverityLabel(item.severity)}</span>
        <span className={`status status-remediation-${item.status}`}>{remediationStatusLabel(item.status)}</span>
      </span>
      <span className="meta">
        <span>{item.owner}</span>
        <span className={item.overdue ? 'due past' : 'due'}>Due {formatDate(item.dueDate)}</span>
        <span className="counts">{item.history.length} status change{item.history.length === 1 ? '' : 's'}</span>
      </span>
    </Link>
  )
}
