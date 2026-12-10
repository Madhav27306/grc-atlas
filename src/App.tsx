import { createBrowserRouter, Navigate, RouterProvider } from 'react-router'
import { AppShell } from './layout/AppShell.tsx'
import { CatalogPage } from './pages/CatalogPage.tsx'
import { ControlDetailPage } from './pages/ControlDetailPage.tsx'
import { ControlListPage } from './pages/ControlListPage.tsx'
import { DashboardPage } from './pages/DashboardPage.tsx'
import { PolicyAssistantPage } from './pages/PolicyAssistantPage.tsx'
import { RemediationDetailPage } from './pages/RemediationDetailPage.tsx'
import { RemediationListPage } from './pages/RemediationListPage.tsx'
import { VendorDetailPage } from './pages/VendorDetailPage.tsx'
import { VendorListPage } from './pages/VendorListPage.tsx'

const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      {
        path: 'dashboard',
        element: <DashboardPage />,
        handle: { eyebrow: 'Overview', title: 'Dashboard' },
      },
      {
        path: 'controls',
        element: <ControlListPage />,
        handle: { eyebrow: 'Library', title: 'Controls' },
      },
      {
        path: 'controls/:code',
        element: <ControlDetailPage />,
        handle: { eyebrow: 'Library', title: 'Control detail' },
      },
      {
        path: 'remediations',
        element: <RemediationListPage />,
        handle: { eyebrow: 'Findings', title: 'Remediations' },
      },
      {
        path: 'remediations/:code',
        element: <RemediationDetailPage />,
        handle: { eyebrow: 'Findings', title: 'Remediation detail' },
      },
      {
        path: 'vendors',
        element: <VendorListPage />,
        handle: { eyebrow: 'Third parties', title: 'Vendor risk' },
      },
      {
        path: 'vendors/:code',
        element: <VendorDetailPage />,
        handle: { eyebrow: 'Third parties', title: 'Vendor detail' },
      },
      {
        path: 'policies',
        element: <PolicyAssistantPage />,
        handle: { eyebrow: 'Governance', title: 'Policy assistant' },
      },
      {
        path: 'catalog',
        element: <CatalogPage />,
        handle: { eyebrow: 'Frameworks', title: 'Catalog' },
      },
      { path: '*', element: <Navigate to="/dashboard" replace /> },
    ],
  },
])

export default function App() {
  return <RouterProvider router={router} />
}
