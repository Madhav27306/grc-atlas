import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { loadControls } from '../api/controls.ts'
import type { ApiError } from '../api/client.ts'
import { groupControls, statusLabel, type ControlListResult, type FrameworkId, type LibraryControl } from '../../shared/models.ts'

type PageState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; data: ControlListResult }

export function ControlListPage() {
  const [params] = useSearchParams()
  const framework = params.get('framework') === 'cis' ? 'cis' : 'csf'
  const [state, setState] = useState<PageState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    void loadControls(framework, controller.signal).then((result) => {
      if (result.status === 'aborted') return
      if (result.status === 'error') {
        setState({ status: 'error', error: result.error })
        return
      }
      setState({ status: 'ready', data: result.data })
    })
    return () => controller.abort()
  }, [framework])

  return (
    <div className="stack">
      <FrameworkSwitch framework={framework} base="/controls" />
      {state.status === 'loading' ? <p className="muted">Loading the control library…</p> : null}
      {state.status === 'error' ? <p className="banner">{state.error.message}</p> : null}
      {state.status === 'ready' ? <ControlLibrary framework={framework} data={state.data} /> : null}
    </div>
  )
}

function ControlLibrary({ framework, data }: { framework: FrameworkId; data: ControlListResult }) {
  const groups = groupControls(framework, data.controls)
  const { stats } = data
  return (
    <>
      <p className="stats">
        <strong>{stats.controls}</strong> library controls
        <span aria-hidden="true"> · </span>
        <strong>{stats.mappings}</strong> mappings
        <span aria-hidden="true"> · </span>
        NIST CSF 2.0 <strong>{stats.csfSubcategories}</strong> subcategories
        <span aria-hidden="true"> · </span>
        CIS v8 <strong>{stats.cisSafeguards}</strong> safeguards
      </p>
      {groups.map((group) => (
        <section key={group.id} className="group" aria-labelledby={`group-${framework}-${group.id}`}>
          <h2 id={`group-${framework}-${group.id}`}>{group.label}</h2>
          <ul className="control-list">
            {group.controls.map((control) => (
              <li key={`${group.id}-${control.code}`}>
                <ControlRow control={control} framework={framework} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

function ControlRow({ control, framework }: { control: LibraryControl; framework: FrameworkId }) {
  const pastDue = control.reviewDue < localToday()
  return (
    <Link className="control-row" to={`/controls/${control.code}?framework=${framework}`}>
      <span className="control-code">{control.code}</span>
      <span className="control-main">
        <span className="control-title">{control.title}</span>
        <span className="chips">
          {control.mappings.map((mapping) => (
            <span key={`${mapping.csfCode}-${mapping.cisCode}`} className="chip">
              {mapping.csfCode} ↔ {mapping.cisCode}
            </span>
          ))}
        </span>
      </span>
      <span className={`status status-${control.status}`}>{statusLabel(control.status)}</span>
      <span className="meta">
        <span>{control.owner}</span>
        <span className={pastDue ? 'due past' : 'due'}>
          Review {formatDate(control.reviewDue)}
          {pastDue ? ' · past due' : ''}
        </span>
      </span>
    </Link>
  )
}

export function FrameworkSwitch({ framework, base }: { framework: FrameworkId; base: '/controls' | '/catalog' }) {
  return (
    <div className="switch" role="group" aria-label="Framework">
      <Link to={`${base}?framework=csf`} aria-current={framework === 'csf' ? 'page' : undefined}>
        NIST CSF 2.0
      </Link>
      <Link to={`${base}?framework=cis`} aria-current={framework === 'cis' ? 'page' : undefined}>
        CIS Controls v8
      </Link>
    </div>
  )
}

export function formatDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  if (!year || !month || !day) return iso
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function localToday(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}
