export const TRANSFER_FEE_PERCENT = 0.005; // phí chuyển tiền 0,5%
export const TRANSFER_FEE_MINIMUM = 2_000; // phí tối thiểu
export const TRANSFER_FEE_MAXIMUM = 50_000; // phí tối đa

/**
 * Phí chuyển tiền: 0,5% số tiền, làm tròn lên đến đồng,
 * kẹp trong khoảng [2.000đ, 50.000đ]. Hàm thuần, không phụ thuộc DB.
 */
export function calculateTransferFee(amount: number): number {
  return Math.min(
    Math.max(Math.ceil(amount * TRANSFER_FEE_PERCENT), TRANSFER_FEE_MINIMUM),
    TRANSFER_FEE_MAXIMUM,
  );
}
