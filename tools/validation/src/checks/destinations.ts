import { fullFormats } from "ajv-formats/dist/formats";
import type { Diagnostic } from "../core/types";
import { fields, type RecordCheck } from "../fedramp/records";
import { webURL } from "../fedramp/url";

export const destinations: RecordCheck = ({ source, rules }) => {
  const issues: Diagnostic[] = [];
  const email = fullFormats.email;
  if (!(email instanceof RegExp)) throw new Error("Missing email format validator.");
  const inspect = (pointer: string, target: unknown, method: unknown) => {
    if (typeof target !== "string") return;
    if (method === "email") {
      if (email.test(target)) return;
    } else if (method === "web" || method === "form") {
      try {
        webURL(target);
        return;
      } catch {
        // Report syntax only. Reachability belongs to the host.
      }
    } else return; // update and varies can be instructions.
    const expected = method === "email" ? "email address" : "HTTP(S) URL";
    issues.push({
      code: "invalid-destination",
      severity: "error",
      at: source.at(pointer),
      actual: target,
      expected,
      message: "Invalid " + method + " destination.",
      correction: "Supply a valid " + expected + ".",
    });
  };
  for (const rule of rules) {
    const list = rule.fields.notification;
    if (!Array.isArray(list)) continue;
    for (const [i, item] of list.entries()) {
      const { method, target } = fields(item);
      inspect(rule.pointer + "/notification/" + i + "/target", target, method);
    }
  }
  for (const { pointer, value } of source.strings)
    if (pointer.endsWith("/effective/signup_url")) inspect(pointer, value, "web");
  return issues;
};
