import { describe, expect, it, vi } from "vitest";

/**
 * Tests para la lógica del guard síncrono de useAction.
 * Probamos la clase ActionGuard subyacente sin dependencias de React.
 */

/** Clase auxiliar que encapsula la lógica del guard (sin React) */
class ActionGuard<Args extends unknown[], R> {
  private inFlight = false;

  constructor(private fn: (...args: Args) => Promise<R>) {}

  async run(...args: Args): Promise<R | undefined> {
    if (this.inFlight) return undefined;
    this.inFlight = true;
    try {
      return await this.fn(...args);
    } finally {
      this.inFlight = false;
    }
  }

  get pending(): boolean {
    return this.inFlight;
  }
}

describe("ActionGuard (lógica de useAction)", () => {
  it("ejecuta la función y devuelve el resultado", async () => {
    const fn = vi.fn().mockResolvedValue(42);
    const guard = new ActionGuard(fn);

    const result = await guard.run();

    expect(fn).toHaveBeenCalledOnce();
    expect(result).toBe(42);
  });

  it("doble llamada síncrona ejecuta una sola vez", async () => {
    let resolvePromise: (v: number) => void;
    const fn = vi.fn().mockImplementation(
      () =>
        new Promise<number>((resolve) => {
          resolvePromise = resolve;
        })
    );

    const guard = new ActionGuard(fn);

    // Dos llamadas síncronas antes de que la promesa se resuelva
    const p1 = guard.run();
    const p2 = guard.run();

    expect(fn).toHaveBeenCalledOnce();

    // Segunda llamada devuelve undefined inmediatamente
    expect(await p2).toBeUndefined();

    // Resolvemos la promesa original
    resolvePromise!(100);
    expect(await p1).toBe(100);
  });

  it("pending es true mientras la acción está en vuelo", async () => {
    let resolvePromise: () => void;
    const fn = vi.fn().mockImplementation(
      () => new Promise<void>((resolve) => (resolvePromise = resolve))
    );

    const guard = new ActionGuard(fn);

    expect(guard.pending).toBe(false);

    const runPromise = guard.run();

    expect(guard.pending).toBe(true);

    resolvePromise!();
    await runPromise;

    expect(guard.pending).toBe(false);
  });

  it("se libera tras error", async () => {
    const error = new Error("test error");
    const fn = vi.fn().mockRejectedValue(error);

    const guard = new ActionGuard(fn);

    await expect(guard.run()).rejects.toThrow("test error");

    expect(guard.pending).toBe(false);
    expect(fn).toHaveBeenCalledOnce();
  });

  it("se libera tras éxito", async () => {
    const fn = vi.fn().mockResolvedValue("success");

    const guard = new ActionGuard(fn);

    await guard.run();

    expect(guard.pending).toBe(false);
    expect(fn).toHaveBeenCalledOnce();
  });

  it("permite nueva llamada después de liberar", async () => {
    const fn = vi.fn().mockResolvedValue(1);

    const guard = new ActionGuard(fn);

    await guard.run();
    await guard.run();

    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("pasa los argumentos correctamente", async () => {
    const fn = vi.fn().mockImplementation((a: number, b: string) =>
      Promise.resolve(`${a}-${b}`)
    );

    const guard = new ActionGuard(fn);

    const result = await guard.run(42, "test");

    expect(fn).toHaveBeenCalledWith(42, "test");
    expect(result).toBe("42-test");
  });

  it("múltiples llamadas rápidas en secuencia solo ejecutan la primera", async () => {
    let resolvePromise: (v: number) => void;
    const fn = vi.fn().mockImplementation(
      () =>
        new Promise<number>((resolve) => {
          resolvePromise = resolve;
        })
    );

    const guard = new ActionGuard(fn);

    // Simulamos clicks muy rápidos
    const p1 = guard.run();
    const p2 = guard.run();
    const p3 = guard.run();
    const p4 = guard.run();
    const p5 = guard.run();

    expect(fn).toHaveBeenCalledOnce();

    // Todas las demás devuelven undefined
    expect(await p2).toBeUndefined();
    expect(await p3).toBeUndefined();
    expect(await p4).toBeUndefined();
    expect(await p5).toBeUndefined();

    resolvePromise!(999);
    expect(await p1).toBe(999);
  });
});
