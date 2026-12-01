/**
 * One Euro filter (Casiez et al. 2012): adaptive low-pass that removes jitter at rest but follows fast
 * motion with very little lag — exactly what punch tracking needs.
 */
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  constructor(
    public minCutoff = 1.6,
    public beta = 0.9,
    public dCutoff = 1.0,
  ) {}

  private static alpha(cutoff: number, dt: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  reset() {
    this.x = null;
  }

  filter(value: number, t: number): number {
    if (this.x === null) {
      this.x = value;
      this.t = t;
      this.dx = 0;
      return value;
    }
    const dt = Math.max(1e-3, t - this.t);
    this.t = t;
    const dxRaw = (value - this.x) / dt;
    const ad = OneEuro.alpha(this.dCutoff, dt);
    this.dx = ad * dxRaw + (1 - ad) * this.dx;
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    const a = OneEuro.alpha(cutoff, dt);
    this.x = a * value + (1 - a) * this.x;
    return this.x;
  }
}

/** Filters a whole landmark array (n floats) with independent One Euro filters. */
export class ArrayFilter {
  private filters: OneEuro[];
  constructor(n: number, minCutoff: number, beta: number) {
    this.filters = Array.from({ length: n }, () => new OneEuro(minCutoff, beta));
  }
  reset() {
    for (const f of this.filters) f.reset();
  }
  apply(src: Float32Array, t: number, out: Float32Array, stride = 1, skip = -1) {
    for (let i = 0; i < src.length; i++) {
      if (skip >= 0 && i % stride === skip) {
        out[i] = src[i];
        continue;
      }
      out[i] = this.filters[i].filter(src[i], t);
    }
    return out;
  }
}
