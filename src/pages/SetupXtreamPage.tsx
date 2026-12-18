import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Logo } from '@/components/common/Logo';
import { Input } from '@/components/common/Input';
import { Button } from '@/components/common/Button';
import { ConnectionAlert } from '@/components/feedback/ConnectionAlert';
import { useAuthStore } from '@/store/authStore';
import { testXtreamConnection } from '@/services/connectionDiagnostic';
import { DiagnosticResult } from '@/types/xtream';
import { Server, UserCheck, LogOut, ArrowRight } from 'lucide-react';
import { credentialStorage } from '@/services/credentialStorage';
import { catalogCache } from '@/services/catalogCache';
import { useCatalogStore } from '@/store/catalogStore';
import { xtreamFailover } from '@/services/xtreamFailover';

export const SetupXtreamPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile, signOut, setXtreamCredentials } = useAuthStore();

  const [serverUrl, setServerUrl] = useState(() => xtreamFailover.getActiveGateway().host);
  const [port, setPort] = useState(() => String(xtreamFailover.getActiveGateway().port || '80'));
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const [isTesting, setIsTesting] = useState(false);
  const [diagnostic, setDiagnostic] = useState<DiagnosticResult | null>(null);

  const handleTest = async () => {
    setIsTesting(true);
    setDiagnostic(null);

    const result = await testXtreamConnection({
      serverUrl: serverUrl.trim() || xtreamFailover.getActiveGateway().host,
      port: port.trim() || '80',
      username: username.trim(),
      password,
    });

    setDiagnostic(result);
    setIsTesting(false);
    return result;
  };

  const handleSaveAndContinue = async (e: React.FormEvent) => {
    e.preventDefault();

    let currentDiag = diagnostic;
    if (!currentDiag || !currentDiag.ok) {
      currentDiag = await handleTest();
    }

    if (currentDiag.ok) {
      const cleanUser = username.trim();
      const cleanServer = serverUrl.trim() || xtreamFailover.getActiveGateway().host;
      const cleanPort = port.trim() || '80';

      // 1. Salva exclusivamente no armazenamento seguro isolado (Memória/Keystore)
      await credentialStorage.saveCredentials({
        username: cleanUser,
        password,
      });

      // 2. Registra na store de autenticação em memória
      setXtreamCredentials({
        serverUrl: cleanServer,
        port: cleanPort,
        username: cleanUser,
        password,
      });

      // 3. Invalida cache de catálogo anterior para evitar contaminação entre contas
      await catalogCache.clear();
      useCatalogStore.getState().resetCatalog();

      navigate('/channels');
    }
  };

  return (
    <div className="min-h-screen bg-dark flex flex-col items-center px-4 py-8 relative">
      {/* Barra superior do usuário */}
      <header className="w-full max-w-2xl flex justify-between items-center mb-6 py-2 border-b border-border/50">
        <Logo size="sm" />
        <div className="flex items-center gap-3 text-xs text-muted">
          <span>Olá, <b className="text-white">{profile?.display_name || user?.email}</b></span>
          <button
            onClick={() => signOut()}
            className="p-1.5 hover:text-red-400 tv-focusable rounded-md transition-colors"
            title="Sair da conta"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="w-full max-w-xl bg-surface/90 border border-border rounded-2xl p-6 sm:p-8 shadow-xl flex flex-col gap-6">
        <div>
          <div className="flex items-center gap-2 text-primary font-semibold text-xs tracking-wider uppercase mb-1">
            <Server className="w-4 h-4" />
            <span>Configuração de Linha</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">
            Conecte seu Provedor Xtream
          </h1>
          <p className="text-xs text-muted mt-1 leading-relaxed">
            Configure seu servidor e credenciais para acesso direto aos canais. A MSPlay não armazena sua senha em servidores intermediários.
          </p>
        </div>

        {/* Alerta de Diagnóstico */}
        <ConnectionAlert diagnostic={diagnostic} />

        {/* Formulário */}
        <form onSubmit={handleSaveAndContinue} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Input
                label="Endereço do Servidor / Domínio"
                type="text"
                placeholder="ex: painel.provedor.com"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                disabled={isTesting}
                required
              />
            </div>
            <div>
              <Input
                label="Porta (opcional)"
                type="text"
                placeholder="ex: 80 ou 8080"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                disabled={isTesting}
              />
            </div>
          </div>

          <Input
            label="Usuário da Linha"
            type="text"
            placeholder="Seu usuário no provedor"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={isTesting}
            required
          />

          <Input
            label="Senha da Linha"
            type="password"
            placeholder="Sua senha no provedor"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isTesting}
            helperText="A senha permanece em memória ativa durante a reprodução."
            required
          />

          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <Button
              type="button"
              variant="outline"
              size="md"
              className="w-full sm:w-1/2"
              onClick={handleTest}
              isLoading={isTesting}
            >
              <UserCheck className="w-4 h-4 mr-2" />
              Testar Conexão Direta
            </Button>

            <Button
              type="submit"
              size="md"
              className="w-full sm:w-1/2"
              disabled={isTesting}
            >
              <span>Salvar e Avançar</span>
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        </form>

        <div className="p-3 bg-elevated/40 border border-border/40 rounded-xl text-xs text-muted leading-relaxed">
          <b className="text-white block mb-0.5">Nota sobre conexão direta:</b>
          Este PWA conecta diretamente ao servidor sem proxy. Caso o teste falhe, certifique-se de que o servidor do seu provedor suporta requisições via navegador (CORS) e HTTPS.
        </div>
      </main>
    </div>
  );
};

export default SetupXtreamPage;
