import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  missAmountLtvGap,
  missAmountRetentionGap,
} from "../../docs/js/retention-value.js";

describe("missAmountLtvGap (A)", () => {
  it("matches hand calc", () => {
    assert.equal(missAmountLtvGap({ targetLtv: 50000, actualLtv: 40000, count: 10 }), 100000);
    assert.equal(missAmountLtvGap({ targetLtv: 50000, actualLtv: 60000, count: 10 }), 0);
    assert.equal(missAmountLtvGap({ targetLtv: 50000, actualLtv: 40000, count: 0 }), 0);
  });
});

describe("missAmountRetentionGap (B)", () => {
  it("matches hand calc", () => {
    assert.equal(
      missAmountRetentionGap({ targetRate: 0.55, actualRate: 0.4, count: 100, ltv: 20000 }),
      300000
    );
    assert.equal(
      missAmountRetentionGap({ targetRate: 0.55, actualRate: 0.6, count: 100, ltv: 20000 }),
      0
    );
    assert.equal(
      missAmountRetentionGap({ targetRate: 0.5, actualRate: 0.4, count: 25, ltv: 12000 }),
      30000
    );
  });
});
