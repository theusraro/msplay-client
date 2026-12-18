/**
 * MSPLAY 2.0 - Store de Catálogo em Memória (Zustand)
 * Fase 3C: Gerenciamento de Estado da Interface, Grade e Navegação Rápida
 *
 * Princípios:
 * 1. Estado volátil de navegação em memória RAM (Zustand).
 * 2. NUNCA armazena senhas, tokens ou URLs brutas com credenciais.
 * 3. Delega persistência com TTL para o catalogCache (IndexedDB).
 * 4. Resposta instantânea na alternância de abas e foco do D-Pad.
 */

import { create } from 'zustand';
import {
  MediaCategoryType,
  MSPlayCategory,
  MSPlayLiveChannel,
  MSPlayVodMovie,
  MSPlaySeries,
} from '@/types/xtream';
import { xtreamCatalogService } from '@/services/xtreamCatalogService';

export interface CatalogState {
  activeType: MediaCategoryType;
  categories: MSPlayCategory[];
  activeCategory: MSPlayCategory | null;
  liveChannels: MSPlayLiveChannel[];
  vodMovies: MSPlayVodMovie[];
  seriesList: MSPlaySeries[];
  selectedVodDetails: MSPlayVodMovie | null;
  selectedSeriesDetails: MSPlaySeries | null;
  isLoading: boolean;
  error: string | null;

  // Ações
  setActiveType: (type: MediaCategoryType) => Promise<void>;
  loadCategories: (type?: MediaCategoryType, forceRefresh?: boolean) => Promise<void>;
  selectCategory: (category: MSPlayCategory, forceRefresh?: boolean) => Promise<void>;
  loadVodDetails: (streamId: number, forceRefresh?: boolean) => Promise<MSPlayVodMovie | null>;
  loadSeriesDetails: (seriesId: number, forceRefresh?: boolean) => Promise<MSPlaySeries | null>;
  clearError: () => void;
  resetCatalog: () => void;
}

export const useCatalogStore = create<CatalogState>((set, get) => ({
  activeType: 'live',
  categories: [],
  activeCategory: null,
  liveChannels: [],
  vodMovies: [],
  seriesList: [],
  selectedVodDetails: null,
  selectedSeriesDetails: null,
  isLoading: false,
  error: null,

  setActiveType: async (type: MediaCategoryType) => {
    set({
      activeType: type,
      activeCategory: null,
      liveChannels: [],
      vodMovies: [],
      seriesList: [],
      error: null,
    });
    await get().loadCategories(type);
  },

  loadCategories: async (type?: MediaCategoryType, forceRefresh = false) => {
    const targetType = type || get().activeType;
    set({ activeType: targetType, isLoading: true, error: null });

    try {
      const cats = await xtreamCatalogService.getCategories(targetType, forceRefresh);
      set({ categories: cats, isLoading: false });

      // Seleciona a primeira categoria por padrão se não houver categoria ativa ou se pertencer a outro tipo
      const currentCat = get().activeCategory;
      const shouldSelectFirst =
        cats.length > 0 &&
        (!currentCat || currentCat.type !== targetType || !cats.some((c) => c.id === currentCat.id));

      if (shouldSelectFirst) {
        await get().selectCategory(cats[0]);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao carregar categorias.';
      set({ isLoading: false, error: msg });
    }
  },

  selectCategory: async (category: MSPlayCategory, forceRefresh = false) => {
    set({
      activeCategory: category,
      isLoading: true,
      error: null,
      liveChannels: [],
      vodMovies: [],
      seriesList: [],
    });

    try {
      if (category.type === 'live') {
        const channels = await xtreamCatalogService.getLiveStreamsByCategory(
          category.id,
          forceRefresh
        );
        set({ liveChannels: channels, isLoading: false });
      } else if (category.type === 'vod') {
        const movies = await xtreamCatalogService.getVodStreamsByCategory(
          category.id,
          forceRefresh
        );
        set({ vodMovies: movies, isLoading: false });
      } else if (category.type === 'series') {
        const series = await xtreamCatalogService.getSeriesByCategory(
          category.id,
          forceRefresh
        );
        set({ seriesList: series, isLoading: false });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao carregar conteúdo da categoria.';
      set({ isLoading: false, error: msg });
    }
  },

  loadVodDetails: async (streamId: number, forceRefresh = false) => {
    set({ isLoading: true, error: null });
    try {
      const details = await xtreamCatalogService.getVodDetails(streamId, forceRefresh);
      set({ selectedVodDetails: details, isLoading: false });
      return details;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao carregar detalhes do filme.';
      set({ isLoading: false, error: msg });
      return null;
    }
  },

  loadSeriesDetails: async (seriesId: number, forceRefresh = false) => {
    set({ isLoading: true, error: null });
    try {
      const details = await xtreamCatalogService.getSeriesDetails(seriesId, forceRefresh);
      set({ selectedSeriesDetails: details, isLoading: false });
      return details;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao carregar detalhes da série.';
      set({ isLoading: false, error: msg });
      return null;
    }
  },

  clearError: () => set({ error: null }),

  resetCatalog: () =>
    set({
      categories: [],
      activeCategory: null,
      liveChannels: [],
      vodMovies: [],
      seriesList: [],
      selectedVodDetails: null,
      selectedSeriesDetails: null,
      error: null,
    }),
}));
