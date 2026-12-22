export const RELAY_OUTBOX_USE_CASE = Symbol("RelayOutboxUseCase");

export interface RelayResult {
  sent: number; // số email gửi thành công trong lần chạy này
  failed: number; // số lần gửi thất bại trong lần chạy này
}

/** Quét outbox MỘT lần và gửi những email đang chờ. Chỉ relay được gửi email, app HTTP và CLI thì không. */
export interface RelayOutboxUseCase {
  relayOnce(): Promise<RelayResult>;
}
