import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Logo } from '@/components/common/Logo';
import { Input } from '@/components/common/Input';
import { Button } from '@/components/common/Button';
import { useAuthStore } from '@/store/authStore';
import { useDeviceSession } from '@/hooks/useDeviceSession';
import { Tv, ShieldCheck, AlertCircle } from 'lucide-react';

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { signInWithPassword, isLoading, error } = useAuthStore();
  const { platform } = useDeviceSession();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!email || !password) {
      setFormError('Preencha seu e-mail e senha cadastrados.');
      return;
    }

    const result = await signInWithPassword(email, password);

    if (result.error) {
      setFormError(result.error);
    } else {
      navigate('/profiles');
    }
  };

  return (
    <div className="min-h-screen bg-dark flex flex-col justify-center items-center px-4 py-8 relative overflow-hidden">
      {/* Luz de fundo sutil */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[350px] bg-primary/10 rounded-full blur-[120px] pointer-events-none" />

      <div className="w-full max-w-md bg-surface/80 backdrop-blur-md border border-border/80 rounded-2xl p-8 shadow-2xl relative z-10 flex flex-col items-center text-center">
        {/* Identidade Visual */}
        <Logo size="lg" className="mb-6" />

        <h1 className="text-xl font-bold tracking-tight text-white mb-1">
          Acesse sua conta
        </h1>
        <p className="text-xs text-muted mb-6">
          Entre com seu e-mail e senha de assinante MSPlay
        </p>

        {/* Indicador de Plataforma Detectada */}
        <div className="w-full flex items-center justify-center gap-2 py-1.5 px-3 bg-elevated/60 border border-border/50 rounded-lg text-xs text-muted mb-6">
          {platform === 'android_tv' ? (
            <>
              <Tv className="w-4 h-4 text-primary" />
              <span>Modo Smart TV ativo (Navegação D-Pad)</span>
            </>
          ) : (
            <>
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Ambiente seguro PWA</span>
            </>
          )}
        </div>

        {/* Alerta de erro */}
        {(formError || error) && (
          <div className="w-full p-3 mb-5 bg-red-950/40 border border-red-500/50 rounded-xl text-left text-xs text-red-200 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{formError || error}</span>
          </div>
        )}

        {/* Formulário */}
        <form onSubmit={handleSubmit} className="w-full space-y-4">
          <Input
            label="E-mail de acesso"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="seu@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isLoading}
            required
          />

          <Input
            label="Senha"
            type="password"
            name="password"
            autoComplete="current-password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isLoading}
            required
          />

          <Button
            type="submit"
            size="lg"
            className="w-full mt-2"
            isLoading={isLoading}
          >
            Entrar
          </Button>
        </form>

        <p className="text-xs text-muted/60 mt-6 leading-relaxed">
          As contas são gerenciadas centralmente. Dúvidas sobre acesso consulte o suporte MSPlay.
        </p>
      </div>
    </div>
  );
};

export default LoginPage;
