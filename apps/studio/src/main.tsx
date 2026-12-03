import './index.css';
import {
  appInfo,
  fullScreenKey,
  reportSmoke,
  watchNetwork,
  type SmokeExtra,
} from '@evactis-3dworkflow/desktop-bridge';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

const blocked = watchNetwork();
fullScreenKey();
// The browser e2e build can run the smoke flow too (testing/smokeRun.ts); never shipped.
const e2eSmoke =
  import.meta.env.MODE === 'e2e' ? (await import('./testing/smokeRun.ts')).e2eSmokeRun() : null;
const info = e2eSmoke?.info ?? (await appInfo());
let smokeDone: (r: SmokeExtra) => void = () => {};
const smoke = new Promise<SmokeExtra>((resolve) => (smokeDone = resolve));
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App info={info} onSmoke={smokeDone} />
  </StrictMode>,
);
// A plain smoke run reports once rendered; a --smoke-import run waits for the import
// (and, with --smoke-preview, for the Tour preview to be sampled).
if (e2eSmoke) e2eSmoke.report(await smoke);
else await reportSmoke(info, blocked, info?.smokeImport ? await smoke : {});
