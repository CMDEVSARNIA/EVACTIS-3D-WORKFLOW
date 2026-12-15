/**
 * Project versions: local copies of the project file in `<project>/.evx-history`
 * (evx-core::history). Restoring first saves the current state as a version, so a
 * restore can itself be undone by restoring that one.
 *
 * Also working with a colleague (ADR 0027): copy the project for them, then merge their
 * copy back (merge.ts), reviewing their changes and choosing where both of you changed
 * the same item.
 */
import { localize, parseEnvironment, type Environment } from '@evactis-3dworkflow/schema';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, isCommandError, type CopyEvent, type MergeSource, type Snapshot } from '../api.ts';
import { describeError, formatBytes } from '../format.ts';
import type { Lang, Strings } from '../i18n.ts';
import {
  MergeRefused,
  planMerge,
  type Choice,
  type MergeConflict,
  type MergeItem,
  type MergePlan,
} from './merge.ts';
import type { DocumentStore } from './store.ts';

/** Runs a copy job to its end; rejects with its {code, message} when it fails. */
function runCopy(
  start: (onEvent: (e: CopyEvent) => void) => Promise<number>,
  onJob: (job: number) => void,
  onProgress: (ratio: number) => void,
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    start((ev) => {
      if (ev.event === 'progress') onProgress(ev.total > 0 ? ev.done / ev.total : 0);
      else if (ev.event === 'finished') resolve(ev.path);
      else reject({ code: ev.code, message: ev.message });
    }).then(onJob, reject);
  });
}

interface Review {
  path: string;
  source: MergeSource;
  /** When the copy was made (the shared version). */
  since: string;
  base: Environment;
  theirs: Environment;
  plan: MergePlan;
}

export function Versions({
  t,
  lang,
  store,
  onAssetsChanged,
}: {
  t: Strings;
  lang: Lang;
  store: DocumentStore;
  /** The library changed (a merge brought a colleague's media in). */
  onAssetsChanged?: () => void;
}) {
  const e = t.editor;
  const [list, setList] = useState<Snapshot[] | null>(null);
  const [label, setLabel] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ text: string; ratio: number; job?: number } | null>(
    null,
  );
  const [review, setReview] = useState<Review | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const result = useMemo(() => review?.plan.build(choices) ?? null, [review, choices]);

  const refresh = useCallback(async () => {
    try {
      setList(await api.snapshots());
    } catch (err) {
      setMessage({ text: describeError(t, err), error: true });
    }
  }, [t]);
  useEffect(() => void refresh(), [refresh]);

  const when = (iso: string) =>
    new Intl.DateTimeFormat(lang === 'fr' ? 'fr-CA' : 'en-CA', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));

  async function save(ev: FormEvent) {
    ev.preventDefault();
    setBusy(true);
    try {
      // The version copies the file on disk, so write pending edits first.
      await store.flush();
      await api.snapshot(label.trim() || e.kinds.manual, false);
      setLabel('');
      setMessage({ text: e.versionSaved, error: false });
      await refresh();
    } catch (err) {
      setMessage({ text: describeError(t, err), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function restore(id: string) {
    setBusy(true);
    setConfirm(null);
    try {
      await store.flush();
      // Validate before anything is replaced.
      const parsed = parseEnvironment(JSON.parse(await api.readSnapshot(id)));
      if (!parsed.success) {
        setMessage({ text: e.versionInvalid + parsed.error.message, error: true });
        return;
      }
      await api.restoreSnapshot(id, e.beforeRestore);
      store.reset(parsed.environment);
      setMessage({ text: e.restored, error: false });
      await refresh();
    } catch (err) {
      setMessage({ text: e.versionInvalid + describeError(t, err), error: true });
    } finally {
      setBusy(false);
    }
  }

  const name = (item: MergeItem) =>
    typeof item.label === 'string' ? item.label : localize(item.label, lang);
  const pct = (ratio: number) => Math.round(ratio * 100);
  /** Each side's name, when the two differ (a rename): " (Front lobby)". */
  const sideName = (c: MergeConflict, side: Choice) => {
    const [m, th] = [c.mineLabel, c.theirsLabel].map((l) =>
      l === undefined ? '' : typeof l === 'string' ? l : localize(l, lang),
    );
    return m && th && m !== th ? ` (${side === 'mine' ? m : th})` : '';
  };

  async function copyForColleague() {
    const dest = await api.pickFolder(e.shareCopyTitle);
    if (!dest) return;
    setBusy(true);
    setMessage(null);
    setReview(null);
    try {
      // The copy carries this permanent version: it is where the two copies part ways,
      // so the merge can tell who changed what (automatic versions are pruned).
      await store.flush();
      await api.snapshot(e.shareVersion, false);
      setProgress({ text: e.shareCopying(0), ratio: 0 });
      const path = await runCopy(
        (on) => api.shareProject(dest, on),
        (job) => setProgress((p) => p && { ...p, job }),
        (ratio) => setProgress((p) => ({ ...p, text: e.shareCopying(pct(ratio)), ratio })),
      );
      setMessage({ text: e.shareCopied(path ?? dest), error: false });
    } catch (err) {
      setMessage({ text: describeError(t, err), error: true });
    } finally {
      setProgress(null);
      setBusy(false);
      await refresh();
    }
  }

  async function openColleagueCopy() {
    const path = await api.pickProject(e.mergeOpenTitle, t.projectFilter);
    if (!path) return;
    setBusy(true);
    setMessage(null);
    setReview(null);
    try {
      await store.flush();
      const source = await api.openMergeSource(path);
      if (!source.base) {
        setMessage({ text: e.mergeNoBase(source.name), error: true });
        return;
      }
      const base = parseEnvironment(JSON.parse(source.base.manifest));
      const theirs = parseEnvironment(JSON.parse(source.manifest));
      if (!base.success || !theirs.success) {
        const problem = !base.success
          ? base.error.message
          : !theirs.success
            ? theirs.error.message
            : '';
        setMessage({ text: e.mergeUnreadable + problem, error: true });
        return;
      }
      const plan = planMerge(base.environment, store.env, theirs.environment);
      setChoices({});
      setReview({
        path,
        source,
        since: source.base.snapshot.createdAt,
        base: base.environment,
        theirs: theirs.environment,
        plan,
      });
    } catch (err) {
      if (err instanceof MergeRefused) {
        setMessage({ text: e.mergeOtherProject(path.replace(/^.*[\\/]/, '')), error: true });
      } else if (isCommandError(err) && err.code === 'same-project') {
        setMessage({ text: e.mergeSameProject, error: true });
      } else {
        setMessage({ text: e.mergeUnreadable + describeError(t, err), error: true });
      }
    } finally {
      setBusy(false);
    }
  }

  async function applyMerge() {
    if (!review || !result || result.problems.length) return;
    const { source, path } = review;
    setBusy(true);
    setMessage(null);
    try {
      await store.flush();
      await api.snapshot(e.mergeBefore(source.name), false);
      if (source.media.length) {
        setProgress({ text: e.mergeCopyingMedia(0), ratio: 0 });
        await runCopy(
          (on) => api.mergeMedia(path, on),
          (job) => setProgress((p) => p && { ...p, job }),
          (ratio) => setProgress((p) => ({ ...p, text: e.mergeCopyingMedia(pct(ratio)), ratio })),
        );
        onAssetsChanged?.();
      }
      // Rebuilt against the project as it is now, then applied as one undo step.
      const merged = planMerge(review.base, store.env, review.theirs).build(choices);
      if (merged.problems.length) {
        setMessage({ text: e.mergeInvalid, error: true });
        return;
      }
      store.edit(e.mergeLabel(source.name), (draft) => {
        for (const k of Object.keys(draft)) delete (draft as Record<string, unknown>)[k];
        Object.assign(draft, structuredClone(merged.environment));
      });
      await store.flush();
      setReview(null);
      setMessage({ text: e.merged(source.name), error: false });
    } catch (err) {
      setMessage({ text: describeError(t, err), error: true });
    } finally {
      setProgress(null);
      setBusy(false);
      await refresh();
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-6 px-6 py-8">
      <section className="grid gap-3">
        <p className="evx-eyebrow">{e.tabs.versions}</p>
        <h2 className="evx-heading text-3xl">{e.versionsTitle}</h2>
        <p className="max-w-[70ch] opacity-80">{e.versionsLead}</p>
      </section>
      <form className="evx-panel flex flex-wrap items-end gap-3" onSubmit={(ev) => void save(ev)}>
        <label className="grid flex-1 gap-2 text-sm">
          <span className="font-semibold">{e.versionLabel}</span>
          <input
            className="evx-field"
            value={label}
            maxLength={120}
            placeholder={e.versionLabelPlaceholder}
            onChange={(ev) => setLabel(ev.target.value)}
          />
        </label>
        <button type="submit" className="evx-cta" disabled={busy}>
          {e.saveVersion}
        </button>
      </form>
      <section className="evx-panel grid gap-3" aria-labelledby="share-title">
        <h3 id="share-title" className="text-lg font-semibold">
          {e.shareTitle}
        </h3>
        <p className="max-w-[70ch] text-sm opacity-80">{e.shareLead}</p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="evx-cta evx-cta--ghost"
            disabled={busy}
            onClick={() => void copyForColleague()}
          >
            {e.shareCopy}
          </button>
          <button
            type="button"
            className="evx-cta evx-cta--ghost"
            disabled={busy}
            onClick={() => void openColleagueCopy()}
          >
            {e.mergeOpen}
          </button>
        </div>
        {progress && (
          <div className="grid gap-2">
            <p role="status" className="evx-hint">
              {progress.text}
            </p>
            <div className="flex items-center gap-3">
              <div
                className="evx-progress flex-1"
                role="progressbar"
                aria-label={e.shareTitle}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct(progress.ratio)}
              >
                <span style={{ inlineSize: `${progress.ratio * 100}%` }} />
              </div>
              {progress.job !== undefined && (
                <button
                  type="button"
                  className="evx-cta evx-cta--ghost evx-cta--small"
                  onClick={() => progress.job !== undefined && void api.cancelJob(progress.job)}
                >
                  {t.cancel}
                </button>
              )}
            </div>
          </div>
        )}
      </section>
      {review && result && (
        <section
          className="evx-panel grid gap-4"
          aria-labelledby="merge-title"
          data-testid="merge-review"
        >
          <div className="grid gap-1">
            <h3 id="merge-title" className="text-lg font-semibold">
              {e.mergeTitle(review.source.name)}
            </h3>
            <p className="evx-hint">{e.mergeSince(when(review.since))}</p>
          </div>
          <div className="grid gap-2">
            <h4 className="font-semibold">{e.mergeTheirChanges(review.plan.changes.length)}</h4>
            {review.plan.changes.length === 0 ? (
              <p className="evx-hint">{e.mergeNoChanges}</p>
            ) : (
              <ul className="evx-merge-list" data-testid="merge-changes">
                {review.plan.changes.map((c) => (
                  <li key={c.key} data-change={c.change}>
                    <span className="evx-merge-tag">{e.changeKinds[c.change]}</span>
                    <span className="opacity-80">{e.itemKinds[c.kind]}</span>
                    <span className="font-semibold">{name(c)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {review.plan.conflicts.length > 0 && (
            <div className="grid gap-2">
              <h4 className="font-semibold">{e.mergeConflicts(review.plan.conflicts.length)}</h4>
              <ul className="grid gap-2" data-testid="merge-conflicts">
                {review.plan.conflicts.map((c) => (
                  <li key={c.key} className="evx-merge-conflict">
                    <fieldset className="grid gap-1">
                      <legend className="font-semibold">
                        {e.itemKinds[c.kind]} · {name(c)}
                      </legend>
                      <p className="evx-hint">{e.mergeWhy[c.why]}</p>
                      <div className="flex flex-wrap gap-4">
                        {(['mine', 'theirs'] as const).map((side) => (
                          <label key={side} className="flex items-center gap-2 text-sm">
                            <input
                              type="radio"
                              name={`merge-${c.key}`}
                              checked={(choices[c.key] ?? 'mine') === side}
                              onChange={() => setChoices((ch) => ({ ...ch, [c.key]: side }))}
                            />
                            {side === 'mine' ? e.mergeKeepMine : e.mergeTakeTheirs}
                            {sideName(c, side)}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.kept.length > 0 && (
            <div className="grid gap-1" data-testid="merge-kept">
              <p className="text-sm">{e.mergeKept}</p>
              <ul className="evx-merge-list">
                {result.kept.map((k) => (
                  <li key={k.key}>
                    <span className="opacity-80">{e.itemKinds[k.kind]}</span>
                    <span className="font-semibold">{name(k)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {review.source.media.length > 0 && (
            <p className="text-sm" data-testid="merge-media">
              {e.mergeMedia(
                review.source.media.length,
                formatBytes(review.source.mediaBytes, lang),
              )}
            </p>
          )}
          {result.problems.length > 0 ? (
            <div role="alert" className="evx-alert grid gap-1">
              <p>{e.mergeInvalid}</p>
              <ul className="list-disc ps-5">
                {result.problems.slice(0, 10).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="evx-hint max-w-[70ch]">{e.mergeNote}</p>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="evx-cta"
              disabled={busy || result.problems.length > 0}
              onClick={() => void applyMerge()}
            >
              {e.mergeApply}
            </button>
            <button
              type="button"
              className="evx-cta evx-cta--ghost"
              disabled={busy}
              onClick={() => setReview(null)}
            >
              {t.cancel}
            </button>
          </div>
        </section>
      )}
      {message && (
        <p
          role={message.error ? 'alert' : 'status'}
          className={message.error ? 'evx-alert' : 'text-sm'}
        >
          {message.text}
        </p>
      )}
      {list && list.length === 0 && <p className="evx-hint">{e.noVersions}</p>}
      {list && list.length > 0 && (
        <ol className="grid gap-2" data-testid="versions">
          {list.map((s) => (
            <li key={s.id} className="evx-panel evx-version" data-kind={s.kind}>
              <div>
                <p className="font-semibold">{s.kind === 'manual' ? s.label : e.kinds[s.kind]}</p>
                <p className="evx-hint">
                  {when(s.createdAt)}
                  {s.kind === 'manual' ? ` · ${e.kinds.manual}` : ''}
                </p>
              </div>
              {confirm === s.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="max-w-[40ch] text-sm">{e.restoreConfirm}</p>
                  <button
                    type="button"
                    className="evx-cta evx-cta--small"
                    disabled={busy}
                    onClick={() => void restore(s.id)}
                  >
                    {e.restore}
                  </button>
                  <button
                    type="button"
                    className="evx-cta evx-cta--ghost evx-cta--small"
                    onClick={() => setConfirm(null)}
                  >
                    {t.cancel}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="evx-cta evx-cta--ghost evx-cta--small"
                  disabled={busy}
                  onClick={() => setConfirm(s.id)}
                >
                  {e.restore}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
