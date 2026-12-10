import { createBrowserRouter, Navigate, RouterProvider } from 'react-router'
import { AppShell } from './layout/AppShell.tsx'
import { CatalogPage } from './pages/CatalogPage.tsx'
import { ControlDetailPage } from './pages/ControlDetailPage.tsx'
import { ControlListPage } from './pages/ControlListPage.tsx'

const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="/controls?framework=csf" replace /> },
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
        path: 'catalog',
        element: <CatalogPage />,
        handle: { eyebrow: 'Frameworks', title: 'Catalog' },
      },
      { path: '*', element: <Navigate to="/controls?framework=csf" replace /> },
    ],
  },
])

export default function App() {
  return <RouterProvider router={router} />
}
