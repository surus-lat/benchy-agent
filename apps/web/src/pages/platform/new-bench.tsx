import { useMemo, useRef, useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { api, ApiError, errorText, spellcheckFor } from "./data";
import { serializeDesign, serializeMeta, EMPTY_DESIGN } from "./exam-model";
import { usePlatform } from "./store";
import { sources } from "./library-data";
import { benchmarkYaml, DOMAINS, LANGUAGES, slugify, uniqueSlug, suggestNameFromPurpose } from "./new-bench-model";
import { tourAnchorRef } from "./tour";

// /app/nuevo — a new benchmark, name-first: the form is the whole wizard.
// Creating it lands in 01 · Criterios, where the researcher decides what the
// benchmark sets out to evaluate. Fuentes comes after (the papers the questions
// are written from) and Preguntas last (the agent writes over those sources).
// Started from a paper in the library (/app/nuevo?paper=<id>), that paper goes
// in as the first source when the benchmark is created. The agent waits in B;
// nothing here talks to it.

export function NewBench() {
  const { files, benches, refresh } = usePlatform();
  const [, navigate] = useLocation();
  const [purpose, setPurpose] = useState("");
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [domain, setDomain] = useState("general");
  const [language, setLanguage] = useState("es");
  const [state, setState] = useState<"idle" | "creating">("idle");
  const [error, setError] = useState<string | null>(null);
  // Guard síncrono para prevenir doble submit
  const inFlight = useRef(false);

  // Auto-suggest name from purpose if the user hasn't manually edited it
  const suggestedName = suggestNameFromPurpose(purpose);
  const displayName = nameEdited ? name : suggestedName;

  // Started from a paper in the library (/app/nuevo?paper=<id>): the wizard
  // still asks only for the benchmark — the paper is added as its first
  // source on creation and shows up in Fuentes.
  const paperId = useMemo(() => {
    const id = Number(new URLSearchParams(window.location.search).get("paper"));
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }, []);

  // Every folder in the workspace, with or without a benchmark.yaml.
  const taken = useMemo(
    () => new Set([...(files ?? []).map((f) => f.path.split("/")[0]), ...benches.map((b) => b.slug)]),
    [files, benches],
  );
  const slug = uniqueSlug(slugify(displayName), taken);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || inFlight.current) return;
    inFlight.current = true;
    setState("creating");
    setError(null);
    try {
      const yaml = benchmarkYaml(displayName, domain, language);
      const used = new Set(taken);
      let folder = slug;
      // baseModified 0: written only if no such file exists, so another
      // member's benchmark created a moment ago is never overwritten.
      for (let attempt = 0; ; attempt++) {
        try {
          await api.write(`${folder}/benchmark.yaml`, yaml, 0);
          break;
        } catch (err) {
          if (!(err instanceof ApiError && err.code === "CONFLICT") || attempt >= 4) throw err;
          used.add(folder);
          folder = uniqueSlug(slugify(displayName), used);
        }
      }
      // Create the exam files and design.json with the purpose (the user's question)
      const design = { ...EMPTY_DESIGN, purpose: purpose.trim() };
      await Promise.all([
        api.write(`${folder}/exam.jsonl`, "", 0),
        api.write(`${folder}/questions.json`, serializeMeta([]), 0),
        api.write(`${folder}/design.json`, serializeDesign(design), 0),
      ]);
      void api.logActivity(folder, "create", "creó el benchmark");
      // The paper this was started from becomes the first source; if it
      // cannot be added now, it can be added from 02 · Fuentes.
      if (paperId) await sources.add(folder, paperId).catch(() => null);
      await refresh();
      navigate(`/app/b/${encodeURIComponent(folder)}/criterios`);
    } catch (err) {
      setError(errorText(err));
      setState("idle");
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <section className="bp-page bp-newbench">
      <h1 className="bp-h1">Nuevo benchmark</h1>
      <p className="body">
        Empezá por lo que querés averiguar: esa pregunta guía todo lo que sigue. El nombre se propone a partir de ella, pero lo podés editar.
      </p>

      <form className="card-plain bp-newbench-form" onSubmit={(e) => void create(e)}>
        <span className="eyebrow">Nuevo benchmark</span>

        <label className="bp-field">
          ¿Qué querés averiguar sobre los modelos en tu campo?
          <textarea
            autoFocus
            lang="es"
            spellCheck={spellcheckFor("es")}
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="Ej.: ¿Qué saben los modelos sobre la morfosintaxis del aonekko 'a'elén?"
            rows={3}
            maxLength={500}
            disabled={state !== "idle"}
            className="bp-textarea"
          />
          <span className="hint">
            Esta pregunta guía todo lo que sigue: las fuentes, los criterios, las preguntas y el informe final.
          </span>
        </label>

        <label className="bp-field">
          Nombre del benchmark
          <input
            lang="es"
            spellCheck={spellcheckFor("es")}
            value={displayName}
            onChange={(e) => {
              setName(e.target.value);
              setNameEdited(true);
            }}
            placeholder="Ej.: Morfología verbal del mapudungun"
            maxLength={120}
            disabled={state !== "idle"}
          />
          <span className="hint">
            {!nameEdited && purpose.trim() ? "Se propone a partir de tu pregunta. Podés editarlo." : "El nombre que vas a ver en la lista de benchmarks."}
          </span>
        </label>
        <div className="bp-newbench-row">
          <label className="bp-field">
            Disciplina
            <select value={domain} onChange={(e) => setDomain(e.target.value)} disabled={state !== "idle"}>
              {DOMAINS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="bp-field">
            Idioma del examen
            <select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={state !== "idle"}>
              {LANGUAGES.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {error && (
          <p className="bp-newbench-error" role="alert">
            {error}
          </p>
        )}

        <div className="bp-newbench-foot">
          <button type="submit" className="btn" ref={tourAnchorRef("tour-nuevo-create")} disabled={!displayName.trim() || state !== "idle"}>
            {state === "creating" ? "Creando…" : "Crear y empezar a diseñar →"}
          </button>
          <button type="button" className="btn-ghost" onClick={() => navigate("/app")} disabled={state !== "idle"}>
            Cancelar
          </button>
        </div>
        <p className="bp-newbench-hint">
          Tu asistente propone criterios y preguntas. Cada una se aprueba con tu nombre.
        </p>
      </form>
    </section>
  );
}
