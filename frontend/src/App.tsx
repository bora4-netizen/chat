import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { ChatPage } from './pages/ChatPage';

function Protected({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex min-h-[100dvh] items-center justify-center bg-slate-100 text-slate-500 dark:bg-[#0F172A] dark:text-slate-300">Loading Chattera...</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function PublicOnly({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex min-h-[100dvh] items-center justify-center bg-slate-100 text-slate-500 dark:bg-[#0F172A] dark:text-slate-300">Loading...</div>;
  if (user) return <Navigate to="/messages" replace />;
  return children;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
            <Route path="/register" element={<PublicOnly><RegisterPage /></PublicOnly>} />
            <Route path="/forgot-password" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/" element={<Navigate to="/messages" replace />} />
            <Route path="/messages" element={<Protected><ChatPage page="messages" /></Protected>} />
            <Route path="/contacts" element={<Protected><ChatPage page="contacts" /></Protected>} />
            <Route path="/calls" element={<Protected><ChatPage page="calls" /></Protected>} />
            <Route path="/groups" element={<Protected><ChatPage page="groups" /></Protected>} />
            <Route path="/notifications" element={<Protected><ChatPage page="notifications" /></Protected>} />
            <Route path="/profile" element={<Protected><ChatPage page="profile" /></Protected>} />
            <Route path="/settings" element={<Protected><ChatPage page="settings" /></Protected>} />
            <Route path="*" element={<Navigate to="/messages" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
