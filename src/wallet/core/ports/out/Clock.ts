export const CLOCK = Symbol("Clock");

/** Nguồn thời gian. Code thật dùng SystemClock (adapters/out/clock), test dùng đồng hồ giả. */
export interface Clock {
  now(): Date;
}
