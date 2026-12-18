import { useEffect } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[role="button"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const isTextInput = (element: Element | null): boolean => {
  if (!element) return false;
  const tag = element.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    (element as HTMLElement).isContentEditable
  );
};

const isVisible = (element: Element): boolean => {
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    style.visibility !== 'hidden' &&
    style.display !== 'none'
  );
};

const getFocusableElements = (): HTMLElement[] => {
  return (Array.from(document.querySelectorAll(FOCUSABLE_SELECTOR)) as HTMLElement[])
    .filter((el) => !el.hasAttribute('disabled') && isVisible(el));
};

const centerOf = (rect: DOMRect) => ({
  x: rect.left + rect.width / 2,
  y: rect.top + rect.height / 2,
});

const directionScore = (
  from: { x: number; y: number },
  to: { x: number; y: number },
  direction: string
): number | null => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;

  if (direction === 'ArrowRight' && dx <= 6) return null;
  if (direction === 'ArrowLeft' && dx >= -6) return null;
  if (direction === 'ArrowDown' && dy <= 6) return null;
  if (direction === 'ArrowUp' && dy >= -6) return null;

  const primary = direction === 'ArrowRight' || direction === 'ArrowLeft' ? Math.abs(dx) : Math.abs(dy);
  const secondary = direction === 'ArrowRight' || direction === 'ArrowLeft' ? Math.abs(dy) : Math.abs(dx);

  return primary + secondary * 2.5;
};

export const useRemoteNavigation = () => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      if (!keys.includes(event.key)) return;

      // Se o usuário estiver digitando em um input de texto, não interceptar setas
      if (isTextInput(document.activeElement)) {
        // Permitir navegação vertical (Up/Down) para sair de inputs
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
          return;
        }
      }

      const focusable = getFocusableElements();
      if (focusable.length === 0) return;

      const current =
        document.activeElement && focusable.includes(document.activeElement as HTMLElement)
          ? (document.activeElement as HTMLElement)
          : null;

      if (!current) {
        event.preventDefault();
        focusable[0]?.focus();
        return;
      }

      const currentCenter = centerOf(current.getBoundingClientRect());
      let best: HTMLElement | null = null;
      let bestScore = Infinity;

      for (const candidate of focusable) {
        if (candidate === current) continue;
        const score = directionScore(currentCenter, centerOf(candidate.getBoundingClientRect()), event.key);
        if (score !== null && score < bestScore) {
          best = candidate;
          bestScore = score;
        }
      }

      if (best) {
        event.preventDefault();
        best.focus();
        best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
};
