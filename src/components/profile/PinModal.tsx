import React, { useState, useEffect, useRef } from 'react';
import { Lock, AlertCircle, X, Delete } from 'lucide-react';
import { Button } from '@/components/common/Button';

interface PinModalProps {
  isOpen: boolean;
  profileName: string;
  errorMessage: string | null;
  onSubmitPin: (pin: string) => Promise<void>;
  onClose: () => void;
}

export const PinModal: React.FC<PinModalProps> = ({
  isOpen,
  profileName,
  errorMessage,
  onSubmitPin,
  onClose,
}) => {
  const [pin, setPin] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setPin('');
      setIsSubmitting(false);
    }
  }, [isOpen]);

  // Captura teclado numérico físico (desktop / mobile)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        if (pin.length < 4) {
          const next = pin + e.key;
          setPin(next);
          if (next.length === 4) {
            triggerSubmit(next);
          }
        }
      } else if (e.key === 'Backspace') {
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, pin]);

  const triggerSubmit = async (fullPin: string) => {
    setIsSubmitting(true);
    await onSubmitPin(fullPin);
    setIsSubmitting(false);
    setPin('');
  };

  const handleDigitClick = (digit: string) => {
    if (pin.length < 4) {
      const next = pin + digit;
      setPin(next);
      if (next.length === 4) {
        triggerSubmit(next);
      }
    }
  };

  const handleBackspace = () => {
    setPin((prev) => prev.slice(0, -1));
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div
        ref={containerRef}
        className="w-full max-w-sm bg-surface border border-border/80 rounded-2xl p-6 shadow-2xl relative flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-150"
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-muted hover:text-white rounded-lg tv-focusable transition-colors"
          title="Fechar"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mb-3">
          <Lock className="w-6 h-6" />
        </div>

        <h3 className="text-lg font-bold text-white mb-1">Controle Parental</h3>
        <p className="text-xs text-muted mb-6">
          Digite o PIN de 4 dígitos para acessar <b className="text-white">{profileName}</b>
        </p>

        {/* Indicadores Visuais de Dígitos (Bolinhas) */}
        <div className="flex justify-center gap-4 mb-6">
          {[0, 1, 2, 3].map((index) => {
            const hasDigit = pin.length > index;
            return (
              <div
                key={index}
                className={`w-4 h-4 rounded-full border-2 transition-all duration-150 ${
                  hasDigit
                    ? 'bg-primary border-primary scale-110 shadow-[0_0_8px_rgba(229,9,20,0.6)]'
                    : 'border-border/80 bg-elevated/40'
                }`}
              />
            );
          })}
        </div>

        {/* Mensagem de Erro / Bloqueio */}
        {errorMessage && (
          <div className="w-full p-2.5 mb-4 bg-red-950/40 border border-red-500/40 rounded-xl text-left text-xs text-red-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Teclado Virtual Numérico (Grid 3x4 compatível com D-Pad) */}
        <div className="grid grid-cols-3 gap-2 w-full max-w-[240px] mb-4">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={isSubmitting}
              onClick={() => handleDigitClick(digit)}
              className="h-12 rounded-xl bg-elevated/70 border border-border/60 hover:bg-elevated hover:border-primary/50 text-white font-semibold text-lg flex items-center justify-center tv-focusable active:scale-95 transition-all"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            disabled={isSubmitting || pin.length === 0}
            onClick={() => setPin('')}
            className="h-12 rounded-xl bg-elevated/40 border border-border/40 hover:bg-elevated text-xs font-semibold text-muted hover:text-white flex items-center justify-center tv-focusable transition-all"
          >
            Limpar
          </button>
          <button
            key="0"
            type="button"
            disabled={isSubmitting}
            onClick={() => handleDigitClick('0')}
            className="h-12 rounded-xl bg-elevated/70 border border-border/60 hover:bg-elevated hover:border-primary/50 text-white font-semibold text-lg flex items-center justify-center tv-focusable active:scale-95 transition-all"
          >
            0
          </button>
          <button
            type="button"
            disabled={isSubmitting || pin.length === 0}
            onClick={handleBackspace}
            className="h-12 rounded-xl bg-elevated/40 border border-border/40 hover:bg-elevated text-muted hover:text-white flex items-center justify-center tv-focusable transition-all"
            title="Apagar"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={onClose}
          className="text-xs text-muted hover:text-white"
        >
          Cancelar
        </Button>
      </div>
    </div>
  );
};
