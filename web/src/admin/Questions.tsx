import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowUp, CornerDownRight, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, ApiError, usePoll, type Question, type QuestionTree, type ShowIf } from "../lib/adminApi";
import { ErrorNote, Skeleton, useToast } from "../ui";
import { Page } from "./shared";

const TYPE_LABEL: Record<Question["type"], string> = { single: "Pick one", multi: "Pick several", text: "Free text", scale: "Scale 1 to 5" };
const OP_LABEL = { eq: "is", neq: "is not", in: "is one of", includes: "includes" } as const;

function valueLabel(q: Question | undefined, v: unknown): string {
  const one = (x: unknown) => q?.options?.find((o) => o.value === x)?.label ?? String(x);
  return Array.isArray(v) ? v.map(one).join(" or ") : one(v);
}

/** showIf as a sentence an ops person can read. */
function sentence(s: ShowIf, qs: Question[]): string {
  if (!s) return "";
  if ("all" in s) return s.all.map((x) => sentence(x, qs)).join(" and ");
  if ("any" in s) return "(" + s.any.map((x) => sentence(x, qs)).join(" or ") + ")";
  const ref = qs.find((q) => q.id === s.q);
  return `“${ref?.prompt ?? s.q}” ${OP_LABEL[s.op] ?? s.op} ${valueLabel(ref, s.value)}`;
}

/** Client-side checks that mirror the server's, so mistakes show while typing. The server stays the authority. */
function localErrors(t: QuestionTree): string[] {
  const errs: string[] = [];
  const seen = new Set<string>();
  const refs = (s: ShowIf): string[] => (!s ? [] : "all" in s ? s.all.flatMap(refs) : "any" in s ? s.any.flatMap(refs) : [s.q]);
  t.questions.forEach((q, i) => {
    if (!q.id.trim()) errs.push(`Question ${i + 1} has no id.`);
    if (seen.has(q.id)) errs.push(`Two questions use the id “${q.id}”.`);
    for (const r of refs(q.showIf)) {
      if (!t.questions.some((x) => x.id === r)) errs.push(`“${q.id}” depends on “${r}”, which doesn't exist.`);
      else if (!seen.has(r)) errs.push(`“${q.id}” depends on “${r}”, which comes later. A question can only depend on earlier ones.`);
    }
    if ((q.type === "single" || q.type === "multi") && !q.options?.length) errs.push(`“${q.id}” needs at least one option.`);
    seen.add(q.id);
  });
  return errs;
}

export default function Questions() {
  const toast = useToast();
  const { data, error, refresh } = usePoll(() => api.tree(), [], 60000);
  const [tree, setTree] = useState<QuestionTree | null>(null);
  const [tab, setTab] = useState<"visual" | "json">("visual");
  const [json, setJson] = useState("");
  const [jsonErr, setJsonErr] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (data && !tree) setTree(structuredClone(data.tree)); }, [data, tree]);
  const dirty = useMemo(() => !!tree && !!data && JSON.stringify(tree) !== JSON.stringify(data.tree), [tree, data]);
  const local = useMemo(() => (tree ? localErrors(tree) : []), [tree]);

  if (error && !data) return <Page title="Questions"><ErrorNote error={error} onRetry={refresh} /></Page>;
  if (!tree || !data) return <Page title="Questions"><Skeleton className="h-96" /></Page>;

  const qs = tree.questions;
  const up = (f: (t: QuestionTree) => void) => setTree((p) => { const n = structuredClone(p!); f(n); return n; });

  async function save() {
    setBusy(true); setServerErrors([]);
    try {
      const r = await api.saveTree(tree!);
      toast({ tone: "ok", text: `Questions saved as version ${r.version}`, detail: "Students who haven't started get the new flow." });
      await refresh();
      setTree(null);
    } catch (e) {
      const list = e instanceof ApiError && Array.isArray(e.errors) ? (e.errors as string[]) : [e instanceof Error ? e.message : String(e)];
      setServerErrors(list);
      toast({ tone: "error", text: "Questions weren't saved", detail: list[0] });
    } finally { setBusy(false); }
  }

  function switchTab(t: "visual" | "json") {
    if (t === "json") { setJson(JSON.stringify(tree, null, 2)); setJsonErr(null); }
    if (t === "visual" && tab === "json") {
      try { const p = JSON.parse(json) as QuestionTree; if (!Array.isArray(p?.questions)) throw new Error("It needs a top-level “questions” list."); setTree(p); }
      catch (e) { setJsonErr(e instanceof Error ? e.message : String(e)); return; }
    }
    setTab(t);
  }

  return (
    <Page
      title="Questions"
      sub={<>The in-app onboarding flow. A student sees the first unanswered question whose condition is true. Conditions can only look at earlier questions, so the flow can't contradict itself. <span className="tnum">Live version {data.version}.</span></>}
      actions={
        <div className="segs">
          <button className="seg" aria-pressed={tab === "visual"} onClick={() => switchTab("visual")}>Flow</button>
          <button className="seg" aria-pressed={tab === "json"} onClick={() => switchTab("json")}>JSON</button>
        </div>
      }
    >
      {(serverErrors.length > 0 || local.length > 0) && (
        <div className="mb-4 rounded-lg border border-signal/30 bg-signal-wash px-4 py-3 text-[13px] text-signal" role="alert">
          <div className="font-semibold">{serverErrors.length ? "The server rejected this flow:" : "Fix these before saving:"}</div>
          <ul className="mt-1 list-disc pl-5">{(serverErrors.length ? serverErrors : local).map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}

      {tab === "json" ? (
        <div>
          <textarea className="input code h-[60vh] w-full leading-relaxed" spellCheck={false} value={json} onChange={(e) => setJson(e.target.value)} aria-label="Question tree JSON" />
          {jsonErr && <p className="mt-2 text-[13px] font-medium text-signal">This JSON can't be read: {jsonErr}</p>}
          <p className="mt-2 hint">Switch back to Flow to apply your changes, then save.</p>
        </div>
      ) : (
        <ol className="space-y-2.5 pb-20">
          <AnimatePresence initial={false}>
            {qs.map((q, i) => {
              const open = openId === i;
              const cond = sentence(q.showIf, qs);
              return (
                <motion.li key={i} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} className={clsx("relative", q.showIf && "ml-8")}>
                  {q.showIf && <CornerDownRight size={16} className="absolute -left-6 top-4 text-marigold" aria-hidden />}
                  <div className={clsx("panel", open && "border-ink")}>
                    <button className="flex w-full items-start gap-3 px-4 py-3 text-left" onClick={() => setOpenId(open ? null : i)} aria-expanded={open}>
                      <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-semibold text-white tnum">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{q.prompt || <span className="text-ink-3">Untitled question</span>}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-3">
                          <code className="text-[11.5px]">{q.id}</code>
                          <span>{TYPE_LABEL[q.type]}</span>
                          {q.options?.length ? <span>{q.options.map((o) => o.label).join(" / ")}</span> : null}
                        </span>
                        {cond && <span className="mt-1.5 inline-block rounded bg-held-bg px-2 py-0.5 text-[12.5px] text-held">Only if {cond}</span>}
                      </span>
                    </button>
                    {open && <Editor q={q} i={i} qs={qs} up={up} onDelete={() => { up((t) => { t.questions.splice(i, 1); }); setOpenId(null); }} />}
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
          <li>
            <button className="btn" onClick={() => { up((t) => { t.questions.push({ id: `q${t.questions.length + 1}`, prompt: "", type: "single", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], showIf: null }); }); setOpenId(qs.length); }}>
              <Plus size={14} /> Add question
            </button>
          </li>
        </ol>
      )}

      {data.explain && (
        <details className="mt-2 max-w-[80ch] text-[13px] text-ink-2">
          <summary className="cursor-pointer font-semibold text-ink">Where an LLM would help, and where rules are better</summary>
          <p className="mt-2 whitespace-pre-wrap">{data.explain}</p>
        </details>
      )}

      <div className={clsx("fixed bottom-0 left-0 right-0 z-30 border-t border-line bg-surface/95 backdrop-blur transition-transform md:left-[208px]", dirty ? "translate-y-0" : "translate-y-full")}>
        <div className="mx-auto flex max-w-[1280px] items-center justify-end gap-3 px-8 py-3">
          <span className="mr-auto text-[13px] text-ink-2">Unsaved changes to the flow. The server checks it again before saving.</span>
          <button className="btn" onClick={() => { setTree(structuredClone(data.tree)); setServerErrors([]); }}><RotateCcw size={14} /> Discard</button>
          <button className="btn btn-primary" disabled={busy || local.length > 0} onClick={save}><Save size={14} /> {busy ? "Checking…" : "Check and save"}</button>
        </div>
      </div>
    </Page>
  );
}

function Editor({ q, i, qs, up, onDelete }: { q: Question; i: number; qs: Question[]; up: (f: (t: QuestionTree) => void) => void; onDelete: () => void }) {
  const set = (f: (q: Question) => void) => up((t) => f(t.questions[i]));
  const earlier = qs.slice(0, i);
  const simple = !q.showIf || ("q" in q.showIf);
  const cond = q.showIf && "q" in q.showIf ? q.showIf : null;
  const ref = cond ? qs.find((x) => x.id === cond.q) : undefined;

  return (
    <div className="grid grid-cols-1 gap-4 border-t border-line-2 px-4 py-4 md:grid-cols-2">
      <div className="space-y-3">
        <label className="block"><span className="label">Question</span><input className="input w-full" value={q.prompt} onChange={(e) => set((x) => { x.prompt = e.target.value; })} /></label>
        <label className="block"><span className="label">Help text (optional)</span><input className="input w-full" value={q.help ?? ""} onChange={(e) => set((x) => { x.help = e.target.value || undefined; })} /></label>
        <div className="flex gap-3">
          <label className="block flex-1"><span className="label">Id</span><input className="input code w-full" value={q.id} onChange={(e) => set((x) => { x.id = e.target.value.replace(/\s/g, "_"); })} /></label>
          <label className="block flex-1"><span className="label">Answer type</span>
            <select className="input w-full" value={q.type} onChange={(e) => set((x) => { x.type = e.target.value as Question["type"]; if ((x.type === "text" || x.type === "scale")) delete x.options; else x.options ??= [{ value: "a", label: "Option A" }]; })}>
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        {(q.type === "single" || q.type === "multi") && (
          <div>
            <span className="label">Options</span>
            <div className="space-y-1.5">
              {(q.options ?? []).map((o, j) => (
                <div key={j} className="flex gap-1.5">
                  <input className="input flex-1" value={o.label} placeholder="Label" onChange={(e) => set((x) => { x.options![j].label = e.target.value; })} />
                  <input className="input code w-[120px]" value={o.value} placeholder="value" onChange={(e) => set((x) => { x.options![j].value = e.target.value; })} />
                  <button className="btn btn-sm" aria-label="Remove option" onClick={() => set((x) => { x.options!.splice(j, 1); })}>×</button>
                </div>
              ))}
              <button className="btn btn-sm" onClick={() => set((x) => { (x.options ??= []).push({ value: `opt${(x.options?.length ?? 0) + 1}`, label: "" }); })}><Plus size={12} /> Option</button>
            </div>
          </div>
        )}
      </div>
      <div className="space-y-3">
        <div>
          <span className="label">When to ask it</span>
          {!simple ? (
            <p className="text-[13px] text-ink-2">This question uses a combined condition. Edit it in the JSON tab.</p>
          ) : (
            <div className="space-y-2">
              <select className="input w-full" value={cond?.q ?? ""} disabled={earlier.length === 0}
                onChange={(e) => set((x) => { const id = e.target.value; x.showIf = id ? { q: id, op: "eq", value: qs.find((y) => y.id === id)?.options?.[0]?.value ?? "" } : null; })}>
                <option value="">Always ask</option>
                {earlier.map((e) => <option key={e.id} value={e.id}>Only if: {e.prompt || e.id}</option>)}
              </select>
              {earlier.length === 0 && <p className="hint">The first question is always asked.</p>}
              {cond && (
                <div className="flex gap-2">
                  <select className="input" value={cond.op} onChange={(e) => set((x) => { (x.showIf as { op: string }).op = e.target.value; })}>
                    {Object.entries(OP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  {ref?.options?.length ? (
                    <select className="input flex-1" value={String(cond.value)} onChange={(e) => set((x) => { (x.showIf as { value: unknown }).value = e.target.value; })}>
                      {ref.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  ) : (
                    <input className="input flex-1" value={String(cond.value ?? "")} onChange={(e) => set((x) => { (x.showIf as { value: unknown }).value = e.target.value; })} />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2 pt-2">
          <button className="btn btn-sm" disabled={i === 0} onClick={() => up((t) => { const a = t.questions; [a[i - 1], a[i]] = [a[i], a[i - 1]]; })}><ArrowUp size={13} /> Earlier</button>
          <button className="btn btn-sm" disabled={i === qs.length - 1} onClick={() => up((t) => { const a = t.questions; [a[i + 1], a[i]] = [a[i], a[i + 1]]; })}><ArrowDown size={13} /> Later</button>
          <button className="btn btn-sm btn-danger ml-auto" onClick={onDelete}><Trash2 size={13} /> Delete question</button>
        </div>
      </div>
    </div>
  );
}
