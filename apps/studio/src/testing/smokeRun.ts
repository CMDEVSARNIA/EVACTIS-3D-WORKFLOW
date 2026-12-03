/**
 * Browser e2e build ONLY (`vite build --mode e2e`; never part of the desktop app, see
 * main.tsx): runs the desktop smoke flow on the in-memory backend, so the steps behind
 * `--smoke-import <file> --smoke-preview` can be tested in Playwright.
 *
 * `index.html?smoke-import=<fixture path>[&smoke-preview]` starts it; the report the
 * desktop app would write lands in `window.__evxSmoke`.
 */
import type { AppInfo, SmokeExtra } from '@evactis-3dworkflow/desktop-bridge';

declare global {
  interface Window {
    /** Read by the e2e tests: what a desktop smoke run would have reported. */
    __evxSmoke?: SmokeExtra;
  }
}

export function e2eSmokeRun(): { info: AppInfo; report: (r: SmokeExtra) => void } | null {
  const q = new URLSearchParams(location.search);
  const file = q.get('smoke-import');
  if (!file) return null;
  return {
    info: {
      name: 'EVACTIS 3DWORKFLOW Studio',
      version: '0.0.0-e2e',
      publisher: 'Evactis',
      identifier: 'ca.evactis.3dworkflow.studio',
      openPath: null,
      smokeTest: true,
      smokeImport: file,
      smokePreview: q.has('smoke-preview'),
      smokePassphrase: null,
    },
    report: (r) => {
      window.__evxSmoke = { checks: r.checks ?? [], error: r.error, previewLit: r.previewLit };
    },
  };
}
