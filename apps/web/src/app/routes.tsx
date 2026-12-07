import type { RouteObject } from 'react-router';
import { AppLayout } from './AppLayout';
import { HomePage } from '@/routes/home/HomePage';
import { NotFoundPage } from '@/routes/not-found/NotFoundPage';
import { PreCallPage } from '@/routes/pre-call/PreCallPage';

/** Route table, shared by the browser router and the tests' memory router. */
export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'pre-chamada', element: <PreCallPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
