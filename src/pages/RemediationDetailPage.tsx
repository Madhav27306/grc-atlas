import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import type { ApiError } from '../api/client.ts'
import { changeRemediationStatus, loadRemediation } from '../api/remediations.ts'
import {
  REMEDIATION_STATUSES,
  assessmentResultLabel,
  localTodayIso,
  remediationSeverityLabel,
  remediationStatusLabel,
  type RemediationItem,
  type RemediationStatus,
} from '../../shared/models.ts'
import { formatDate } from './ControlListPage.tsx'

type PageState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; item: RemediationItem }

export function RemediationDetailPage() {
  const { code } = useParams()
  const [state, setState] = useState<PageState>({ status: 'loading' })
  const [notice, setNotice] = useState<string | null>(null)

  async function refresh(signal?: AbortSignal) {
    if (!code) return
    const result = await loadRemediation(code, signal)
    if (result.status === 'aborted') return
    if (result.status === 'error') {
      setState({ status: 'error', error: result.error })
      return
    }
    setState({ status: 'ready', item: result.data })
  }

  useEffect(() => {
    if (!code) return
    const controller = new AbortController()
    setState({ status: 'loading' })
    void refresh(controller.signal)
    return () => controller.abort()
  }, [code])

  if (!code) return <p className="banner">This remediation link is missing a code.</p>

  return (
    <div className="stack">
      <Link className="back" to="/remediations">
        Back to remediations
      </Link>
      {notice ? <p className="notice">{notice}</p> : null}
      {state.status === 'loading' ? <p className="muted">Loading {code}…</p> : null}
      {state.status === 'error' ? <p className="banner">{state.error.message}</p> : null}
      {state.status === 'ready' ? (
        <Detail
          item={state.item}
          onChanged={async (message) => {
            setNotice(message)
            await refresh()
          }}
        />
      ) : null}
    </div>
  )
}

function Detail({
  item,
  onChanged,
}: {
  item: RemediationItem
  onChanged: (message: string) => Promise<void>
}) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    const result = await changeRemediationStatus(item.code, {
      status: String(form.get('status') ?? ''),
      changedBy: String(form.get('changedBy') ?? ''),
      changedOn: String(form.get('changedOn') ?? ''),
      note: String(form.get('note') ?? ''),
    })
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    if (result.status !== 'success') return
    event.currentTarget.reset()
    await onChanged(`Status updated to ${remediationStatusLabel(result.data.status)}.`)
  }

  return (
    <article className="detail">
      <p className="control-code">{item.code}</p>
      <h2>
        {item.title}
        {item.overdue ? <span className="stale-flag">Overdue</span> : null}
      </h2>
      <p className="lead">{item.summary}</p>
      <dl className="facts facts-four">
        <div>
          <dt>Status</dt>
          <dd>
            <span className={`status status-remediation-${item.status}`}>{remediationStatusLabel(item.status)}</span>
          </dd>
        </div>
        <div>
          <dt>Severity</dt>
          <dd>
            <span className={`severity severity-${item.severity}`}>{remediationSeverityLabel(item.severity)}</span>
          </dd>
        </div>
        <div>
          <dt>Owner</dt>
          <dd>{item.owner}</dd>
        </div>
        <div>
          <dt>Due date</dt>
          <dd className={item.overdue ? 'past' : undefined}>
            {formatDate(item.dueDate)}
            {item.overdue ? ' · overdue' : ''}
          </dd>
        </div>
      </dl>

      <p className="muted">
        Linked control:{' '}
        <Link to={`/controls/${item.controlCode}`}>
          {item.controlCode} · {item.controlTitle}
        </Link>
      </p>
      {item.assessmentId !== null && item.assessmentResult && item.assessmentDate ? (
        <p className="muted">
          Source assessment: {assessmentResultLabel(item.assessmentResult)} on {formatDate(item.assessmentDate)} (#{item.assessmentId})
        </p>
      ) : (
        <p className="muted">No linked assessment finding.</p>
      )}

      <section className="panel">
        <h3>Status history</h3>
        <ol className="history-list">
          {item.history.map((change) => (
            <li key={change.id} className="history-item">
              <p className="record-title">
                {change.fromStatus ? remediationStatusLabel(change.fromStatus) : 'Created'} →{' '}
                {remediationStatusLabel(change.toStatus)}
              </p>
              <p className="muted">
                {change.changedBy} · {formatDate(change.changedOn)}
              </p>
              {change.note ? <p className="note-body">{change.note}</p> : null}
            </li>
          ))}
        </ol>

        <form className="record-form" onSubmit={(event) => void handleStatus(event)}>
          <h4>Record status change</h4>
          {error ? <p className="banner full">{error}</p> : null}
          <label>
            New status
            <select name="status" defaultValue={nextStatus(item.status)} required>
              {REMEDIATION_STATUSES.filter((status) => status !== item.status).map((status) => (
                <option key={status} value={status}>
                  {remediationStatusLabel(status)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Changed by
            <input name="changedBy" required />
          </label>
          <label>
            Changed on
            <input name="changedOn" type="date" defaultValue={localTodayIso()} required />
          </label>
          <label className="full">
            Note
            <input name="note" placeholder="Why the status changed" />
          </label>
          <div className="form-actions">
            <button type="submit" disabled={busy}>
              Save status change
            </button>
          </div>
        </form>
      </section>
    </article>
  )
}

function nextStatus(current: RemediationStatus): RemediationStatus {
  if (current === 'open') return 'in_progress'
  if (current === 'in_progress') return 'resolved'
  if (current === 'blocked') return 'in_progress'
  if (current === 'resolved') return 'open'
  return 'open'
}
