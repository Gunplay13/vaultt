import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Landing from './pages/Landing.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Portal from './pages/Portal.jsx';
import Admin from './pages/Admin.jsx';
import Reserves from './pages/Reserves.jsx';
import StatusPage from './pages/StatusPage.jsx';
import { VerifyEmailPage, ForgotPasswordPage, ResetPasswordPage } from './pages/AuthFlowPages.jsx';
import { MockCheckout, PaymentReturn } from './pages/PaymentPages.jsx';

function Guard({ admin, children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-10 text-center muted">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/portal" replace />;
  if (admin && user.role === 'admin' && !user.totpEnabled) return <Navigate to="/portal" replace />;
  if (!admin && user.role === 'admin' && user.totpEnabled) return <Navigate to="/admin" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/reserves" element={<Reserves />} />
      <Route path="/status" element={<StatusPage />} />
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/signup" element={<AuthPage mode="signup" />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/portal" element={<Guard><Portal /></Guard>} />
      <Route path="/admin" element={<Guard admin><Admin /></Guard>} />
      <Route path="/mock-checkout" element={<MockCheckout />} />
      <Route path="/payment/return" element={<PaymentReturn />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
