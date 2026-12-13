import { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import App from './App';
import LoadingScreen from './components/shared/LoadingScreen';

/* Two separate apps share one page address:
   - /admin/*  the standalone Admin console (components/Admin): its own sign-in, layout and session
               (api/admin.js, token in localStorage "boardease:admin"), loaded only when /admin is opened;
   - anything else: the Boardease app for students and owners (App.js), which has no admin code or links.
   The student/owner app is not even mounted on /admin, so its sessions and screens never mix with it. */
const AdminApp = lazy(() => import('./components/Admin/AdminApp'));

export default function Root() {
  return (
    <Routes>
      <Route
        path="/admin/*"
        element={(
          <Suspense fallback={<LoadingScreen message="Opening the admin console…" />}>
            <AdminApp />
          </Suspense>
        )}
      />
      <Route path="*" element={<App />} />
    </Routes>
  );
}
