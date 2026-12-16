// Loads named top-level declarations from the game's inline script in index.html, so tests can run the real
// game code (data, scoring, streaks, daily selection, answer matching) in Node without a browser.
// Usage: const G = load(['PTS', 'LADDER', 'nextStats']);  ->  G.PTS, G.nextStats(...)
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const espree = require('espree');

const html = fs.readFileSync(process.env.GAME_HTML || path.join(__dirname, '..', '..', 'index.html'), 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
const src = m[1];
const ast = espree.parse(src, { ecmaVersion: 2022, range: true });
// The game script is wrapped in one block: { ... }. Index its top-level const/let declarations by name.
const body = ast.body.length === 1 && ast.body[0].type === 'BlockStatement' ? ast.body[0].body : ast.body;
const decls = new Map();
for (const node of body) {
  if (node.type !== 'VariableDeclaration') continue;
  for (const d of node.declarations) {
    if (d.id.type === 'Identifier') decls.set(d.id.name, `${node.kind === 'let' ? 'var' : 'var'} ${src.slice(d.range[0], d.range[1])};`);
  }
}

function load(names, globals = {}) {
  const ctx = vm.createContext({ Math, JSON, Date, Object, Array, Set, Map, String, Number, console, ...globals });
  for (const n of names) {
    if (!decls.has(n)) throw new Error(`index.html has no top-level declaration named ${n}`);
    vm.runInContext(decls.get(n), ctx, { filename: `index.html#${n}` });
  }
  return ctx;
}
module.exports = { load, has: (n) => decls.has(n) };
