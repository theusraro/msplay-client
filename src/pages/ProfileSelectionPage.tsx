import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Logo } from '@/components/common/Logo';
import { Button } from '@/components/common/Button';
import { ProfileCard } from '@/components/profile/ProfileCard';
import { PinModal } from '@/components/profile/PinModal';
import { ProfileModal } from '@/components/profile/ProfileModal';
import { useProfileStore } from '@/store/profileStore';
import { useAuthStore } from '@/store/authStore';
import { UserProfile } from '@/types/profile';
import { Plus, Settings, Check, LogOut, Loader2 } from 'lucide-react';

export const ProfileSelectionPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, signOut } = useAuthStore();
  const {
    profiles,
    activeProfile,
    isLoading,
    isPinModalOpen,
    targetProfileForPin,
    pinError,
    loadProfiles,
    requestProfileSelection,
    submitPin,
    cancelPinModal,
    createProfile,
    updateProfile,
    deleteProfile,
    setupProfilePin,
    clearProfilePin,
  } = useProfileStore();

  const [isManaging, setIsManaging] = useState(false);
  const [editingProfile, setEditingProfile] = useState<UserProfile | null>(null);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  // Se a conta for nova e ainda não tiver nenhum perfil criado, cria o perfil principal automaticamente
  useEffect(() => {
    if (!isLoading && profiles.length === 0 && user) {
      createProfile(user.email ? user.email.split('@')[0] : 'Titular', 'avatar_01', false);
    }
  }, [isLoading, profiles.length, user, createProfile]);

  const handleSelectProfile = async (profile: UserProfile) => {
    if (isManaging) {
      setEditingProfile(profile);
      setIsProfileModalOpen(true);
      return;
    }

    const res = await requestProfileSelection(profile);
    if (res.success) {
      navigate('/dashboard');
    }
  };

  const handlePinSubmit = async (pin: string) => {
    const res = await submitPin(pin);
    if (res.ok) {
      navigate('/dashboard');
    }
  };

  const handleOpenCreateModal = () => {
    setEditingProfile(null);
    setIsProfileModalOpen(true);
  };

  const handleSaveProfileData = async (data: {
    name: string;
    avatarId: string;
    isKids: boolean;
    newPin?: string;
    oldPin?: string;
    removePin?: boolean;
  }) => {
    if (editingProfile) {
      const updateRes = await updateProfile(
        editingProfile.id,
        data.name,
        data.avatarId,
        data.isKids
      );
      if (!updateRes.ok) return { ok: false, error: updateRes.message };

      if (data.removePin && data.oldPin) {
        const pinRes = await clearProfilePin(editingProfile.id, data.oldPin);
        if (!pinRes.ok) return { ok: false, error: pinRes.message };
      } else if (data.newPin) {
        const pinRes = await setupProfilePin(editingProfile.id, data.newPin, data.oldPin);
        if (!pinRes.ok) return { ok: false, error: pinRes.message };
      }

      return { ok: true };
    } else {
      const createRes = await createProfile(data.name, data.avatarId, data.isKids);
      if (!createRes.ok) return { ok: false, error: createRes.message };

      if (data.newPin && createRes.profile_id) {
        await setupProfilePin(createRes.profile_id, data.newPin);
      }

      return { ok: true };
    }
  };

  const handleDeleteProfile = async (profileId: string) => {
    const res = await deleteProfile(profileId);
    if (!res.ok) return { ok: false, error: res.message };
    return { ok: true };
  };

  if (isLoading && profiles.length === 0) {
    return (
      <div className="min-h-screen bg-dark flex flex-col justify-center items-center gap-3 text-muted">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <span className="text-xs font-medium">Carregando perfis da família...</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-dark flex flex-col items-center justify-between px-4 py-8 relative overflow-hidden select-none">
      {/* Luz ambiente de fundo */}
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[400px] bg-primary/10 rounded-full blur-[140px] pointer-events-none" />

      {/* Header */}
      <header className="w-full max-w-5xl flex justify-between items-center z-10">
        <Logo size="md" />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => signOut()}
          className="text-xs text-muted hover:text-white flex items-center gap-1.5"
        >
          <LogOut className="w-4 h-4" />
          <span>Sair da Conta</span>
        </Button>
      </header>

      {/* Conteúdo Central */}
      <main className="w-full max-w-5xl flex flex-col items-center justify-center my-auto py-8 z-10 text-center">
        <h1 className="text-2xl sm:text-4xl font-bold text-white mb-2 tracking-tight">
          Quem está assistindo?
        </h1>
        <p className="text-xs sm:text-sm text-muted mb-10 max-w-md">
          {isManaging
            ? 'Clique no perfil que deseja editar ou adicione um novo.'
            : 'Selecione seu perfil para acessar seus favoritos e histórico personalizado.'}
        </p>

        {/* Grade de Perfis (até 5 + botão adicionar) */}
        <div className="flex flex-wrap items-center justify-center gap-6 sm:gap-8 mb-12">
          {profiles.map((profile) => (
            <ProfileCard
              key={profile.id}
              profile={profile}
              isSelected={activeProfile?.id === profile.id}
              onSelect={handleSelectProfile}
              onEdit={isManaging ? (p) => {
                setEditingProfile(p);
                setIsProfileModalOpen(true);
              } : undefined}
            />
          ))}

          {/* Botão Adicionar Perfil (se < 5) */}
          {profiles.length < 5 && (
            <div className="flex flex-col items-center group">
              <button
                onClick={handleOpenCreateModal}
                className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl bg-elevated/40 border-2 border-dashed border-border/70 hover:border-white/50 p-1 flex flex-col items-center justify-center text-muted hover:text-white tv-focusable transition-all group-hover:scale-105 active:scale-95 shadow-md"
                title="Adicionar Perfil"
              >
                <Plus className="w-10 h-10 stroke-[1.5]" />
              </button>
              <span className="mt-2.5 text-xs sm:text-sm font-semibold text-muted group-hover:text-white transition-colors">
                Adicionar Perfil
              </span>
            </div>
          )}
        </div>

        {/* Botão de Alternância de Gerenciamento */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => setIsManaging(!isManaging)}
          className={`flex items-center gap-2 text-xs uppercase tracking-wider font-semibold py-2.5 px-6 rounded-xl transition-all ${
            isManaging
              ? 'bg-white text-dark hover:bg-white/90 border-transparent shadow-lg'
              : 'text-muted border-border hover:border-white/40 hover:text-white'
          }`}
        >
          {isManaging ? (
            <>
              <Check className="w-4 h-4" />
              <span>Concluir</span>
            </>
          ) : (
            <>
              <Settings className="w-4 h-4" />
              <span>Gerenciar Perfis</span>
            </>
          )}
        </Button>
      </main>

      {/* Footer informativo */}
      <footer className="w-full max-w-5xl text-center text-[11px] text-muted/60 py-2 z-10">
        MSPLAY 2.0 • Perfis isolados com histórico sincronizado e controle parental
      </footer>

      {/* Modal de PIN Parental */}
      <PinModal
        isOpen={isPinModalOpen}
        profileName={targetProfileForPin?.name || 'Perfil'}
        errorMessage={pinError}
        onSubmitPin={handlePinSubmit}
        onClose={cancelPinModal}
      />

      {/* Modal de Criação / Edição de Perfil */}
      <ProfileModal
        isOpen={isProfileModalOpen}
        profileToEdit={editingProfile}
        onSave={handleSaveProfileData}
        onDelete={handleDeleteProfile}
        onClose={() => {
          setIsProfileModalOpen(false);
          setEditingProfile(null);
        }}
      />
    </div>
  );
};
