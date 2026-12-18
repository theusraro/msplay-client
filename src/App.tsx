import React, { useEffect } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
import { useProfileStore } from '@/store/profileStore';
import { useRemoteNavigation } from '@/hooks/useRemoteNavigation';
import { LoginPage } from '@/pages/LoginPage';
import { SetupXtreamPage } from '@/pages/SetupXtreamPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ProfileSelectionPage } from '@/pages/ProfileSelectionPage';
import { LiveChannelsPage } from '@/pages/LiveChannelsPage';
import { VodPage } from '@/pages/VodPage';
import { SeriesPage } from '@/pages/SeriesPage';
import { SearchPage } from '@/pages/SearchPage';
import { Loader2, AlertCircle } from 'lucide-react';

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading, deviceStatus, deviceError, registerCurrentDevice, signOut } = useAuthStore();

  if (isLoading || deviceStatus === 'registering') {
    return (
      <div className="min-h-screen bg-dark flex flex-col justify-center items-center gap-3 text-muted">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <span className="text-xs font-medium">Validando sessão do dispositivo...</span>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (deviceStatus === 'limit_exceeded' || deviceStatus === 'subscription_inactive' || deviceStatus === 'revoked') {
    return (
      <div className="min-h-screen bg-dark flex flex-col justify-center items-center px-4">
        <div className="w-full max-w-md bg-surface border border-red-500/40 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 mx-auto rounded-full bg-red-500/10 flex items-center justify-center text-red-400">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-white">Acesso Bloqueado</h2>
          <p className="text-xs text-muted leading-relaxed">
            {deviceError || 'Sua sessão de dispositivo não está autorizada no momento.'}
          </p>
          <div className="flex gap-2 pt-2">
            <button
              onClick={() => registerCurrentDevice()}
              className="flex-1 py-2 px-3 bg-primary text-white text-xs font-semibold rounded-lg hover:bg-primary/90 transition-colors"
            >
              Tentar Novamente
            </button>
            <button
              onClick={() => signOut()}
              className="py-2 px-3 bg-elevated text-muted text-xs font-semibold rounded-lg hover:text-white transition-colors"
            >
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

const RequireActiveProfile: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeProfile, isLoading } = useProfileStore();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-dark flex flex-col justify-center items-center gap-3 text-muted">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <span className="text-xs font-medium">Carregando perfil ativo...</span>
      </div>
    );
  }

  if (!activeProfile) {
    return <Navigate to="/profiles" replace />;
  }

  return <>{children}</>;
};

export const App: React.FC = () => {
  const { initialize } = useAuthStore();

  // Ativa a escuta passiva de controle remoto (D-Pad TV)
  useRemoteNavigation();

  useEffect(() => {
    initialize();
  }, [initialize]);

  return (
    <HashRouter>
      <Routes>
        {/* Rota Pública */}
        <Route path="/login" element={<LoginPage />} />

        {/* Rotas Protegidas */}
        <Route
          path="/profiles"
          element={
            <ProtectedRoute>
              <ProfileSelectionPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/setup-xtream"
          element={
            <ProtectedRoute>
              <SetupXtreamPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <RequireActiveProfile>
                <DashboardPage />
              </RequireActiveProfile>
            </ProtectedRoute>
          }
        />
        <Route
          path="/channels"
          element={
            <ProtectedRoute>
              <RequireActiveProfile>
                <LiveChannelsPage />
              </RequireActiveProfile>
            </ProtectedRoute>
          }
        />
        <Route
          path="/vod"
          element={
            <ProtectedRoute>
              <RequireActiveProfile>
                <VodPage />
              </RequireActiveProfile>
            </ProtectedRoute>
          }
        />
        <Route
          path="/series"
          element={
            <ProtectedRoute>
              <RequireActiveProfile>
                <SeriesPage />
              </RequireActiveProfile>
            </ProtectedRoute>
          }
        />
        <Route
          path="/search"
          element={
            <ProtectedRoute>
              <RequireActiveProfile>
                <SearchPage />
              </RequireActiveProfile>
            </ProtectedRoute>
          }
        />

        {/* Rota padrão */}
        <Route path="*" element={<Navigate to="/channels" replace />} />
      </Routes>
    </HashRouter>
  );
};

export default App;
