import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import type { ApiError } from '../api/client.ts'
import {
  createDueDiligenceNote,
  createVendorReview,
  deleteDueDiligenceNote,
  deleteVendorReview,
  loadVendor,
  updateDueDiligenceNote,
} from '../api/vendors.ts'
import {
  localTodayIso,
  riskTierLabel,
  scoreVendorAnswers,
  vendorStatusLabel,
  type DueDiligenceNote,
  type QuestionnaireQuestion,
  type VendorDetail,
  type VendorReview,
} from '../../shared/models.ts'
import { formatDate } from './ControlListPage.tsx'

type PageState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; vendor: VendorDetail }

export function VendorDetailPage() {
  const { code } = useParams()
  const [state, setState] = useState<PageState>({ status: 'loading' })
  const [notice, setNotice] = useState<string | null>(null)

  async function refresh(signal?: AbortSignal) {
    if (!code) return
    const result = await loadVendor(code, signal)
    if (result.status === 'aborted') return
    if (result.status === 'error') {
      setState({ status: 'error', error: result.error })
      return
    }
    setState({ status: 'ready', vendor: result.data })
  }

  useEffect(() => {
    if (!code) return
    const controller = new AbortController()
    setState({ status: 'loading' })
    void refresh(controller.signal)
    return () => controller.abort()
  }, [code])

  if (!code) return <p className="banner">This vendor link is missing a code.</p>

  return (
    <div className="stack">
      <Link className="back" to="/vendors">
        Back to vendors
      </Link>
      {notice ? <p className="notice">{notice}</p> : null}
      {state.status === 'loading' ? <p className="muted">Loading {code}…</p> : null}
      {state.status === 'error' ? <p className="banner">{state.error.message}</p> : null}
      {state.status === 'ready' ? (
        <VendorDetail
          vendor={state.vendor}
          onChanged={async (message) => {
            setNotice(message)
            await refresh()
          }}
        />
      ) : null}
    </div>
  )
}

function VendorDetail({
  vendor,
  onChanged,
}: {
  vendor: VendorDetail
  onChanged: (message: string) => Promise<void>
}) {
  return (
    <article className="detail">
      <p className="control-code">{vendor.code}</p>
      <h2>
        {vendor.name}
        {vendor.renewalOverdue ? <span className="stale-flag">Renewal due</span> : null}
      </h2>
      <p className="lead">{vendor.service}</p>
      <dl className="facts facts-four">
        <div>
          <dt>Status</dt>
          <dd>
            <span className={`status status-vendor-${vendor.status}`}>{vendorStatusLabel(vendor.status)}</span>
          </dd>
        </div>
        <div>
          <dt>Owner</dt>
          <dd>{vendor.owner}</dd>
        </div>
        <div>
          <dt>Renewal due</dt>
          <dd className={vendor.renewalOverdue ? 'past' : undefined}>
            {formatDate(vendor.renewalDue)}
            {vendor.renewalOverdue ? ' · overdue' : ''}
          </dd>
        </div>
        <div>
          <dt>Latest tier</dt>
          <dd>
            {vendor.latestTier ? (
              <span className={`tier tier-${vendor.latestTier}`}>
                {riskTierLabel(vendor.latestTier)}
                {vendor.latestScore !== null ? ` · ${vendor.latestScore}` : ''}
              </span>
            ) : (
              'Unreviewed'
            )}
          </dd>
        </div>
      </dl>
      {vendor.website ? (
        <p className="muted">
          Website: <span className="mono">{vendor.website}</span>
        </p>
      ) : null}

      <ReviewPanel vendor={vendor} onChanged={onChanged} />
      <NotesPanel vendorCode={vendor.code} notes={vendor.notes} onChanged={onChanged} />
    </article>
  )
}

function ReviewPanel({
  vendor,
  onChanged,
}: {
  vendor: VendorDetail
  onChanged: (message: string) => Promise<void>
}) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<{ score: number; tier: string } | null>(null)

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const answers = vendor.questionnaire.map((question) => ({
      questionCode: question.code,
      rating: Number(form.get(`rating-${question.code}`)),
    }))
    setBusy(true)
    setError(null)
    const result = await createVendorReview(vendor.code, {
      reviewer: String(form.get('reviewer') ?? ''),
      reviewedOn: String(form.get('reviewedOn') ?? ''),
      summary: String(form.get('summary') ?? ''),
      answers,
    })
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    if (result.status !== 'success') return
    event.currentTarget.reset()
    setPreview(null)
    await onChanged(`Review saved at ${result.data.score} (${riskTierLabel(result.data.tier)}).`)
  }

  async function handleDelete(id: number) {
    setBusy(true)
    setError(null)
    const result = await deleteVendorReview(id)
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    await onChanged('Review deleted.')
  }

  function updatePreview(form: HTMLFormElement) {
    const answerRows = vendor.questionnaire.map((question) => ({
      rating: Number((form.elements.namedItem(`rating-${question.code}`) as HTMLSelectElement | null)?.value ?? 0),
      weight: question.weight,
    }))
    try {
      const scored = scoreVendorAnswers(answerRows)
      setPreview({ score: scored.score, tier: riskTierLabel(scored.tier) })
    } catch {
      setPreview(null)
    }
  }

  return (
    <section className="panel">
      <h3>Security questionnaire reviews</h3>
      <p className="muted">
        Ratings are 0–5. Weighted score uses question weights; tiers are low (≥80), medium (≥50), and high (below 50).
      </p>
      {error ? <p className="banner">{error}</p> : null}
      {vendor.reviews.length === 0 ? <p className="muted">No reviews recorded yet.</p> : null}
      <ul className="record-list">
        {vendor.reviews.map((review) => (
          <li key={review.id} className="record review-record">
            <div>
              <p className="record-title">
                <span className={`tier tier-${review.tier}`}>{riskTierLabel(review.tier)}</span>
                <span> Score {review.score}</span>
              </p>
              <p className="muted">
                {review.reviewer} · {formatDate(review.reviewedOn)}
              </p>
              {review.summary ? <p className="note-body">{review.summary}</p> : null}
              <AnswerTable review={review} />
            </div>
            <div className="record-actions">
              <button type="button" className="danger" onClick={() => void handleDelete(review.id)} disabled={busy}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>

      <form
        className="record-form review-form"
        onSubmit={(event) => void handleCreate(event)}
        onChange={(event) => updatePreview(event.currentTarget)}
      >
        <h4>New questionnaire review</h4>
        <label>
          Reviewer
          <input name="reviewer" required />
        </label>
        <label>
          Reviewed on
          <input name="reviewedOn" type="date" defaultValue={localTodayIso()} required />
        </label>
        <label className="full">
          Summary
          <input name="summary" placeholder="Optional diligence summary" />
        </label>
        {vendor.questionnaire.map((question) => (
          <QuestionField key={question.code} question={question} />
        ))}
        <div className="form-actions">
          <button type="submit" disabled={busy}>
            Save review
          </button>
          {preview ? (
            <span className="muted">
              Live score {preview.score} · {preview.tier}
            </span>
          ) : null}
        </div>
      </form>
    </section>
  )
}

function QuestionField({ question }: { question: QuestionnaireQuestion }) {
  return (
    <label className="full question-field">
      <span>
        {question.code} · {question.category} · weight {question.weight}
      </span>
      <span className="question-prompt">{question.prompt}</span>
      <select name={`rating-${question.code}`} defaultValue="3" required>
        {[0, 1, 2, 3, 4, 5].map((rating) => (
          <option key={rating} value={rating}>
            {rating}
          </option>
        ))}
      </select>
    </label>
  )
}

function AnswerTable({ review }: { review: VendorReview }) {
  return (
    <table className="answer-table">
      <thead>
        <tr>
          <th>Question</th>
          <th>Weight</th>
          <th>Rating</th>
        </tr>
      </thead>
      <tbody>
        {review.answers.map((answer) => (
          <tr key={answer.questionCode}>
            <td>
              <span className="mono">{answer.questionCode}</span> {answer.prompt}
            </td>
            <td>{answer.weight}</td>
            <td>{answer.rating}/5</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function NotesPanel({
  vendorCode,
  notes,
  onChanged,
}: {
  vendorCode: string
  notes: DueDiligenceNote[]
  onChanged: (message: string) => Promise<void>
}) {
  const [editing, setEditing] = useState<DueDiligenceNote | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    const result = await createDueDiligenceNote(vendorCode, {
      author: String(form.get('author') ?? ''),
      notedOn: String(form.get('notedOn') ?? ''),
      body: String(form.get('body') ?? ''),
    })
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    event.currentTarget.reset()
    await onChanged('Due-diligence note saved.')
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    const result = await updateDueDiligenceNote(editing.id, {
      author: String(form.get('author') ?? ''),
      notedOn: String(form.get('notedOn') ?? ''),
      body: String(form.get('body') ?? ''),
    })
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    setEditing(null)
    await onChanged('Due-diligence note updated.')
  }

  async function handleDelete(id: number) {
    setBusy(true)
    setError(null)
    const result = await deleteDueDiligenceNote(id)
    setBusy(false)
    if (result.status === 'error') {
      setError(result.error.message)
      return
    }
    if (editing?.id === id) setEditing(null)
    await onChanged('Due-diligence note deleted.')
  }

  return (
    <section className="panel">
      <h3>Due-diligence notes</h3>
      {error ? <p className="banner">{error}</p> : null}
      {notes.length === 0 ? <p className="muted">No diligence notes yet.</p> : null}
      <ul className="record-list">
        {notes.map((note) => (
          <li key={note.id} className="record">
            <div>
              <p className="record-title">{note.author}</p>
              <p className="muted">{formatDate(note.notedOn)}</p>
              <p className="note-body">{note.body}</p>
            </div>
            <div className="record-actions">
              <button type="button" onClick={() => setEditing(note)} disabled={busy}>
                Edit
              </button>
              <button type="button" className="danger" onClick={() => void handleDelete(note.id)} disabled={busy}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>

      <form className="record-form" onSubmit={(event) => void (editing ? handleUpdate(event) : handleCreate(event))}>
        <h4>{editing ? `Edit note #${editing.id}` : 'Add diligence note'}</h4>
        <label>
          Author
          <input name="author" defaultValue={editing?.author ?? ''} key={`author-${editing?.id ?? 'new'}`} required />
        </label>
        <label>
          Date
          <input
            name="notedOn"
            type="date"
            defaultValue={editing?.notedOn ?? localTodayIso()}
            key={`notedOn-${editing?.id ?? 'new'}`}
            required
          />
        </label>
        <label className="full">
          Note
          <textarea name="body" rows={3} defaultValue={editing?.body ?? ''} key={`body-${editing?.id ?? 'new'}`} required />
        </label>
        <div className="form-actions">
          <button type="submit" disabled={busy}>
            {editing ? 'Update note' : 'Save note'}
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
