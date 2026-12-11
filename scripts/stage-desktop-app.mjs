/** Stage the static renderer and compiled desktop, not the full web dependency tree. */
import fs from "node:fs";
import path from "node:path";
import { isBuiltin } from "node:module";
import ts from "typescript";

const root = process.cwd();
const stage = path.join(root, "desktop-stage");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const zodRoot = path.join(root, "node_modules", "zod");
const zod = JSON.parse(fs.readFileSync(path.join(zodRoot, "package.json"), "utf8"));
const runtime = new Set(["zod"]);
function walk(dir, visit) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file, visit);
    else if (entry.isFile()) visit(file);
  }
}
// Check actual compiled imports before trimming. New external runtime dependencies
// require explicit staging changes; dynamic require is not permitted to escape.
for (const area of ["main", "shared"]) {
  walk(path.join(root, "electron/dist", area), (file) => {
    if (!file.endsWith(".js")) return;
    const ast = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    function inspect(node) {
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
        const arg = node.arguments[0];
        if (!arg || !ts.isStringLiteral(arg)) throw new Error("Dynamic desktop import in " + file);
        const name = arg.text;
        if (!name.startsWith(".") && !isBuiltin(name) && name !== "electron" &&
            !runtime.has(name.split("/")[0])) throw new Error("Unstaged desktop dependency: " + name);
      }
      ts.forEachChild(node, inspect);
    }
    inspect(ast);
  });
}
if (zod.name !== "zod" || Object.keys(zod.dependencies || {}).length) throw new Error("Zod runtime layout changed; review staged dependencies");
if (!fs.existsSync(path.join(root, "out", "index.html"))) throw new Error("Missing static renderer output");
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
fs.cpSync(path.join(root, "out"), path.join(stage, "out"), { recursive: true });
fs.cpSync(path.join(root, "electron/dist"), path.join(stage, "electron/dist"), { recursive: true });
fs.mkdirSync(path.join(stage, "node_modules"), { recursive: true });
fs.cpSync(zodRoot, path.join(stage, "node_modules/zod"), { recursive: true, dereference: true });
const app = { ...manifest, dependencies: { zod: zod.version } };
delete app.devDependencies;
delete app.scripts;
fs.writeFileSync(path.join(stage, "package.json"), JSON.stringify(app, null, 2) + "\n");

// Preserve supplied license/notice files of installed JavaScript packages,
// including renderer build dependencies, rather than deleting notice evidence.
// This inventory is not a legal clearance or a claim every package is shipped.
const modules = path.join(root, "node_modules");
const seen = new Set();
const notices = [];
function collect(packagePath) {
  const real = fs.realpathSync(packagePath);
  if (!real.startsWith(fs.realpathSync(modules) + path.sep) || seen.has(real)) return;
  seen.add(real);
  const packageFile = path.join(real, "package.json");
  if (!fs.existsSync(packageFile)) return;
  const item = JSON.parse(fs.readFileSync(packageFile, "utf8"));
  if (typeof item.name !== "string" || typeof item.version !== "string") return;
  const safe = (item.name + "@" + item.version).replace(/[^a-zA-Z0-9._@-]/g, "_");
  const files = [];
  for (const entry of fs.readdirSync(real, { withFileTypes: true })) {
    if (!entry.isFile() || !/^(licen[cs]e|copying|notice|copyright)([._-]|$)/i.test(entry.name)) continue;
    const target = path.join(stage, "notices", "javascript", safe, entry.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(real, entry.name), target);
    files.push(entry.name);
  }
  notices.push({ name: item.name, version: item.version, files });
  const nested = path.join(real, "node_modules");
  if (fs.existsSync(nested)) scanModules(nested);
}
function scanModules(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (!(entry.isDirectory() || entry.isSymbolicLink())) continue;
    if (entry.name.startsWith("@")) {
      for (const child of fs.readdirSync(full)) collect(path.join(full, child));
    } else collect(full);
  }
}
scanModules(modules);
fs.mkdirSync(path.join(stage, "notices"), { recursive: true });
fs.writeFileSync(path.join(stage, "notices", "javascript-inventory.json"),
  JSON.stringify({ scope: "Installed build packages; not a packaged SBOM or license clearance", packages: notices }, null, 2));
console.log("Staged static renderer + desktop runtime: Zod " + zod.version + "; " + notices.length + " package notice records.");
