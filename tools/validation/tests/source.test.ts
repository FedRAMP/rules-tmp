import { expect, test } from "bun:test";
import { controlReferences } from "../src/checks/controls";
import { destinations } from "../src/checks/destinations";
import { webNames } from "../src/checks/metadata";
import { check, document, index } from "./fixtures";

test("metadata follows the configured role even when a pilot has no local CTL", async () => {
  const base = document(),
    pilot = document(true);
  Reflect.deleteProperty(pilot, "CTL");
  expect((await check(base, pilot)).result.findings).toEqual([]);
  base.info.meta.generated = pilot.info.meta.generated = true;
  base.info.meta.overlay = true;
  for (const overlay of [false, undefined]) {
    Object.assign(pilot.info.meta, { overlay });
    const { result } = await check(base, pilot);
    expect(result.findings).toHaveLength(4);
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          at: expect.objectContaining({ sourceId: "extra" }),
          code: "source-overlay",
          expected: true,
        }),
        expect.objectContaining({
          at: expect.objectContaining({ sourceId: "main" }),
          code: "source-overlay",
          expected: false,
        }),
      ]),
    );
    expect(
      result.findings.filter((f) => f.code === "source-generated").map((f) => f.at.sourceId),
    ).toEqual(["extra", "main"]);
  }
});

test("web names share one namespace per document and require lowercase slugs", () => {
  const data = document();
  data.FRD.info.web_name = data.FRR.ABC.info.web_name = data.KSI.ABC.web_name = "2026-rules";
  expect(webNames(index(data))).toMatchObject(
    ["/FRR/ABC/info/web_name", "/KSI/ABC/web_name"].map((pointer) => ({
      code: "duplicate-web-name",
      at: { pointer },
      related: [{ pointer: "/FRD/info/web_name" }],
    })),
  );
  for (const slug of ["abc-", "-abc", "a--b", "a_b", "Alpha", "a/b"]) {
    data.FRD.info.web_name = slug;
    expect(webNames(index({ FRD: data.FRD }))).toMatchObject([
      { code: "invalid-web-name", actual: slug },
    ]);
  }
});

test("control references allow families outside CTL and parameter IDs are local to one array", () => {
  const d = document();
  const ids = ["pm-1", "pt-1", "ac-2.11"];
  Object.assign(d.FRR.ABC.data.all.DEF["ABC-DEF-ONE"], { controls: ids });
  Object.assign(d.KSI.ABC.indicators["KSI-ABC-ONE"], { controls: ids });
  const entry = d.CTL.AC["AC-01"];
  const parameters = [{ parameterId: "p", value: "one" }];
  for (const item of [
    entry,
    entry.varies_by_class.b,
    entry.varies_by_class.d,
    d.CTL.AC["AC-01-01"],
  ])
    Object.assign(item, { parameters: [...parameters] });
  expect(controlReferences(index(d))).toEqual([]);
  ids.push("ac-02", "au-3.01", "zz-5");
  const pair = [...parameters, { parameterId: "p", value: "two" }];
  Object.assign(entry, { parameters: pair });
  Object.assign(entry.varies_by_class.b, { parameters: pair });
  const issues = controlReferences(index(d));
  expect(issues.slice(0, 6).map((i) => i.actual)).toEqual([...ids.slice(3), ...ids.slice(3)]);
  expect(issues.slice(6)).toMatchObject(
    ["/CTL/AC/AC-01", "/CTL/AC/AC-01/varies_by_class/b"].map((p) => ({
      code: "duplicate-parameter",
      at: { pointer: p + "/parameters/1/parameterId" },
      related: [{ pointer: p + "/parameters/0/parameterId" }],
    })),
  );
});

test("offline notification methods select the target syntax and signup links include framework blocks", () => {
  const d = document();
  const list = ["web", "form", "email", "update", "varies"].map((method, i) => ({
    method,
    target:
      ["https://example.gov", "http://example.gov/form", "user+tag@example.gov"][i] ??
      "Contact us.",
  }));
  Object.assign(d.FRR.ABC.data.all.DEF["ABC-DEF-ONE"], { notification: list });
  const effective = { signup_url: "https://example.gov/subscribe" };
  Object.assign(d.FRD.info, { effective });
  Object.assign(d.FRR.ABC.info, { "20x": { effective } });
  expect(destinations(index(d))).toEqual([]);
  effective.signup_url = "subscribe";
  list[0]!.target = "ftp://example.gov";
  list[1]!.target = "https:///bad";
  list[2]!.target = "mailto:help@example.gov";
  expect(destinations(index(d)).map((i) => i.at.pointer)).toEqual([
    ...[0, 1, 2].map((i) => "/FRR/ABC/data/all/DEF/ABC-DEF-ONE/notification/" + i + "/target"),
    "/FRD/info/effective/signup_url",
    "/FRR/ABC/info/20x/effective/signup_url",
  ]);
});
