import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import {
  createAssessment,
  createEvidence,
  deleteAssessment,
  deleteEvidence,
  loadControl,
  updateAssessment,
  updateEvidence,
} from '../api/controls.ts'
import type { ApiError } from '../api/client.ts'
import {
  ASSESSMENT_RESULTS,
  EVIDENCE_TYPES,
  assessmentResultLabel,
  localTodayIso,
  statusLabel,
  type Assessment,
  type AssessmentResult,
  type ControlDetail,
  type Evidence,
} from '../../shared/models.ts'
import { formatDate } from './ControlListPage.tsx'

type PageState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; control: ControlDetail }

export function ControlDetailPage() {
  const { code } = useParams()
  const [params] = useSearchParams()
  const framework = params.get('framework') === 'cis' ? 'cis' : 'csf'
  const [state, setState] = useState<PageState>({ status: 'loading' })
  const [notice, setNotice] = useState<string | null>(null)

  async function refresh(signal?: AbortSignal) {
    if (!code) return
    const result = await loadControl(code, signal)
    if (result.status === 'aborted') return
    if (result.status === 'error') {
      setState({ status: 'error', error: result.error })
      return
    }
    setState({ status: 'ready', control: result.data })
  }

  useEffect(() => {
    if (!code) return
    const controller = new AbortController()
    setState({ status: 'loading' })
    void refresh(controller.signal)
    return () => controller.abort()
  }, [code])

  if (!code) return <p className="banner">This control link is missing a code.</p>

  return (
    <div className="stack">
      <Link className="back" to={`/controls?framework=${framework}`}>
        Back to {framework === 'csf' ? 'NIST CSF 2.0' : 'CIS Controls v8'}
      </Link>
      {notice ? <p className="notice">{notice}</p> : null}
      {state.status === 'loading' ? <p className="muted">Loading {code}…</p> : null}
      {state.status === 'error' ? <p className="banner">{state.error.message}</p> : null}
      {state.status === 'ready' ? (
        <Detail
          control={state.control}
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
  control,
  onChanged,
}: {
  control: ControlDetail
  onChanged: (message: string) => Promise<void>
}) {
  return (
    <article className="detail">
      <p className="control-code">{control.code}</p>
      <h2>
        {control.title}
        {control.stale ? <span className="stale-flag">Stale</span> : null}
      </h2>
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
          <dd className={control.stale ? 'past' : undefined}>
            {formatDate(control.reviewDue)}
            {control.stale ? ' · past due' : ''}
          </dd>
        </div>
      </dl>

      <AssessmentsPanel controlCode={control.code} assessments={control.assessments} onChanged={onChanged} />
      <EvidencePanel controlCode={control.code} evidence={control.evidence} onChanged={onChanged} />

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

function AssessmentsPanel({
  controlCode,
  assessments,
  onChanged,
}: {
  controlCode: string
  assessments: Assessment[]
  onChanged: (message: string) => Promise<void>
}) {
  const [editing, setEditing] = useState<Assessment | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    const result = await createAssessment(controlCode, {
      result: String(form.get('result') ?? ''),
      assessor: String(form.get('assessor') ?? ''),
      assessedOn: String(form.get('assessedOn') ?? ''),
    })
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    event.currentTarget.reset()
    await onChanged('Assessment saved.')
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    const result = await updateAssessment(editing.id, {
      result: String(form.get('result') ?? ''),
      assessor: String(form.get('assessor') ?? ''),
      assessedOn: String(form.get('assessedOn') ?? ''),
    })
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    setEditing(null)
    await onChanged('Assessment updated.')
  }

  async function handleDelete(id: number) {
    setBusy(true)
    setError(null)
    const result = await deleteAssessment(id)
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    if (editing?.id === id) setEditing(null)
    await onChanged('Assessment deleted.')
  }

  return (
    <section className="panel">
      <h3>Assessments</h3>
      {error ? <p className="banner">{error}</p> : null}
      {assessments.length === 0 ? <p className="muted">No assessments recorded yet.</p> : null}
      <ul className="record-list">
        {assessments.map((assessment) => (
          <li key={assessment.id} className="record">
            <div>
              <p className="record-title">{assessmentResultLabel(assessment.result)}</p>
              <p className="muted">
                {assessment.assessor} · {formatDate(assessment.assessedOn)}
              </p>
            </div>
            <div className="record-actions">
              <button type="button" onClick={() => setEditing(assessment)} disabled={busy}>
                Edit
              </button>
              <button type="button" className="danger" onClick={() => void handleDelete(assessment.id)} disabled={busy}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>

      <form className="record-form" onSubmit={(event) => void (editing ? handleUpdate(event) : handleCreate(event))}>
        <h4>{editing ? `Edit assessment #${editing.id}` : 'Add assessment'}</h4>
        <label>
          Result
          <select name="result" defaultValue={editing?.result ?? 'pass'} key={`result-${editing?.id ?? 'new'}`} required>
            {ASSESSMENT_RESULTS.map((result) => (
              <option key={result} value={result}>
                {assessmentResultLabel(result as AssessmentResult)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Assessor
          <input name="assessor" defaultValue={editing?.assessor ?? ''} key={`assessor-${editing?.id ?? 'new'}`} required />
        </label>
        <label>
          Date
          <input
            name="assessedOn"
            type="date"
            defaultValue={editing?.assessedOn ?? localTodayIso()}
            key={`assessedOn-${editing?.id ?? 'new'}`}
            required
          />
        </label>
        <div className="form-actions">
          <button type="submit" disabled={busy}>
            {editing ? 'Update assessment' : 'Save assessment'}
          </button>
          {editing ? (
            <button type="button" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </button>
          ) : null}
        </div>
      </form>
    </section>
  )
}

function EvidencePanel({
  controlCode,
  evidence,
  onChanged,
}: {
  controlCode: string
  evidence: Evidence[]
  onChanged: (message: string) => Promise<void>
}) {
  const [editing, setEditing] = useState<Evidence | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    const result = await createEvidence(controlCode, {
      label: String(form.get('label') ?? ''),
      type: String(form.get('type') ?? ''),
      reference: String(form.get('reference') ?? ''),
      collectedOn: String(form.get('collectedOn') ?? ''),
    })
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    event.currentTarget.reset()
    await onChanged('Evidence saved.')
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    const result = await updateEvidence(editing.id, {
      label: String(form.get('label') ?? ''),
      type: String(form.get('type') ?? ''),
      reference: String(form.get('reference') ?? ''),
      collectedOn: String(form.get('collectedOn') ?? ''),
    })
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    setEditing(null)
    await onChanged('Evidence updated.')
  }

  async function handleDelete(id: number) {
    setBusy(true)
    setError(null)
    const result = await deleteEvidence(id)
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    if (editing?.id === id) setEditing(null)
    await onChanged('Evidence deleted.')
  }

  return (
    <section className="panel">
      <h3>Evidence</h3>
      {error ? <p className="banner">{error}</p> : null}
      {evidence.length === 0 ? <p className="muted">No evidence recorded yet.</p> : null}
      <ul className="record-list">
        {evidence.map((item) => (
          <li key={item.id} className="record">
            <div>
              <p className="record-title">
                {item.label} <span className="chip">{item.type}</span>
              </p>
              <p className="mono">{item.reference}</p>
              <p className="muted">Collected {formatDate(item.collectedOn)}</p>
            </div>
            <div className="record-actions">
              <button type="button" onClick={() => setEditing(item)} disabled={busy}>
                Edit
              </button>
              <button type="button" className="danger" onClick={() => void handleDelete(item.id)} disabled={busy}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>

      <form className="record-form" onSubmit={(event) => void (editing ? handleUpdate(event) : handleCreate(event))}>
        <h4>{editing ? `Edit evidence #${editing.id}` : 'Add evidence'}</h4>
        <label>
          Label
          <input name="label" defaultValue={editing?.label ?? ''} key={`label-${editing?.id ?? 'new'}`} required />
        </label>
        <label>
          Type
          <select name="type" defaultValue={editing?.type ?? 'file'} key={`type-${editing?.id ?? 'new'}`} required>
            {EVIDENCE_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reference
          <input
            name="reference"
            defaultValue={editing?.reference ?? ''}
            key={`reference-${editing?.id ?? 'new'}`}
            placeholder="file path or URL"
            required
          />
        </label>
        <label>
          Collected on
          <input
            name="collectedOn"
            type="date"
            defaultValue={editing?.collectedOn ?? localTodayIso()}
            key={`collectedOn-${editing?.id ?? 'new'}`}
            required
          />
        </label>
        <div className="form-actions">
          <button type="submit" disabled={busy}>
            {editing ? 'Update evidence' : 'Save evidence'}
          </button>
          {editing ? (
            <button type="button" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </button>
          ) : null}
        </div>
      </form>
    </section>
  )
}
