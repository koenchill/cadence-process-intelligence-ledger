import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { canonicalize } from "../src/canonical.ts";

test("RFC 8785 sample sorts properties and serializes numbers like ECMAScript", () => {
  const sample = JSON.parse(readFileSync(new URL("./rfc8785-sample.json", import.meta.url), "utf8")) as {
    string: string;
  };
  const canonical = canonicalize(sample);
  const expected = `{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":${JSON.stringify(sample.string)}}`;
  assert.equal(canonical, expected);
});

test("appendix B number forms, including minus zero", () => {
  assert.equal(canonicalize(0), "0");
  assert.equal(canonicalize(-0), "0");
  assert.equal(canonicalize(5e-324), "5e-324");
  assert.equal(canonicalize(-5e-324), "-5e-324");
  assert.equal(canonicalize(1.7976931348623157e308), "1.7976931348623157e+308");
  assert.throws(() => canonicalize(Number.NaN), TypeError);
  assert.throws(() => canonicalize(Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => canonicalize("\uD800"), TypeError);
});
