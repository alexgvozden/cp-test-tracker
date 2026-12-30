import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Layout } from './components/Layout';
import { SignIn } from './pages/SignIn';
import { Today } from './pages/Today';
import { Week } from './pages/Week';
import { Projects } from './pages/Projects';
import { ProjectDetail } from './pages/ProjectDetail';
import { Clients } from './pages/Clients';
import { Invoices } from './pages/Invoices';
import { InvoiceDetail } from './pages/InvoiceDetail';
import { Team } from './pages/Team';
import { Settings } from './pages/Settings';
import { Mails } from './pages/Mails';
import type { ReactNode } from 'react';

function OwnerOnly({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== 'owner') {
    return (
      <div className="card">
        <h1>Only the studio owner can open this page</h1>
        <p className="muted mt-8">Your account is a member account, so your time and projects are on Today, Week and Projects.</p>
      </div>
    );
  }
  return <>{children}</>;
}

function NotFound() {
  return (
    <div className="card">
      <h1>We couldn’t find that page</h1>
      <p className="muted mt-8">
        <a href="/">Go to Today</a>
      </p>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/sign-in" element={<SignIn />} />
          <Route element={<Layout />}>
            <Route index element={<Today />} />
            <Route path="/week" element={<Week />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/projects/:id" element={<ProjectDetail />} />
            <Route
              path="/clients"
              element={
                <OwnerOnly>
                  <Clients />
                </OwnerOnly>
              }
            />
            <Route
              path="/invoices"
              element={
                <OwnerOnly>
                  <Invoices />
                </OwnerOnly>
              }
            />
            <Route
              path="/invoices/:id"
              element={
                <OwnerOnly>
                  <InvoiceDetail />
                </OwnerOnly>
              }
            />
            <Route
              path="/team"
              element={
                <OwnerOnly>
                  <Team />
                </OwnerOnly>
              }
            />
            <Route path="/settings" element={<Settings />} />
            <Route
              path="/mails"
              element={
                <OwnerOnly>
                  <Mails />
                </OwnerOnly>
              }
            />
            <Route path="/today" element={<Navigate to="/" replace />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
