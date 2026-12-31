import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { execFileSync } from "node:child_process";

// Match Vercel's unbundled Node middleware layout, including native ESM resolution.
const project = process.cwd();
const output = mkdtempSync(resolve(project, ".datafast-proxy-check-"));
const copied = new Set();
function compile(source) {
  if (copied.has(source)) return;
  copied.add(source);
  const text = readFileSync(source, "utf8");
  const target = resolve(output, relative(project, source).replace(/\.ts$/, ".js"));
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, stripTypeScriptTypes(text));
  for (const match of text.matchAll(/^import .* from ["'](\.[^"']+)["'];?$/gm)) {
    const dependency = match[1].endsWith(".js")
      ? match[1].replace(/\.js$/, ".ts")
      : match[1] + ".ts";
    compile(resolve(dirname(source), dependency));
  }
}
try {
  compile(resolve(project, "proxy.ts"));
  writeFileSync(resolve(output, "package.json"), '{"type":"module"}');
  writeFileSync(resolve(output, "check.mjs"), `
    import assert from "node:assert/strict";
    import proxy from "./proxy.js";
    globalThis.fetch = () => { throw Error("Unexpected external request in routing check"); };
    for (const path of ["/", "/robots.txt", "/sitemap.xml", "/private/account"]) {
      const response = await proxy(new Request("https://example.invalid" + path, {
        headers: { "user-agent": "PortfolioMeasurementCheck" },
      }));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-middleware-next"), "1");
    }
  `);
  execFileSync(process.execPath, [resolve(output, "check.mjs")], { stdio: "pipe" });
  assert.ok(copied.size > 1, "Configuration module must be tested with its real emitted path");
  console.log("Verified native ESM middleware loading and plain request passthrough.");
} finally {
  rmSync(output, { recursive: true });
}
