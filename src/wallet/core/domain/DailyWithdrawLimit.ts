// Hạn mức rút mỗi ngày. Hàm thuần: không gọi `new Date()`,
// giờ hiện tại đến từ port Clock nên test được bằng đồng hồ giả.

export const DAILY_WITHDRAW_LIMIT = 10_000_000; // tổng tiền rút tối đa mỗi ngày, mỗi ví

// Việt Nam (Asia/Ho_Chi_Minh) luôn là UTC+7, không có giờ mùa hè,
// nên cộng/trừ 7 tiếng là đủ, không cần thư viện múi giờ.
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Thời điểm 00:00 giờ Việt Nam của ngày chứa `at` (00:00 VN = 17:00 UTC hôm trước). */
export function startOfVietnamDay(at: Date): Date {
  const vnMs = at.getTime() + VN_OFFSET_MS; // đổi sang "đồng hồ" giờ VN
  const vnMidnight = Math.floor(vnMs / DAY_MS) * DAY_MS; // cắt về 00:00
  return new Date(vnMidnight - VN_OFFSET_MS); // đổi ngược lại mốc UTC thật
}

/** true nếu rút thêm `amount` sẽ làm tổng trong ngày vượt hạn mức. */
export function exceedsDailyLimit(withdrawnToday: number, amount: number): boolean {
  return withdrawnToday + amount > DAILY_WITHDRAW_LIMIT;
}
