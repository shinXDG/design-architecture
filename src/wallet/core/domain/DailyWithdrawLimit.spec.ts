import {
  DAILY_WITHDRAW_LIMIT,
  exceedsDailyLimit,
  startOfVietnamDay,
} from "./DailyWithdrawLimit";

describe("startOfVietnamDay", () => {
  it.each([
    ["2026-01-01T23:59:59+07:00", "2026-01-01T00:00:00+07:00"],
    ["2026-01-02T00:00:00+07:00", "2026-01-02T00:00:00+07:00"],
    ["2026-01-01T06:59:00+07:00", "2026-01-01T00:00:00+07:00"], // ngày UTC vẫn là 31/12
    ["2026-01-01T17:00:00Z", "2026-01-02T00:00:00+07:00"], // 17:00 UTC = 00:00 giờ VN hôm sau
  ])("%s -> %s", (at, expected) => {
    expect(startOfVietnamDay(new Date(at))).toEqual(new Date(expected));
  });
});

describe("exceedsDailyLimit", () => {
  it.each([
    [0, DAILY_WITHDRAW_LIMIT, false], // đúng bằng hạn mức vẫn được
    [0, DAILY_WITHDRAW_LIMIT + 1, true],
    [DAILY_WITHDRAW_LIMIT - 1, 1, false],
    [DAILY_WITHDRAW_LIMIT, 1, true],
  ])("đã rút %i, rút thêm %i -> vượt: %s", (withdrawn, amount, expected) => {
    expect(exceedsDailyLimit(withdrawn, amount)).toBe(expected);
  });
});
