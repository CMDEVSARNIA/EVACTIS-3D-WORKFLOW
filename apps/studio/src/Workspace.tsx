/**
 * An open project: the document store (undo/redo, autosave), the project header and
 * its sections — Tour, Floors, Safety, Content, Training, Skin, Media and Versions.
 */
import lockupUrl from '@evactis-3dworkflow/brand/product-lockup.svg?url';
import plateUrl from '@evactis-3dworkflow/brand/product-lockup-plate.svg?url';
import type { Environment } from '@evactis-3dworkflow/schema';
import type { Viewer } from '@evactis-3dworkflow/viewer';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ICONS, ToolIcon } from './AppControls.tsx';
import { api, type AssetRecord, type ProjectInfo } from './api.ts';
import { FloorsEditor } from './editor/FloorsEditor.tsx';
import { ContentEditor } from './editor/ContentEditor.tsx';
import { SafetyEditor } from './editor/SafetyEditor.tsx';
import { SkinEditor } from './editor/SkinEditor.tsx';
import { TrainingEditor } from './editor/TrainingEditor.tsx';
import { PackageDialog } from './editor/PackageDialog.tsx';
import * as ops from './editor/ops.ts';
import { DocumentStore } from './editor/store.ts';
import { TourEditor } from './editor/TourEditor.tsx';
import { refusal, useDocument } from './editor/useDocument.ts';
import { Versions } from './editor/Versions.tsx';
import type { Lang, Strings } from './i18n.ts';
import { Library, type SmokeResult } from './Library.tsx';
import { samplePreview } from './smokePreview.ts';

type Tab = 'tour' | 'floors' | 'safety' | 'content' | 'training' | 'skin' | 'media' | 'versions';
/** Smoke runs: how long the Tour preview may take to start before the run fails. */
const SMOKE_PREVIEW_START_MS = 120_000;

const TABS: Tab[] = [
  'tour',
  'floors',
  'safety',
  'content',
  'training',
  'skin',
  'media',
  'versions',
];

/** Text fields keep their own undo (Ctrl+Z while typing undoes typing). */
function isTextField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

export function Workspace({
  t,
  lang,
  project,
  environment,
  onClose,
  controls,
  initialImport,
  onSmoke,
  smokePreview = false,
}: {
  t: Strings;
  lang: Lang;
  project: ProjectInfo;
  environment: Environment;
  onClose: () => void;
  /** Language, theme, interface size and full screen (AppControls). */
  controls?: ReactNode;
  initialImport?: string[];
  onSmoke?: (r: SmokeResult) => void;
  /**
   * Smoke runs: once the import is in the library, add it as a scene, show it in the
   * Tour preview and report how much of the preview is drawn.
   */
  smokePreview?: boolean;
}) {
  const e = t.editor;
  const [store] = useState(
    () =>
      new DocumentStore(environment, {
        save: (json) => api.saveProject(json),
        snapshot: () => api.snapshot('Autosave', true),
      }),
  );
  const doc = useDocument(store);
  const [tab, setTab] = useState<Tab>(() =>
    initialImport?.length || environment.scenes.length === 0 ? 'media' : 'tour',
  );
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [closing, setClosing] = useState(false);

  useEffect(() => () => store.dispose(), [store]);

  // Smoke runs with a preview check: the import's checks, waiting for the Tour preview.
  const smokeRun = useRef<{ checks: string[]; started: number } | null>(null);
  function librarySmoke(r: SmokeResult) {
    if (!smokePreview || r.error || !r.asset) return onSmoke?.(r);
    const asset = r.asset;
    try {
      store.edit(e.labels.addScenes, (d) => ops.addScene(d, asset));
    } catch (err) {
      return onSmoke?.({ checks: r.checks, error: `could not add the scene: ${refusal(err)}` });
    }
    smokeRun.current = { checks: r.checks, started: performance.now() };
    setTab('tour');
  }
  // Stable for the library (its import callbacks depend on it).
  const latestSmoke = useRef(librarySmoke);
  latestSmoke.current = librarySmoke;
  const onLibrarySmoke = useCallback((r: SmokeResult) => latestSmoke.current(r), []);
  async function previewReady(v: Viewer) {
    const run = smokeRun.current;
    if (!run) return;
    smokeRun.current = null;
    try {
      const lit = await samplePreview(v);
      const seconds = ((performance.now() - run.started) / 1000).toFixed(1);
      onSmoke?.({
        checks: [
          ...run.checks,
          `Tour preview (WebGL) drew the scene ${v.sceneId}: ${(lit * 100).toFixed(1)} % of pixels lit, ${seconds} s after it was added`,
        ],
        previewLit: lit,
      });
    } catch (err) {
      onSmoke?.({ checks: run.checks, error: `could not sample the Tour preview: ${String(err)}` });
    }
  }
  useEffect(() => {
    if (tab !== 'tour' || !smokeRun.current) return;
    const timer = setTimeout(() => {
      const run = smokeRun.current;
      if (!run) return;
      smokeRun.current = null;
      onSmoke?.({
        checks: run.checks,
        error: `the Tour preview did not start within ${SMOKE_PREVIEW_START_MS / 1000} s`,
      });
    }, SMOKE_PREVIEW_START_MS);
    return () => clearTimeout(timer);
  }, [tab, onSmoke]);
  useEffect(() => {
    void api.listLibrary().then((l) => setAssets(l.assets));
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || isTextField(ev.target)) return;
      const k = ev.key.toLowerCase();
      if (k === 'z' && !ev.shiftKey) store.undo();
      else if (k === 'y' || (k === 'z' && ev.shiftKey)) store.redo();
      else return;
      ev.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  async function close() {
    setClosing(true);
    try {
      await store.flush();
    } finally {
      setClosing(false);
    }
    // An unsaved (invalid or failed) document stays open so nothing is lost silently.
    if (store.getState().status === 'saved') onClose();
  }

  const statusText =
    doc.status === 'invalid' || doc.status === 'error'
      ? e.status[doc.status] + (doc.problem ?? '')
      : e.status[doc.status];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* One slim bar (brand, project, actions, app controls) over the section tabs. */}
      <header className="evx-projectbar">
        <div className="evx-appbar">
          {/* On the dark theme the lockup sits on its paper plate (brand rule). */}
          <img src={plateUrl} alt="EVACTIS 3DWORKFLOW" className="evx-appbar__lockup--dark" />
          <img src={lockupUrl} alt="EVACTIS 3DWORKFLOW" className="evx-appbar__lockup--light" />
          <span className="evx-appbar__divider" aria-hidden="true" />
          <div className="evx-appbar__project">
            <h1 className="evx-appbar__name" data-testid="project-name" title={project.name}>
              {project.name}
            </h1>
            <p
              role="status"
              className={`evx-save evx-save--${doc.status}`}
              data-testid="save-status"
              data-status={doc.status}
            >
              {statusText}
            </p>
          </div>
          <div className="evx-appbar__actions">
            <button
              type="button"
              className="evx-tool"
              disabled={!doc.undoLabel}
              aria-label={e.undo}
              title={doc.undoLabel ? e.undoWhat(doc.undoLabel) : e.nothingToUndo}
              aria-keyshortcuts="Control+Z"
              onClick={() => store.undo()}
            >
              <ToolIcon d={ICONS.undo} />
            </button>
            <button
              type="button"
              className="evx-tool"
              disabled={!doc.redoLabel}
              aria-label={e.redo}
              title={doc.redoLabel ? e.redoWhat(doc.redoLabel) : e.nothingToRedo}
              aria-keyshortcuts="Control+Y"
              onClick={() => store.redo()}
            >
              <ToolIcon d={ICONS.redo} />
            </button>
            <PackageDialog t={t} lang={lang} env={doc.env} />
            <span className="evx-appbar__divider" aria-hidden="true" />
            {controls}
            <span className="evx-appbar__divider" aria-hidden="true" />
            <button
              type="button"
              className="evx-tool"
              disabled={closing}
              onClick={() => void close()}
            >
              <ToolIcon d={ICONS.close} />
              {t.closeProject}
            </button>
          </div>
        </div>
        <div className="evx-tabbar" role="tablist" aria-label={e.tabsLabel}>
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-controls={`panel-${id}`}
              aria-selected={tab === id}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(ev) => {
                const d = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
                if (!d) return;
                const next = TABS[(TABS.indexOf(id) + d + TABS.length) % TABS.length]!;
                setTab(next);
                document.getElementById(`tab-${next}`)?.focus();
              }}
            >
              {e.tabs[id]}
            </button>
          ))}
        </div>
      </header>

      <div
        role="tabpanel"
        id={`panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
        className="flex min-h-0 flex-1 flex-col overflow-auto"
      >
        {tab === 'tour' && (
          <TourEditor
            t={t}
            lang={lang}
            store={store}
            doc={doc}
            project={project}
            assets={assets}
            onOpenMedia={() => setTab('media')}
            onPreviewReady={smokePreview ? (v) => void previewReady(v) : undefined}
          />
        )}
        {tab === 'floors' && (
          <FloorsEditor
            t={t}
            lang={lang}
            store={store}
            doc={doc}
            project={project}
            assets={assets}
            onAssetsChanged={() => void api.listLibrary().then((l) => setAssets(l.assets))}
          />
        )}
        {tab === 'safety' && (
          <SafetyEditor t={t} lang={lang} store={store} doc={doc} project={project} />
        )}
        {tab === 'content' && (
          <ContentEditor
            t={t}
            lang={lang}
            store={store}
            doc={doc}
            project={project}
            assets={assets}
            onAssetsChanged={() => void api.listLibrary().then((l) => setAssets(l.assets))}
          />
        )}
        {tab === 'training' && (
          <TrainingEditor t={t} lang={lang} store={store} doc={doc} project={project} />
        )}
        {tab === 'skin' && (
          <SkinEditor
            t={t}
            lang={lang}
            store={store}
            doc={doc}
            project={project}
            onAssetsChanged={() => void api.listLibrary().then((l) => setAssets(l.assets))}
          />
        )}
        {tab === 'media' && (
          <Library
            t={t}
            lang={lang}
            project={project}
            onChange={setAssets}
            initialImport={initialImport}
            onSmoke={onSmoke && onLibrarySmoke}
          />
        )}
        {tab === 'versions' && <Versions t={t} lang={lang} store={store} />}
      </div>
    </div>
  );
}
