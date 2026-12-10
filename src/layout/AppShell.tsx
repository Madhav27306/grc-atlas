import { useEffect } from 'react'
import { Link, NavLink, Outlet, useMatches } from 'react-router'

type RouteHandle = {
  eyebrow: string
  title: string
}

const links = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/controls', label: 'Controls' },
  { to: '/remediations', label: 'Remediations' },
  { to: '/vendors', label: 'Vendors' },
  { to: '/policies', label: 'Policies' },
  { to: '/catalog', label: 'Catalog' },
]

function currentHandle(matches: ReturnType<typeof useMatches>): RouteHandle {
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const handle = matches[index]?.handle
    if (handle && typeof handle === 'object' && 'title' in handle && 'eyebrow' in handle) {
      return handle as RouteHandle
    }
  }
  return { eyebrow: 'GRC Atlas', title: 'GRC Atlas' }
}

export function AppShell() {
  const handle = currentHandle(useMatches())

  useEffect(() => {
    document.title = `${handle.title} · GRC Atlas`
  }, [handle.title])

  return (
    <div className="shell">
      <aside className="sidebar">
        <Link className="brand" to="/dashboard">
          <span className="mark" aria-hidden="true">
            G
          </span>
          <span>
            <strong>GRC Atlas</strong>
            <span className="brand-sub">Governance, risk, compliance</span>
          </span>
        </Link>
        <nav className="nav" aria-label="Primary">
          {links.map((link) => (
            <NavLink key={link.to} to={link.to}>
              {link.label}
            </NavLink>
          ))}
        </nav>
        <p className="aside-foot">Local SQLite catalog. Refresh it with npm run db:seed.</p>
      </aside>
      <main className="main">
        <header className="page-header">
          <p className="eyebrow">{handle.eyebrow}</p>
          <h1>{handle.title}</h1>
        </header>
        <Outlet />
      </main>
    </div>
  )
}
