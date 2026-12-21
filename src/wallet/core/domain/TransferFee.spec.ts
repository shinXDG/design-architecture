import {
  calculateTransferFee,
  TRANSFER_FEE_MAXIMUM,
  TRANSFER_FEE_MINIMUM,
} from "./TransferFee";

describe("calculateTransferFee", () => {
  describe("các mốc trong đề bài", () => {
    it.each([
      [100_000, 2_000], // 0,5% = 500đ, dưới mức tối thiểu
      [400_000, 2_000], // 0,5% = 2.000đ, đúng mức tối thiểu
      [1_234_567, 6_173], // 6.172,835đ, làm tròn lên
      [10_000_000, 50_000], // 0,5% = 50.000đ, đúng mức tối đa
      [20_000_000, 50_000], // 0,5% = 100.000đ, bị chặn ở mức tối đa
    ])("chuyển %i thì phí %i", (amount, fee) => {
      expect(calculateTransferFee(amount)).toBe(fee);
    });
  });

  describe("quanh mức tối thiểu 2.000đ (amount = 400.000)", () => {
    it("ngay dưới: 399.999 -> 2.000 (1.999,995đ làm tròn lên vẫn là 2.000)", () => {
      expect(calculateTransferFee(399_999)).toBe(TRANSFER_FEE_MINIMUM);
    });

    it("ngay trên: 400.001 -> 2.001 (2.000,005đ làm tròn lên)", () => {
      expect(calculateTransferFee(400_001)).toBe(2_001);
    });

    it("số tiền rất nhỏ (1đ) vẫn chịu phí tối thiểu", () => {
      expect(calculateTransferFee(1)).toBe(TRANSFER_FEE_MINIMUM);
    });
  });

  describe("quanh mức tối đa 50.000đ (amount = 10.000.000)", () => {
    it("ngay dưới: 9.999.800 -> 49.999 (vừa tròn, chưa chạm tối đa)", () => {
      expect(calculateTransferFee(9_999_800)).toBe(49_999);
    });

    it("9.999.801 -> 50.000 (49.999,005đ làm tròn lên)", () => {
      expect(calculateTransferFee(9_999_801)).toBe(TRANSFER_FEE_MAXIMUM);
    });

    it("ngay trên: 10.000.001 -> 50.000 (bị chặn ở mức tối đa)", () => {
      expect(calculateTransferFee(10_000_001)).toBe(TRANSFER_FEE_MAXIMUM);
    });

    it("số tiền chuyển tối đa 50.000.000 -> 50.000", () => {
      expect(calculateTransferFee(50_000_000)).toBe(TRANSFER_FEE_MAXIMUM);
    });
  });

  it("phí luôn là số nguyên đồng và nằm trong [2.000, 50.000]", () => {
    for (let amount = 1; amount <= 50_000_000; amount += 9_973) {
      const fee = calculateTransferFee(amount);
      expect(Number.isInteger(fee)).toBe(true);
      expect(fee).toBeGreaterThanOrEqual(TRANSFER_FEE_MINIMUM);
      expect(fee).toBeLessThanOrEqual(TRANSFER_FEE_MAXIMUM);
    }
  });
});
