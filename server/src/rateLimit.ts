/** Simple token bucket: `capacity` burst, refills `perSec` tokens per second. */
export class Bucket {
  private tokens: number;
  private last = Date.now();
  constructor(
    private capacity: number,
    private perSec: number,
  ) {
    this.tokens = capacity;
  }
  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.perSec);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

export const LIMITS = {
  click: () => new Bucket(3, 3.5), // ~1 per 300ms
  guess: () => new Bucket(3, 2),
  room: () => new Bucket(3, 0.2), // create/join
  control: () => new Bucket(8, 3), // host settings/start/kick
  any: () => new Bucket(30, 15), // global per-socket flood guard
};

/** Per-IP concurrent connection counter. */
export class ConnCounter {
  private map = new Map<string, number>();
  constructor(private max: number) {}
  add(ip: string): boolean {
    const n = this.map.get(ip) ?? 0;
    if (n >= this.max) return false;
    this.map.set(ip, n + 1);
    return true;
  }
  remove(ip: string) {
    const n = (this.map.get(ip) ?? 1) - 1;
    if (n <= 0) this.map.delete(ip);
    else this.map.set(ip, n);
  }
}
