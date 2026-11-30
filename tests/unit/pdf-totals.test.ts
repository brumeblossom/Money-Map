import { describe, it, expect } from "vitest";
import { getTotalValueFontSize, getSingleAmountFontSize } from "@/components/report/pdf-document";

describe("PDF Totals Font Size Scaling (Prompt 24)", () => {
  it("scales font size correctly for required test values", () => {
    // Exact requested test figures: ₦2,300,000.00, ₦12,500,000.00 and ₦250,000,000.00
    // "up to 10 characters 12pt, up to 13 characters 10pt, up to 16 characters 8.5pt, longer 7.5pt"
    expect(getTotalValueFontSize("₦2,300,000.00")).toBe(10); // 13 chars
    expect(getTotalValueFontSize("₦12,500,000.00")).toBe(8.5); // 14 chars
    expect(getTotalValueFontSize("₦250,000,000.00")).toBe(8.5); // 15 chars
    expect(getTotalValueFontSize("₦50,000.00")).toBe(12); // 10 chars
    expect(getTotalValueFontSize("₦1,250,000,000.00")).toBe(7.5); // 17 chars
  });

  it("scales single entry amount font size", () => {
    expect(getSingleAmountFontSize("₦250,000,000.00")).toBe(22);
    expect(getSingleAmountFontSize("₦100,000.00")).toBe(26);
  });
});
