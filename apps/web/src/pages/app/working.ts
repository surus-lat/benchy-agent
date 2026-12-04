import { useEffect, useState } from "react";

/** What the researcher reads while the agent works, by seconds elapsed.
 *  One line that changes with time: it says the agent is alive, and when to stop expecting a quick answer. */
export function workingText(seconds: number): string {
  if (seconds < 15) return "El agente está trabajando…";
  if (seconds < 60) return "Leyendo tus archivos y armando la respuesta…";
  if (seconds < 180) return "Sigue trabajando. Un análisis de resultados puede tardar un par de minutos…";
  return "Está tardando más de lo normal. Podés esperar: lo que escriba o corra queda guardado.";
}

/** "45s", "2 min 05 s". */
export function elapsedText(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
}

/** Seconds since `active` became true; 0 while idle. */
export function useElapsed(active: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) {
      setSeconds(0);
      return;
    }
    const start = Date.now();
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(t);
  }, [active]);
  return seconds;
}
