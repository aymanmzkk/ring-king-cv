import { ArrayFilter } from './filters';
import { NUM_LANDMARKS, type PoseSample } from './types';

/** One Euro smoothing for a whole pose (image + world landmarks). Visibility values pass through. */
export class PoseSmoother {
  private img = new ArrayFilter(NUM_LANDMARKS * 4, 1.8, 6);
  private wld = new ArrayFilter(NUM_LANDMARKS * 3, 1.8, 2.5);

  reset() {
    this.img.reset();
    this.wld.reset();
  }

  apply(s: PoseSample): PoseSample {
    const image = new Float32Array(s.image.length);
    const world = new Float32Array(s.world.length);
    this.img.apply(s.image, s.t, image, 4, 3);
    this.wld.apply(s.world, s.t, world);
    return { t: s.t, image, world };
  }
}
