import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { loadControl } from '../api/controls.ts'
import type { ApiError } from '../api/client.ts'
import { statusLabel, type LibraryControl } from '../../shared/models.ts'
import { formatDate } from './ControlListPage.tsx'

type PageState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; control: LibraryControl }

export function ControlDetailPage() {
  const { code } = useParams()
  const [params] = useSearchParams()
  const framework = params.get('framework') === 'cis' ? 'cis' : 'csf'
  const [state, setState] = useState<PageState>({ status: 'loading' })

  useEffect(() => {
    if (!code) return
    const controller = new AbortController()
    setState({ status: 'loading' })
    void loadControl(code, controller.signal).then((result) => {
      if (result.status === 'aborted') return
      if (result.status === 'error') {
        setState({ status: 'error', error: result.error })
        return
      }
      setState({ status: 'ready', control: result.data })
    })
    return () => controller.abort()
  }, [code])

  if (!code) return <p className="banner">This control link is missing a code.</p>

  return (
    <div className="stack">
      <Link className="back" to={`/controls?framework=${framework}`}>
        Back to {framework === 'csf' ? 'NIST CSF 2.0' : 'CIS Controls v8'}
      </Link>
      {state.status === 'loading' ? <p className="muted">Loading {code}…</p> : null}
      {state.status === 'error' ? <p className="banner">{state.error.message}</p> : null}
      {state.status === 'ready' ? <Detail control={state.control} /> : null}
    </div>
  )
}

function Detail({ control }: { control: LibraryControl }) {
  const pastDue = control.reviewDue < localToday()
  return (
    <article className="detail">
      <p className="control-code">{control.code}</p>
      <h2>{control.title}</h2>
      <p className="lead">{control.summary}</p>
      <dl className="facts">
        <div>
          <dt>Status</dt>
          <dd>
            <span className={`status status-${control.status}`}>{statusLabel(control.status)}</span>
          </dd>
        </div>
        <div>
          <dt>Owner</dt>
          <dd>{control.owner}</dd>
        </div>
        <div>
          <dt>Review due</dt>
          <dd className={pastDue ? 'past' : undefined}>
            {formatDate(control.reviewDue)}
            {pastDue ? ' · past due' : ''}
          </dd>
        </div>
      </dl>
      <h3>CSF to CIS mappings</h3>
      <ul className="mapping-list">
        {control.mappings.map((mapping) => (
          <li key={`${mapping.csfCode}-${mapping.cisCode}`} className="mapping">
            <div className="pair">
              <div>
                <p className="pair-kicker">NIST CSF 2.0 · {mapping.functionName}</p>
                <p className="pair-code">{mapping.csfCode}</p>
                <p>{mapping.csfTitle}</p>
                <p className="muted">
                  {mapping.categoryCode} {mapping.categoryName}
                </p>
              </div>
              <div>
                <p className="pair-kicker">CIS Controls v8 · Control {mapping.cisControlNumber}</p>
                <p className="pair-code">{mapping.cisCode}</p>
                <p>{mapping.cisTitle}</p>
                <p className="muted">{mapping.cisControlTitle}</p>
              </div>
            </div>
            <p className="note">{mapping.note}</p>
          </li>
        ))}
      </ul>
    </article>
  )
}

function localToday(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}
