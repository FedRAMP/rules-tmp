import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { unregistered } from "../../validation/tests/registration";
import "./enrichment.test";
import "./integration.test";
import "./links.test";
import "./full.test";
import "./release.test";
import "./reports.test";

test("every host test is statically imported in ci/tests/suite.test.ts", () => {
  expect(unregistered(resolve(import.meta.dir, "../.."), import.meta.path, ["validation"])).toEqual(
    [],
  );
});
