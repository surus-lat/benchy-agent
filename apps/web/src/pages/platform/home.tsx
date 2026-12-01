import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { rememberConversation, usePlatform, type BenchSummary } from "./store";
import { statusOf } from "./platform-app";
import { api, since } from "./data";
import type { Activity } from "../app/api";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";

export function Pip({ variant = "thinking" }: { variant?: "thinking" | "idle" | "done" | "lg" }) {
  const dots = variant === "idle" ? 1 : 3;
  return (
    <span className={`bp-pip ${variant}`} aria-hidden="true">
      <span className="br l" />
      <span className="dots">
        {Array.from({ length: dots }, (_, i) => (
          <span key={i} className="d" />
        ))}
      </span>
      <span className="br r" />
    </span>
  );
}

const STATUS_LABEL = { valid: "válido", error: "con errores", draft: "borrador" } as const;

/** The org home's numbers, straight from the benchmarks the store already has. */
export function orgStats(benches: BenchSummary[]) {
  const items = benches.reduce((s, b) => s + (b.items ?? 0), 0);
  const evaluated = benches.filter((b) => b.runs.length > 0).length;
  const scores = benches.map((b) => b.best).filter((v): v is number => v != null);
  return { benches: benches.length, items, evaluated, best: scores.length ? Math.max(...scores) : null };
}

/** What step comes next for a benchmark, based on its state. */
function nextStep(b: BenchSummary): { label: string; stage: string; detail: string } | null {
  const st = statusOf(b.validation);
  if (st === "error" || st === "draft") {
    // The benchmark doesn't compile: fix the YAML
    return { label: "Corregir errores", stage: "criterios", detail: "El benchmark no compila" };
  }
  if (!b.items || b.items === 0) {
    return { label: "Escribir preguntas", stage: "autoria", detail: "Todavía no hay preguntas" };
  }
  if (b.runs.length === 0) {
    return { label: "Correr evaluación", stage: "evaluacion", detail: "Todavía sin corridas" };
  }
  // Has runs but no publication
  if (!b.publication) {
    return { label: "Publicar", stage: "publicacion", detail: "Resultados listos para publicar" };
  }
  return null;
}

export default function Home() {
  const { me, benches, files, loadError, refresh } = usePlatform();
  const [, navigate] = useLocation();
  const loading = files === null;
  const empty = !loading && benches.length === 0;
  // The last-modified benchmark that isn't complete, for "Seguí donde dejaste"
  const lastTouched = benches.find((b) => nextStep(b));
  // Slug asked to be deleted: the row becomes the confirmation. "busy" while
  // the Worker and the agent remove it.
  const [removing, setRemoving] = useState<string | null>(null);
  const [removingState, setRemovingState] = useState<"idle" | "busy" | "failed">("idle");
  const [authors, setAuthors] = useState<Record<string, { name: string; createdAt: string }>>({});
  const stats = orgStats(benches);

  useEffect(() => {
    void api.benchAuthors().then((r) => setAuthors(r.authors)).catch(() => {});
  }, []);

  async function confirmRemove(b: BenchSummary) {
    setRemovingState("busy");
    try {
      const r = await api.removeBenchmark(b.slug);
      if (!r.ok) throw new Error("refused");
      // The conversation for it stays in the record; the local pointer goes.
      rememberConversation(b.slug, null);
      setRemoving(null);
      setRemovingState("idle");
      await refresh();
    } catch {
      setRemovingState("failed");
    }
  }

  const lastStep = lastTouched && nextStep(lastTouched);

  return (
    <section className="bp-page">
      {/* Motivation block */}
      <div className="bp-motivation">
        <span className="eyebrow">{me?.org?.name ?? "Tu organización"}</span>
        <h1>
          Los modelos que usás en tu región<br />nunca fueron medidos contra lo que vos sabés.
        </h1>
        <p className="body">
          Tu examen es la contra-experticia: preguntas escritas y aprobadas por investigadores, con nombre y apellido,
          que se pueden volver a correr sobre cualquier modelo.
        </p>
        <div className="bp-motivation-badges">
          <span className="badge warn">Un hallazgo citable con tu nombre</span>
          <span className="badge warn">Una versión congelada y reproducible</span>
          <span className="badge warn">Un tablero público por modelo</span>
        </div>
        <p className="bp-motivation-hint">
          De la primera pregunta a la primera corrida: unos 20 minutos de trabajo tuyo.
        </p>
        {empty && (
          <button className="btn" style={{ marginTop: 16 }} onClick={() => navigate("/app/nuevo")}>
            Empezar un benchmark →
          </button>
        )}
      </div>

      {/* Resume card: last touched benchmark that still has work to do */}
      {lastTouched && lastStep && (
        <div className="bp-resume card">
          <div className="bp-resume-content">
            <span className="eyebrow muted">Seguí donde dejaste</span>
            <span className="title">{lastTouched.doc?.title ?? lastTouched.slug}</span>
            <span className="detail">{lastStep.detail}</span>
          </div>
          <button
            className="btn"
            onClick={() => navigate(`/app/b/${encodeURIComponent(lastTouched.slug)}/${lastStep.stage}`)}
          >
            {lastStep.label} →
          </button>
        </div>
      )}

      {loadError && <p className="bp-error" style={{ marginTop: 16 }}>No pudimos cargar los benchmarks de tu organización. {loadError}</p>}

      {!loading && benches.length > 0 && (
        <div className="card" style={{ marginTop: 24, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 16, padding: "18px 22px" }}>
          {[
            { k: "Evaluaciones", v: String(stats.benches) },
            { k: "Ítems", v: String(stats.items) },
            { k: "Con evaluación hecha", v: String(stats.evaluated) },
            { k: "Mejor puntaje", v: stats.best == null ? "—" : stats.best.toFixed(2) },
          ].map((s) => (
            <div key={s.k}>
              <div className="eyebrow" style={{ fontSize: 10 }}>{s.k}</div>
              <div style={{ fontSize: 24, fontWeight: 500, letterSpacing: "-.02em", marginTop: 4 }}>{s.v}</div>
            </div>
          ))}
        </div>
      )}

      {benches.length > 0 && (
        <div className="card" style={{ marginTop: 24, overflow: "hidden" }}>
          <div className="bp-row head">
            <span>Benchmark</span>
            <span className="col-items" style={{ textAlign: "right" }}>
              Ítems
            </span>
            <span style={{ textAlign: "right" }}>Mejor</span>
            <span className="col-when">Última corrida</span>
            <span>Estado</span>
            <span />
          </div>
          {benches.map((b) => {
            const st = statusOf(b.validation);
            const meta = [b.slug, b.doc?.domain, b.doc?.task, b.doc?.language].filter(Boolean).join(" · ");
            const author = authors[b.slug];
            const title = b.doc?.title ?? b.slug;
            if (removing === b.slug) {
              return (
                <div key={b.slug} className="bp-row bp-row-confirm">
                  <span style={{ minWidth: 0 }}>
                    <span className="t">¿Eliminar «{title}»?</span>
                    <span className="m">Se borran las preguntas, fuentes, validaciones y evaluaciones. No hay vuelta atrás.</span>
                  </span>
                  <span />
                  <span />
                  <span />
                  <span className="bp-confirm-actions">
                    <button className="bp-btn-danger" disabled={removingState === "busy"} onClick={() => void confirmRemove(b)}>
                      {removingState === "busy" ? "Eliminando…" : "Eliminar"}
                    </button>
                    <button className="bp-btn-line" disabled={removingState === "busy"} onClick={() => { setRemoving(null); setRemovingState("idle"); }}>
                      Cancelar
                    </button>
                  </span>
                  {removingState === "failed" && <span className="m" style={{ gridColumn: "1 / -1" }}>No se pudo eliminar. Probá de nuevo.</span>}
                </div>
              );
            }
            return (
              <ContextMenu key={b.slug}>
                <ContextMenuTrigger asChild>
              <div
                className="bp-row bp-row-click"
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/app/b/${encodeURIComponent(b.slug)}/criterios`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    navigate(`/app/b/${encodeURIComponent(b.slug)}/criterios`);
                  }
                }}
              >
                <span style={{ minWidth: 0 }}>
                  <span className="t">{title}</span>
                  <span className="m">{meta}{author && <> · Creado por {author.name}</>}</span>
                </span>
                <span className="num col-items">{b.items ?? "—"}</span>
                <span className="num strong">{b.best == null ? "—" : b.best.toFixed(2)}</span>
                <span className="when col-when">{b.runs[0] ? since(b.runs[0].modified) : "sin corridas"}</span>
                <span className="badge-stack">
                  <span className={`badge ${st}`}>
                    {b.validation && !b.validation.ok ? b.validation.error.code : STATUS_LABEL[st]}
                  </span>
                  {b.publication && (
                    <span
                      className={`badge ${b.publication.state === "published" ? "pub" : "based"}`}
                      title={
                        b.publication.state === "published"
                          ? `Publicado como v${b.publication.version}: su definición está congelada. Podés revertir la publicación para seguir editando.`
                          : `Iterando sobre una copia de v${b.publication.basedOn ?? b.publication.version}, la última versión publicada.`
                      }
                    >
                      {b.publication.state === "published"
                        ? `publicado v${b.publication.version}`
                        : `borrador de v${b.publication.basedOn ?? b.publication.version}`}
                    </span>
                  )}
                </span>
                <button
                  className="bp-del"
                  aria-label={`Eliminar el benchmark ${title}`}
                  title="Eliminar"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRemoving(b.slug);
                    setRemovingState("idle");
                  }}
                >
                  ×
                </button>
              </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuItem
                    className="text-destructive"
                    onSelect={() => {
                      setRemoving(b.slug);
                      setRemovingState("idle");
                    }}
                  >
                    Eliminar benchmark…
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
        </div>
      )}

      <OrgActivity />

      <div className="card" style={{ marginTop: 24 }}>
        <div className="card-head">
          <span className="eyebrow">Configuración</span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "14px 22px" }}>
          <span style={{ minWidth: 0 }}>
            <span className="t" style={{ display: "block", fontSize: 15 }}>Cuenta y modelo juez</span>
            <span className="m" style={{ display: "block", fontSize: 13 }}>Tu nombre, las formas de ingresar y el juez default de la organización.</span>
          </span>
          <button className="bp-btn-line" onClick={() => navigate("/app/cuenta")}>Abrir cuenta</button>
        </div>
        {me?.org && <BrandingCard />}
      </div>

      {/* Empty state is now handled by the motivation block above */}
    </section>
  );
}

const FILES: Record<string, string> = {
  "exam.jsonl": "las preguntas y respuestas",
  "questions.json": "las notas de las preguntas",
  "benchmark.yaml": "los criterios de evaluación y la definición",
  "report.md": "el informe",
};

/** One line of the record: "Ana editó las preguntas y respuestas". */
export function activityLine(a: Activity): string {
  if (a.kind === "edit") return `${a.who} editó ${FILES[a.detail] ?? "un archivo del benchmark"}`;
  return `${a.who} ${a.detail}`;
}

/** What the organization did lately, and who: kept in D1 for every member. */
function OrgActivity() {
  const { benches } = usePlatform();
  const [, navigate] = useLocation();
  const [items, setItems] = useState<Activity[] | null>(null);
  useEffect(() => {
    void api
      .activity(undefined, 15)
      .then((r) => setItems(r.activity))
      .catch(() => setItems([]));
  }, []);
  if (!items || items.length === 0) return null;
  return (
    <div className="card bp-activity">
      <div className="card-head">
        <span className="eyebrow">Actividad de la organización</span>
      </div>
      {items.map((a) => {
        const bench = benches.find((b) => b.slug === a.bench);
        return (
          <button key={a.id} className="bp-act-row" onClick={() => a.bench && navigate(`/app/b/${encodeURIComponent(a.bench)}/criterios`)}>
            <span className="t">{activityLine(a)}</span>
            <span className="b">{bench?.doc?.title ?? a.bench}</span>
            <span className="w">{since(Date.parse(a.createdAt) / 1000)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The org's visual identity (issue #5): an accent color and a tagline that
 *  the findings report and the publication card co-brand with. */
function BrandingCard() {
  const { me, reloadMe } = usePlatform();
  const [color, setColor] = useState(me?.org?.brandColor ?? "");
  const [colorSecondary, setColorSecondary] = useState(me?.org?.brandColorSecondary ?? "");
  const [tagline, setTagline] = useState(me?.org?.brandTagline ?? "");
  const [logoUrl, setLogoUrl] = useState(me?.org?.brandLogoUrl ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  useEffect(() => {
    setColor(me?.org?.brandColor ?? "");
    setColorSecondary(me?.org?.brandColorSecondary ?? "");
    setTagline(me?.org?.brandTagline ?? "");
    setLogoUrl(me?.org?.brandLogoUrl ?? "");
  }, [me?.org?.brandColor, me?.org?.brandColorSecondary, me?.org?.brandTagline, me?.org?.brandLogoUrl]);
  const clean = isBrandColor(color) ? color : "";
  const cleanSecondary = isBrandColor(colorSecondary) ? colorSecondary : "";
  const dirty =
    clean !== (me?.org?.brandColor ?? "") ||
    cleanSecondary !== (me?.org?.brandColorSecondary ?? "") ||
    tagline.trim() !== (me?.org?.brandTagline ?? "") ||
    logoUrl.trim() !== (me?.org?.brandLogoUrl ?? "");

  async function save() {
    setState("saving");
    try {
      await api.setOrgBranding({
        color: clean || null,
        colorSecondary: cleanSecondary || null,
        tagline: tagline.trim() || null,
        logoUrl: logoUrl.trim() || null,
      });
      // `me` carries the org's brand: reload it so the heading and the chip
      // show the new identity without a page reload.
      await reloadMe();
      setState("saved");
    } catch {
      setState("error");
    }
  }

  return (
    <div style={{ padding: "16px 22px", borderTop: "1px solid var(--line-soft)", display: "grid", gap: 12 }}>
      <p className="body" style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
        Identidad visual de tu organización. Se aplica a los informes y publicaciones: los colores acompañan el membrete, el logo aparece junto al nombre y la bajada debajo.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--muted)" }}>
          Primario
          <input
            type="color"
            value={clean || "#0f766e"}
            onChange={(e) => { setColor(e.target.value); setState("idle"); }}
            aria-label="Color primario"
            style={{ width: 44, height: 34, padding: 2 }}
          />
        </label>
        <input
          value={color}
          onChange={(e) => { setColor(e.target.value); setState("idle"); }}
          placeholder="#rrggbb"
          spellCheck={false}
          style={{ width: 100 }}
        />
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--muted)" }}>
          Secundario
          <input
            type="color"
            value={cleanSecondary || "#64748b"}
            onChange={(e) => { setColorSecondary(e.target.value); setState("idle"); }}
            aria-label="Color secundario"
            style={{ width: 44, height: 34, padding: 2 }}
          />
        </label>
        <input
          value={colorSecondary}
          onChange={(e) => { setColorSecondary(e.target.value); setState("idle"); }}
          placeholder="#rrggbb"
          spellCheck={false}
          style={{ width: 100 }}
        />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flex: "1 1 200px", minWidth: 0 }}>
          {logoUrl && isValidUrl(logoUrl) && (
            <img
              src={logoUrl}
              alt="Logo de la organización"
              style={{ width: 40, height: 40, objectFit: "contain", borderRadius: 6, background: "var(--surface-2)" }}
            />
          )}
          <input
            value={logoUrl}
            onChange={(e) => { setLogoUrl(e.target.value); setState("idle"); }}
            placeholder="URL del logo de tu organización"
            spellCheck={false}
            style={{ flex: 1, minWidth: 160 }}
          />
        </div>
        <input
          value={tagline}
          onChange={(e) => { setTagline(e.target.value); setState("idle"); }}
          placeholder="Bajada corta, si querés (hasta 120 caracteres)"
          maxLength={120}
          style={{ flex: 1, minWidth: 220 }}
        />
        <button className="btn-ghost" onClick={() => void save()} disabled={state === "saving" || !dirty}>
          {state === "saving" ? "Guardando…" : state === "saved" ? "Guardado" : "Guardar"}
        </button>
      </div>
      {color && !isBrandColor(color) && <span style={{ color: "var(--fail)", fontSize: 13 }}>El color primario tiene que ser un hexadecimal, por ejemplo #1e6fd9.</span>}
      {colorSecondary && !isBrandColor(colorSecondary) && <span style={{ color: "var(--fail)", fontSize: 13 }}>El color secundario tiene que ser un hexadecimal, por ejemplo #64748b.</span>}
      {logoUrl && !isValidUrl(logoUrl) && <span style={{ color: "var(--fail)", fontSize: 13 }}>El logo tiene que ser una URL válida (https://…).</span>}
      {state === "error" && <span style={{ color: "var(--fail)", fontSize: 13 }}>No se pudo guardar.</span>}
    </div>
  );
}

/** A brand color is exactly "#rrggbb"; anything else is treated as none. */
export function isBrandColor(v: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(v);
}

/** A logo URL must be a valid URL (http or https). */
export function isValidUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}
