import { useCallback, useEffect, useRef } from 'react';

/**
 * Retourne une fonction stable qui n'exécute `fn` qu'une fois après `delayMs` sans nouvel appel.
 * Utile pour regrouper une rafale d'évènements temps réel en un seul rechargement.
 */
export function useDebouncedCallback(fn: () => void, delayMs: number): () => void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => fnRef.current(), delayMs);
  }, [delayMs]);
}
