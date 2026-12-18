import React, { useState, useEffect } from 'react';
import { UserProfile } from '@/types/profile';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { X, Trash2, Lock, Baby, AlertCircle } from 'lucide-react';

interface ProfileModalProps {
  isOpen: boolean;
  profileToEdit: UserProfile | null;
  onSave: (data: {
    name: string;
    avatarId: string;
    isKids: boolean;
    newPin?: string;
    oldPin?: string;
    removePin?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  onDelete?: (profileId: string) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

const AVAILABLE_AVATARS = [
  { id: 'avatar_01', label: 'Vermelho', icon: '👤', color: 'from-red-600 to-rose-950' },
  { id: 'avatar_02', label: 'Espaço', icon: '🚀', color: 'from-blue-600 to-indigo-950' },
  { id: 'avatar_03', label: 'Estrela', icon: '🌟', color: 'from-emerald-600 to-teal-950' },
  { id: 'avatar_04', label: 'Leão', icon: '🦁', color: 'from-amber-500 to-orange-950' },
  { id: 'avatar_05', label: 'Trovão', icon: '⚡', color: 'from-purple-600 to-fuchsia-950' },
  { id: 'avatar_kids', label: 'Kids', icon: '🧸', color: 'from-pink-500 to-purple-800' },
];

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  profileToEdit,
  onSave,
  onDelete,
  onClose,
}) => {
  const isEditing = !!profileToEdit;

  const [name, setName] = useState('');
  const [avatarId, setAvatarId] = useState('avatar_01');
  const [isKids, setIsKids] = useState(false);

  // PIN settings
  const [enablePin, setEnablePin] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [oldPin, setOldPin] = useState('');
  const [removePin, setRemovePin] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (profileToEdit) {
        setName(profileToEdit.name);
        setAvatarId(profileToEdit.avatar_id);
        setIsKids(profileToEdit.is_kids);
        setEnablePin(profileToEdit.has_pin);
      } else {
        setName('');
        setAvatarId('avatar_01');
        setIsKids(false);
        setEnablePin(false);
      }
      setNewPin('');
      setOldPin('');
      setRemovePin(false);
      setErrorMessage(null);
      setIsSubmitting(false);
    }
  }, [isOpen, profileToEdit]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanName = name.trim();
    if (!cleanName || cleanName.length > 30) {
      setErrorMessage('O nome do perfil deve ter entre 1 e 30 caracteres.');
      return;
    }

    if (enablePin && newPin) {
      if (!/^[0-9]{4}$/.test(newPin)) {
        setErrorMessage('O PIN deve conter exatamente 4 dígitos numéricos.');
        return;
      }
      if (profileToEdit?.has_pin && !oldPin) {
        setErrorMessage('Informe o PIN atual para definir um novo PIN.');
        return;
      }
    }

    setIsSubmitting(true);
    const res = await onSave({
      name: cleanName,
      avatarId,
      isKids: profileToEdit?.is_main ? false : isKids,
      newPin: enablePin && newPin ? newPin : undefined,
      oldPin: oldPin || undefined,
      removePin,
    });

    setIsSubmitting(false);
    if (!res.ok) {
      setErrorMessage(res.error || 'Erro ao salvar perfil.');
    } else {
      onClose();
    }
  };

  const handleDelete = async () => {
    if (!profileToEdit || !onDelete) return;
    if (profileToEdit.is_main) {
      setErrorMessage('O perfil principal não pode ser excluído.');
      return;
    }

    if (window.confirm(`Deseja realmente excluir o perfil "${profileToEdit.name}"? O histórico e favoritos deste perfil serão apagados permanentemente.`)) {
      setIsSubmitting(true);
      const res = await onDelete(profileToEdit.id);
      setIsSubmitting(false);
      if (!res.ok) {
        setErrorMessage(res.error || 'Erro ao excluir perfil.');
      } else {
        onClose();
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-surface border border-border rounded-2xl p-6 sm:p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-muted hover:text-white rounded-lg tv-focusable transition-colors"
          title="Fechar"
        >
          <X className="w-5 h-5" />
        </button>

        <h2 className="text-xl font-bold text-white mb-1">
          {isEditing ? 'Editar Perfil' : 'Criar Novo Perfil'}
        </h2>
        <p className="text-xs text-muted mb-6">
          Personalize a experiência de streaming para este membro da família.
        </p>

        {errorMessage && (
          <div className="p-3 mb-5 bg-red-950/40 border border-red-500/40 rounded-xl text-xs text-red-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Nome */}
          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-2">
              Nome do Perfil
            </label>
            <Input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Família, Crianças, Sala"
              maxLength={30}
              required
            />
          </div>

          {/* Seleção de Avatar */}
          <div>
            <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-2">
              Escolha um Avatar
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {AVAILABLE_AVATARS.map((av) => (
                <button
                  key={av.id}
                  type="button"
                  onClick={() => {
                    setAvatarId(av.id);
                    if (av.id === 'avatar_kids') setIsKids(true);
                  }}
                  className={`h-16 rounded-xl bg-gradient-to-br ${av.color} p-1 flex items-center justify-center text-2xl border-2 tv-focusable transition-all ${
                    avatarId === av.id ? 'border-primary ring-2 ring-primary/40 scale-105' : 'border-transparent hover:border-white/30'
                  }`}
                  title={av.label}
                >
                  {av.icon}
                </button>
              ))}
            </div>
          </div>

          {/* Opção Perfil Kids */}
          {!profileToEdit?.is_main && (
            <div className="p-4 bg-elevated/40 border border-border/50 rounded-xl flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-sm font-bold text-white">
                  <Baby className="w-4 h-4 text-pink-400" />
                  <span>Perfil Infantil (Kids)</span>
                </div>
                <p className="text-xs text-muted">
                  Restringe conteúdos adultos e exibe interface temática segura.
                </p>
              </div>
              <input
                type="checkbox"
                checked={isKids}
                onChange={(e) => setIsKids(e.target.checked)}
                className="w-5 h-5 accent-pink-500 rounded tv-focusable"
              />
            </div>
          )}

          {/* Controle Parental com PIN */}
          <div className="p-4 bg-elevated/40 border border-border/50 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-sm font-bold text-white">
                  <Lock className="w-4 h-4 text-amber-400" />
                  <span>Proteger com PIN de 4 dígitos</span>
                </div>
                <p className="text-xs text-muted">
                  Exige senha numérica para acessar este perfil na TV ou celular.
                </p>
              </div>
              <input
                type="checkbox"
                checked={enablePin}
                onChange={(e) => {
                  setEnablePin(e.target.checked);
                  if (!e.target.checked && profileToEdit?.has_pin) {
                    setRemovePin(true);
                  } else {
                    setRemovePin(false);
                  }
                }}
                className="w-5 h-5 accent-primary rounded tv-focusable"
              />
            </div>

            {enablePin && (
              <div className="pt-2 border-t border-border/40 space-y-3 animate-in fade-in duration-150">
                {profileToEdit?.has_pin && (
                  <div>
                    <label className="block text-[11px] font-semibold text-muted mb-1">
                      PIN Atual (necessário para alteração)
                    </label>
                    <input
                      type="password"
                      maxLength={4}
                      value={oldPin}
                      onChange={(e) => setOldPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••"
                      className="w-full h-10 px-3 bg-dark border border-border rounded-lg text-white text-center text-lg tracking-widest focus:border-primary tv-focusable"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-muted mb-1">
                    {profileToEdit?.has_pin ? 'Novo PIN (4 dígitos)' : 'Criar PIN (4 dígitos)'}
                  </label>
                  <input
                    type="password"
                    maxLength={4}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className="w-full h-10 px-3 bg-dark border border-border rounded-lg text-white text-center text-lg tracking-widest focus:border-primary tv-focusable"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Botões de Ação */}
          <div className="flex items-center justify-between pt-2">
            {isEditing && !profileToEdit.is_main && onDelete ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDelete}
                disabled={isSubmitting}
                className="text-red-400 hover:text-red-300 border-red-500/30 hover:border-red-500/60 flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Excluir</span>
              </Button>
            ) : <div />}

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClose}
                disabled={isSubmitting}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Salvando...' : 'Salvar'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
