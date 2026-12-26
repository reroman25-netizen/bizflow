// Check newly introduced declarations while allowing the pre-migration UI.
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const postcss = require("postcss");

const base = process.argv[2] ?? "origin/main";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const paths = new Set([
  ...git("diff", "--name-only", "--diff-filter=ACMR", base).split("\n"),
  ...git("ls-files", "--others", "--exclude-standard").split("\n"),
]);
const movedBaselines = new Map();
for (const entry of git("diff", "--name-status", "-M", "-C", base).trim().split("\n")) {
  const [status, previous, current] = entry.split("\t");
  if (/^R\d+$|^C100$/.test(status) && previous && current) {
    movedBaselines.set(current, previous);
  }
}
const shared = /^(components\/ui\/|app\/design-system\/)/;
const basis = /^(app|components)\//;
const uiName = /^(?:[A-Z][a-zA-Z0-9]*)?(?:Button|Card|Dialog|BottomSheet|Sheet|Input|Select|Checkbox|Radio|Switch|Navigation)$/;
const palette = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i;

function findings(file, content) {
  const counts = new Map();
  const add = (key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  if (file.endsWith(".css")) {
    postcss.parse(content).walkDecls(({ prop, value }) => {
      if (/color|background|border|^--/.test(prop) && palette.test(value)) add(prop + ": " + value);
    });
  } else {
    const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
    function visit(node) {
      if ((ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
          node.name && ts.isIdentifier(node.name) && /^[A-Z]/.test(node.name.text) &&
          uiName.test(node.name.text)) {
        add("локальный компонент " + node.name.text);
      }
      if (ts.isJsxAttribute(node) && node.name.getText(source) === "className" &&
          node.initializer && /(?:bg|text|border|ring)-\[#[0-9a-f]{3,8}\]/i.test(node.initializer.getText(source))) {
        add("локальный цвет " + node.initializer.getText(source));
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return counts;
}

let failed = false;
for (const file of paths) {
  if (!basis.test(file) || shared.test(file) || !/\.(tsx|jsx|css)$/.test(file)) continue;
  let before = "";
  const previous = movedBaselines.get(file) ?? file;
  if (git("ls-tree", "--name-only", base, "--", previous).trim()) before = git("show", base + ":" + previous);
  const baseline = findings(file, before);
  for (const [key, count] of findings(file, readFileSync(file, "utf8"))) {
    if (count > (baseline.get(key) ?? 0)) {
      console.error(file + " — " + key);
      failed = true;
    }
  }
}
if (failed) process.exitCode = 1;
else console.log("TIYIN UI: новых локальных дублей и цветов не обнаружено");
