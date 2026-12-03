import { useCallback, useRef, useState, useEffect } from "react";

/**
 * Hook para ejecutar acciones async con guard síncrono contra doble-clic.
 *
 * - `run(...args)` ignora llamadas mientras haya una en vuelo (guard por ref, síncrono)
 * - `pending` es estado React para pintar `disabled`
 * - Libera siempre en `finally` (éxito o error)
 * - No hace `setState` si el componente se desmontó durante la acción
 * - Propaga errores para que el caller maneje con try/catch
 */
export function useAction<Args extends unknown[], R>(
  fn: (...args: Args) => Promise<R>
): { run: (...args: Args) => Promise<R | undefined>; pending: boolean } {
  const inFlight = useRef(false);
  const mountedRef = useRef(true);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(
    async (...args: Args): Promise<R | undefined> => {
      // Guard síncrono: un doble-clic rápido llega antes de que React re-renderice
      if (inFlight.current) return undefined;
      inFlight.current = true;
      if (mountedRef.current) setPending(true);

      try {
        const result = await fn(...args);
        return result;
      } finally {
        inFlight.current = false;
        if (mountedRef.current) setPending(false);
      }
    },
    [fn]
  );

  return { run, pending };
}
