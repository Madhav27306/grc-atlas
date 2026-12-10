import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { loadCisCatalog, loadCsfCatalog } from '../api/controls.ts'
import type { ApiError } from '../api/client.ts'
import type { CisCatalog, CsfCatalog } from '../../shared/models.ts'
import { FrameworkSwitch } from './ControlListPage.tsx'

type PageState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'csf'; catalog: CsfCatalog }
  | { status: 'cis'; catalog: CisCatalog }

export function CatalogPage() {
  const [params] = useSearchParams()
  const framework = params.get('framework') === 'cis' ? 'cis' : 'csf'
  const [state, setState] = useState<PageState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    if (framework === 'csf') {
      void loadCsfCatalog(controller.signal).then((result) => {
        if (result.status === 'aborted') return
        if (result.status === 'error') {
          setState({ status: 'error', error: result.error })
          return
        }
        setState({ status: 'csf', catalog: result.data })
      })
    } else {
      void loadCisCatalog(controller.signal).then((result) => {
        if (result.status === 'aborted') return
        if (result.status === 'error') {
          setState({ status: 'error', error: result.error })
          return
        }
        setState({ status: 'cis', catalog: result.data })
      })
    }
    return () => controller.abort()
  }, [framework])

  return (
    <div className="stack">
      <FrameworkSwitch framework={framework} base="/catalog" />
      <p className="muted">
        Short titles from the public CSF 2.0 core and CIS Controls v8. CIS descriptions are not stored; each
        safeguard shows an Atlas summary instead.
      </p>
      {state.status === 'loading' ? <p className="muted">Loading the catalog…</p> : null}
      {state.status === 'error' ? <p className="banner">{state.error.message}</p> : null}
      {state.status === 'csf' ? <CsfTree catalog={state.catalog} /> : null}
      {state.status === 'cis' ? <CisTree catalog={state.catalog} /> : null}
    </div>
  )
}

function CsfTree({ catalog }: { catalog: CsfCatalog }) {
  return (
    <div className="tree">
      {catalog.functions.map((fn) => (
        <section key={fn.code} className="tree-function">
          <h2>
            {fn.name} <span className="control-code">{fn.code}</span>
          </h2>
          <p>{fn.summary}</p>
          {fn.categories.map((category) => (
            <details key={category.code}>
              <summary>
                <span className="control-code">{category.code}</span> {category.name}
                <span className="count">{category.subcategories.length}</span>
              </summary>
              <p className="muted">{category.summary}</p>
              <ul>
                {category.subcategories.map((sub) => (
                  <li key={sub.code}>
                    <span className="control-code">{sub.code}</span> {sub.title}
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </section>
      ))}
    </div>
  )
}

function CisTree({ catalog }: { catalog: CisCatalog }) {
  return (
    <div className="tree">
      {catalog.controls.map((control) => (
        <details key={control.number} className="tree-function">
          <summary>
            <span className="control-code">{control.number}</span> {control.title}
            <span className="count">{control.safeguards.length}</span>
          </summary>
          <p>{control.summary}</p>
          <ul>
            {control.safeguards.map((safeguard) => (
              <li key={safeguard.code}>
                <span className="control-code">{safeguard.code}</span> {safeguard.title}
                <span className="muted"> — {safeguard.summary}</span>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  )
}
