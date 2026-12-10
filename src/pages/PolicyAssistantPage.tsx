import { useEffect, useState, type FormEvent } from 'react'
import type { ApiError } from '../api/client.ts'
import { draftPolicy, loadPolicies, reviewPolicy } from '../api/policies.ts'
import {
  localTodayIso,
  policySourceLabel,
  policyStatusLabel,
  type PolicyDraft,
  type PolicyListResult,
} from '../../shared/models.ts'
import { formatDate } from './ControlListPage.tsx'

type PageState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; data: PolicyListResult }

export function PolicyAssistantPage() {
  const [state, setState] = useState<PageState>({ status: 'loading' })
  const [notice, setNotice] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)

  async function refresh(signal?: AbortSignal) {
    const result = await loadPolicies(signal)
    if (result.status === 'aborted') return
    if (result.status === 'error') {
      setState({ status: 'error', error: result.error })
      return
    }
    setState({ status: 'ready', data: result.data })
    if (selectedId === null && result.data.policies[0]) {
      setSelectedId(result.data.policies[0].id)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    void refresh(controller.signal)
    return () => controller.abort()
  }, [])

  const selected =
    state.status === 'ready' ? state.data.policies.find((policy) => policy.id === selectedId) ?? null : null

  return (
    <div className="stack">
      <p className="lead">
        Draft cybersecurity policies with Gemini when <code>GEMINI_API_KEY</code> is set, or with the local fallback
        template. Every AI result stays a draft until a named human approves or rejects it.
      </p>
      {notice ? <p className="notice">{notice}</p> : null}
      {state.status === 'loading' ? <p className="muted">Loading policy drafts…</p> : null}
      {state.status === 'error' ? <p className="banner">{state.error.message}</p> : null}
      {state.status === 'ready' ? (
        <>
          <p className="stats">
            <strong>{state.data.stats.total}</strong> policies
            <span aria-hidden="true"> · </span>
            <strong>{state.data.stats.draft}</strong> drafts awaiting approval
            <span aria-hidden="true"> · </span>
            <strong>{state.data.stats.approved}</strong> approved
            <span aria-hidden="true"> · </span>
            <strong>{state.data.stats.rejected}</strong> rejected
          </p>
          <div className="policy-layout">
            <DraftForm
              onCreated={async (policy) => {
                setNotice(`Draft saved from ${policySourceLabel(policy.source)}. Human approval still required.`)
                setSelectedId(policy.id)
                await refresh()
              }}
            />
            <PolicyList
              policies={state.data.policies}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
          </div>
          {selected ? (
            <PolicyDetail
              policy={selected}
              onChanged={async (message) => {
                setNotice(message)
                await refresh()
              }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  )
}

function DraftForm({ onCreated }: { onCreated: (policy: PolicyDraft) => Promise<void> }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const controlCodes = String(form.get('controlCodes') ?? '')
      .split(/[\s,]+/)
      .map((code) => code.trim())
      .filter(Boolean)
    setBusy(true)
    setError(null)
    const result = await draftPolicy({
      topic: String(form.get('topic') ?? ''),
      audience: String(form.get('audience') ?? ''),
      createdBy: String(form.get('createdBy') ?? ''),
      controlCodes,
    })
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    if (result.status !== 'success') return
    event.currentTarget.reset()
    await onCreated(result.data)
  }

  return (
    <section className="panel">
      <h2>New draft</h2>
      <p className="muted">The assistant can only create drafts. Approval is a separate human step.</p>
      {error ? <p className="banner">{error}</p> : null}
      <form className="record-form" onSubmit={(event) => void handleSubmit(event)}>
        <label>
          Topic
          <input name="topic" placeholder="Access Control" required />
        </label>
        <label>
          Created by
          <input name="createdBy" required />
        </label>
        <label className="full">
          Audience
          <input name="audience" placeholder="All workforce members and contractors" />
        </label>
        <label className="full">
          Linked controls
          <input name="controlCodes" placeholder="CTL-007, CTL-008" />
        </label>
        <div className="form-actions">
          <button type="submit" disabled={busy}>
            {busy ? 'Drafting…' : 'Draft policy'}
          </button>
        </div>
      </form>
    </section>
  )
}

function PolicyList({
  policies,
  selectedId,
  onSelect,
}: {
  policies: PolicyDraft[]
  selectedId: number | null
  onSelect: (id: number) => void
}) {
  return (
    <section className="panel">
      <h2>Library</h2>
      <ul className="record-list">
        {policies.map((policy) => (
          <li key={policy.id}>
            <button
              type="button"
              className={`policy-row${selectedId === policy.id ? ' policy-row-active' : ''}${policy.requiresHumanApproval ? ' stale-row' : ''}`}
              onClick={() => onSelect(policy.id)}
            >
              <span className="control-main">
                <span className="control-title">
                  {policy.title}
                  {policy.requiresHumanApproval ? <span className="stale-flag">Needs approval</span> : null}
                </span>
                <span className="muted">
                  {policySourceLabel(policy.source)} · {formatDate(policy.createdOn)}
                </span>
              </span>
              <span className={`status status-policy-${policy.status}`}>{policyStatusLabel(policy.status)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function PolicyDetail({
  policy,
  onChanged,
}: {
  policy: PolicyDraft
  onChanged: (message: string) => Promise<void>
}) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submitReview(decision: 'approve' | 'reject', form: HTMLFormElement) {
    const data = new FormData(form)
    setBusy(true)
    setError(null)
    const result = await reviewPolicy(policy.id, {
      decision,
      reviewedBy: String(data.get('reviewedBy') ?? ''),
      reviewedOn: String(data.get('reviewedOn') ?? localTodayIso()),
      note: String(data.get('note') ?? ''),
    })
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    if (result.status !== 'success') return
    await onChanged(
      decision === 'approve'
        ? `Policy #${policy.id} approved by ${result.data.reviewedBy}.`
        : `Policy #${policy.id} rejected by ${result.data.reviewedBy}.`,
    )
  }

  return (
    <article className="detail panel">
      <p className="control-code">POL-{policy.id}</p>
      <h2>
        {policy.title}
        {policy.requiresHumanApproval ? <span className="stale-flag">Draft only</span> : null}
      </h2>
      <dl className="facts facts-four">
        <div>
          <dt>Status</dt>
          <dd>
            <span className={`status status-policy-${policy.status}`}>{policyStatusLabel(policy.status)}</span>
          </dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd>
            {policySourceLabel(policy.source)}
            {policy.model ? ` · ${policy.model}` : ''}
          </dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>
            {policy.createdBy} · {formatDate(policy.createdOn)}
          </dd>
        </div>
        <div>
          <dt>Review</dt>
          <dd>
            {policy.reviewedBy && policy.reviewedOn
              ? `${policy.reviewedBy} · ${formatDate(policy.reviewedOn)}`
              : 'Pending human approval'}
          </dd>
        </div>
      </dl>
      {policy.controls.length > 0 ? (
        <p className="muted">
          Linked controls:{' '}
          {policy.controls.map((control) => `${control.code} (${control.title})`).join(' · ')}
        </p>
      ) : null}
      {policy.reviewNote ? <p className="note-body">Review note: {policy.reviewNote}</p> : null}
      <pre className="policy-body">{policy.body}</pre>

      {policy.requiresHumanApproval ? (
        <form
          className="record-form"
          onSubmit={(event) => {
            event.preventDefault()
            void submitReview('approve', event.currentTarget)
          }}
        >
          <h3>Human approval</h3>
          <p className="muted full">AI output cannot publish itself. Enter a reviewer to approve or reject.</p>
          {error ? <p className="banner full">{error}</p> : null}
          <label>
            Reviewed by
            <input name="reviewedBy" required />
          </label>
          <label>
            Reviewed on
            <input name="reviewedOn" type="date" defaultValue={localTodayIso()} required />
          </label>
          <label className="full">
            Note
            <input name="note" placeholder="Optional review note" />
          </label>
          <div className="form-actions">
            <button type="submit" disabled={busy}>
              Approve draft
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={(event) => {
                const form = event.currentTarget.form
                if (!form) return
                if (!form.reportValidity()) return
                void submitReview('reject', form)
              }}
            >
              Reject draft
            </button>
          </div>
        </form>
      ) : null}
    </article>
  )
}
