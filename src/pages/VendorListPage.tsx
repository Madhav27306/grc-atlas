import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { ApiError } from '../api/client.ts'
import { loadVendors } from '../api/vendors.ts'
import {
  riskTierLabel,
  vendorStatusLabel,
  type VendorListResult,
  type VendorSummary,
} from '../../shared/models.ts'
import { formatDate } from './ControlListPage.tsx'

type PageState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; data: VendorListResult }

export function VendorListPage() {
  const [state, setState] = useState<PageState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    void loadVendors(controller.signal).then((result) => {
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
      {state.status === 'loading' ? <p className="muted">Loading vendor risk reviews…</p> : null}
      {state.status === 'error' ? <p className="banner">{state.error.message}</p> : null}
      {state.status === 'ready' ? <VendorLibrary data={state.data} /> : null}
    </div>
  )
}

function VendorLibrary({ data }: { data: VendorListResult }) {
  const { stats, vendors } = data
  return (
    <>
      <p className="stats">
        <strong>{stats.vendors}</strong> vendors
        <span aria-hidden="true"> · </span>
        <strong>{stats.reviews}</strong> reviews
        <span aria-hidden="true"> · </span>
        <strong>{stats.notes}</strong> diligence notes
        <span aria-hidden="true"> · </span>
        <strong>{stats.renewalOverdue}</strong> renewals overdue
        <span aria-hidden="true"> · </span>
        tiers {stats.tierLow}/{stats.tierMedium}/{stats.tierHigh} (L/M/H)
        <span aria-hidden="true"> · </span>
        <strong>{stats.unreviewed}</strong> unreviewed
      </p>
      <ul className="control-list">
        {vendors.map((vendor) => (
          <li key={vendor.code}>
            <VendorRow vendor={vendor} />
          </li>
        ))}
      </ul>
    </>
  )
}

function VendorRow({ vendor }: { vendor: VendorSummary }) {
  return (
    <Link
      className={`control-row vendor-row${vendor.renewalOverdue ? ' stale-row' : ''}`}
      to={`/vendors/${vendor.code}`}
    >
      <span className="control-code">{vendor.code}</span>
      <span className="control-main">
        <span className="control-title">
          {vendor.name}
          {vendor.renewalOverdue ? <span className="stale-flag">Renewal due</span> : null}
        </span>
        <span className="muted">{vendor.service}</span>
      </span>
      <span className="tier-stack">
        {vendor.latestTier ? (
          <span className={`tier tier-${vendor.latestTier}`}>{riskTierLabel(vendor.latestTier)}</span>
        ) : (
          <span className="tier tier-none">Unreviewed</span>
        )}
        <span className={`status status-vendor-${vendor.status}`}>{vendorStatusLabel(vendor.status)}</span>
      </span>
      <span className="meta">
        <span>{vendor.owner}</span>
        <span className={vendor.renewalOverdue ? 'due past' : 'due'}>
          Renewal {formatDate(vendor.renewalDue)}
          {vendor.renewalOverdue ? ' · overdue' : ''}
        </span>
        <span className="counts">
          {vendor.latestScore === null ? 'No score' : `Score ${vendor.latestScore}`}
          {' · '}
          {vendor.reviewCount} reviews · {vendor.noteCount} notes
        </span>
      </span>
    </Link>
  )
}
