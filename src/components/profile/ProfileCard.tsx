import React from 'react';
import { UserProfile } from '@/types/profile';
import { Lock, Baby, Shield, Edit2 } from 'lucide-react';

interface ProfileCardProps {
  profile: UserProfile;
  isSelected?: boolean;
  onSelect: (profile: UserProfile) => void;
  onEdit?: (profile: UserProfile) => void;
}

const AVATAR_STYLES: Record<string, { bg: string; icon: string }> = {
  avatar_01: { bg: 'from-red-600 to-rose-950', icon: '👤' },
  avatar_02: { bg: 'from-blue-600 to-indigo-950', icon: '🚀' },
  avatar_03: { bg: 'from-emerald-600 to-teal-950', icon: '🌟' },
  avatar_04: { bg: 'from-amber-500 to-orange-950', icon: '🦁' },
  avatar_05: { bg: 'from-purple-600 to-fuchsia-950', icon: '⚡' },
  avatar_kids: { bg: 'from-pink-500 to-purple-800', icon: '🧸' },
};

export const ProfileCard: React.FC<ProfileCardProps> = ({
  profile,
  isSelected = false,
  onSelect,
  onEdit,
}) => {
  const avatarStyle =
    profile.is_kids && profile.avatar_id === 'avatar_kids'
      ? AVATAR_STYLES.avatar_kids
      : AVATAR_STYLES[profile.avatar_id] || AVATAR_STYLES.avatar_01;

  return (
    <div className="flex flex-col items-center group relative">
      <button
        onClick={() => onSelect(profile)}
        className={`w-28 h-28 sm:w-36 sm:h-36 rounded-2xl bg-gradient-to-br ${avatarStyle.bg} p-1 border-2 transition-all duration-200 tv-focusable relative flex flex-col items-center justify-center shadow-lg group-hover:scale-105 active:scale-95 ${
          isSelected
            ? 'border-primary ring-4 ring-primary/30 scale-105'
            : 'border-transparent hover:border-white/40'
        }`}
      >
        <span className="text-4xl sm:text-5xl select-none">{avatarStyle.icon}</span>

        {/* Badges de Estado */}
        <div className="absolute top-2 right-2 flex items-center gap-1">
          {profile.has_pin && (
            <div
              className="p-1 rounded-full bg-black/60 backdrop-blur-md text-amber-400 border border-amber-400/30"
              title="Protegido por PIN"
            >
              <Lock className="w-3.5 h-3.5" />
            </div>
          )}
          {profile.is_main && (
            <div
              className="p-1 rounded-full bg-black/60 backdrop-blur-md text-primary border border-primary/30"
              title="Perfil Principal"
            >
              <Shield className="w-3.5 h-3.5" />
            </div>
          )}
        </div>

        {profile.is_kids && (
          <div className="absolute bottom-2 left-2 right-2 py-0.5 px-1.5 rounded-md bg-pink-500/90 text-[10px] font-bold text-white uppercase tracking-wider text-center shadow-md flex items-center justify-center gap-1">
            <Baby className="w-3 h-3" />
            <span>Kids</span>
          </div>
        )}
      </button>

      {/* Nome do Perfil */}
      <span className="mt-2.5 text-xs sm:text-sm font-semibold text-muted group-hover:text-white transition-colors truncate max-w-[120px] sm:max-w-[140px] text-center">
        {profile.name}
      </span>

      {/* Botão de Edição Rápida */}
      {onEdit && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onEdit(profile);
          }}
          className="mt-1 p-1 text-muted/60 hover:text-white rounded-md tv-focusable transition-colors opacity-0 group-hover:opacity-100"
          title="Editar Perfil"
        >
          <Edit2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
