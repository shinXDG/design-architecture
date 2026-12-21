import { Clock } from "../../../core/ports/out/Clock";

/** Đồng hồ thật của hệ thống. Test dùng đồng hồ giả thay cho class này. */
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
