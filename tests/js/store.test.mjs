import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import {
  _resetForTest,
  defaultPeriod,
  emptyFilters,
  getFilters,
  hydrate,
  isDefaultPeriod,
} from "../../docs/js/store.js";

describe("hydrate default period (U-2)", () => {
  beforeEach(() => {
    _resetForTest();
    globalThis.localStorage = {
      _d: {},
      getItem(k) {
        return this._d[k] ?? null;
      },
      setItem(k, v) {
        this._d[k] = String(v);
      },
    };
    globalThis.location = { search: "", pathname: "/explore.html", hash: "" };
    globalThis.history = { replaceState() {} };
  });

  it("sets from/to to periodMax when unset", () => {
    hydrate({
      dims: { period: { min: "2024-09-01", max: "2026-07-31" } },
      params: {},
    });
    const f = getFilters();
    assert.equal(f.from, "2026-07");
    assert.equal(f.to, "2026-07");
    assert.equal(isDefaultPeriod(f, "2026-07"), true);
  });

  it("defaultPeriod returns latest month for both ends", () => {
    assert.deepEqual(defaultPeriod("2026-07"), { from: "2026-07", to: "2026-07" });
  });

  it("emptyFilters starts blank before hydrate", () => {
    const f = emptyFilters();
    assert.equal(f.from, "");
    assert.equal(f.to, "");
  });

  it("ignores stored from/to and uses latest month (P1-5)", () => {
    globalThis.localStorage.setItem(
      "kutsuki-explore-filters-v2",
      JSON.stringify({
        from: "2025-01",
        to: "2025-06",
        axis: ["隣の2院"],
        dept: [],
        clinic: [],
        dist: [],
        visitType: "all",
        compare: false,
        fromB: "",
        toB: "",
      })
    );
    hydrate({
      dims: { period: { min: "2024-09-01", max: "2026-07-31" } },
      params: {},
    });
    const f = getFilters();
    assert.equal(f.from, "2026-07");
    assert.equal(f.to, "2026-07");
    assert.deepEqual(f.axis, ["隣の2院"]);
  });
});
