/**
 * Renders one cube face (or the preview) of one scene, in a worker thread, so the
 * generator uses every core. Receives { sceneId, face, size }, returns RGB bytes.
 */
import { parentPort } from 'node:worker_threads';
import { facePixelDirection, type Face } from '../../viewer/src/panorama/cube.ts';
import { sceneDef, world } from './building.ts';
import { dir, renderImage, tracer } from './render.ts';

const t = tracer(world());

parentPort!.on('message', (job: { sceneId: string; face: Face | 'preview'; size: number }) => {
  const cam = sceneDef(job.sceneId).camera;
  const rgb =
    job.face === 'preview'
      ? renderImage(t, cam, job.size * 2, job.size, (x, y) =>
          dir(-180 + (360 * x) / (job.size * 2), 90 - (180 * y) / job.size),
        )
      : renderImage(t, cam, job.size, job.size, (x, y) =>
          facePixelDirection(job.face as Face, job.size, x - 0.5, y - 0.5),
        );
  parentPort!.postMessage({ ...job, rgb }, [rgb.buffer as ArrayBuffer]);
});
