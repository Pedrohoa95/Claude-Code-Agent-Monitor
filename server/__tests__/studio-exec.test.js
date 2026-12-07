/**
 * Testes da execução sob clique do studio (testes do projeto e servidor de dev).
 * Personalização local da cópia de teste.
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-exec-"));
const registry = path.join(dir, "GAME_PROJECTS.json");
fs.writeFileSync(
  registry,
  JSON.stringify({
    projetos: [
      { id: "ok", pasta: dir, comandoTeste: 'node -e "console.log(\'tudo-ok\')"' },
      { id: "sem-pasta", pasta: path.join(dir, "nao-existe"), comandoTeste: "node -v" },
      { id: "nota", pasta: dir, notaTestes: path.join(dir, "vault", "TESTS.md"), comandoTeste: "node saida.js" },
      { id: "fora", pasta: dir, notaTestes: path.join(dir, "FORA.md"), comandoTeste: "node -v" },
    ],
  }),
);
process.env.STUDIO_PROJECTS_PATH = registry;
process.env.STUDIO_VAULT_ROOT = path.join(dir, "vault");
fs.mkdirSync(path.join(dir, "vault"));
const NOTA = [
  "# Testes",
  "",
  "## Execuções registradas",
  "| Data | Comando | Resultado | Commit |",
  "|---|---|---|---|",
  "| 2026-01-01 | `x` | ok | `abc` |",
  "",
  "Texto depois.",
  "",
  "## Outra",
  "fim",
  "",
].join("\r\n");
fs.writeFileSync(path.join(dir, "vault", "TESTS.md"), NOTA);
fs.writeFileSync(path.join(dir, "FORA.md"), "intocado");
fs.writeFileSync(
  path.join(dir, "saida.js"),
  'console.log("ℹ tests 2\\nℹ pass 2\\nℹ fail 0\\nℹ duration_ms 12.5")',
);
const studio = require("../routes/studio");

let server;
let base;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/studio", studio);
  await new Promise((r) => (server = app.listen(0, "127.0.0.1", r)));
  base = `http://127.0.0.1:${server.address().port}/api/studio`;
});
after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("POST test is refused from a foreign origin", async () => {
  const r = await fetch(`${base}/projects/ok/test`, { method: "POST", headers: { Origin: "https://evil.example" } });
  assert.equal(r.status, 403);
});

test("POST test rejects unknown projects and missing folders", async () => {
  assert.equal((await fetch(`${base}/projects/x/test`, { method: "POST" })).status, 404);
  assert.equal((await fetch(`${base}/projects/sem-pasta/test`, { method: "POST" })).status, 400);
});

const json = (method, body, headers = {}) => ({
  method,
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});
const readRegistry = () => JSON.parse(fs.readFileSync(registry, "utf8"));

test("POST projects creates, validates and refuses duplicates and foreign origins", async () => {
  const novo = { id: "jogo-2", nome: "Jogo 2", motor: "Godot", pasta: dir, comandoTeste: "npm test", extra: "ignorado" };
  assert.equal((await fetch(`${base}/projects`, json("POST", novo, { Origin: "https://evil.example" }))).status, 403);
  const r = await fetch(`${base}/projects`, json("POST", novo));
  assert.equal(r.status, 201);
  const salvo = readRegistry().projetos.find((p) => p.id === "jogo-2");
  assert.deepEqual(salvo, { id: "jogo-2", nome: "Jogo 2", motor: "Godot", pasta: dir, comandoTeste: "npm test" });
  assert.equal((await fetch(`${base}/projects`, json("POST", novo))).status, 409);
  const ruim = await fetch(`${base}/projects`, json("POST", { id: "Ruim!", nome: "", pasta: "relativo", urlPreview: "javascript:x" }));
  assert.equal(ruim.status, 400);
  const { error } = await ruim.json();
  for (const campo of ["id", "nome", "motor", "pasta", "urlPreview"]) assert.ok(error.erros.some((e) => e.startsWith(campo)), campo);
  assert.equal(readRegistry().projetos.length, 5); // 4 fixtures + the one created above; nothing written on error
});

test("PUT projects replaces fields but keeps the id", async () => {
  const r = await fetch(`${base}/projects/jogo-2`, json("PUT", { id: "outro", nome: "Jogo Dois", motor: "Godot 4.7", pasta: dir }));
  assert.equal(r.status, 200);
  const salvo = readRegistry().projetos.find((p) => p.id === "jogo-2");
  assert.deepEqual(salvo, { id: "jogo-2", nome: "Jogo Dois", motor: "Godot 4.7", pasta: dir });
  assert.equal((await fetch(`${base}/projects/nao-existe`, json("PUT", { nome: "x", motor: "y", pasta: dir }))).status, 404);
});

test("POST test runs the registry command and GET reports the result", async () => {
  const r = await fetch(`${base}/projects/ok/test`, { method: "POST" });
  assert.equal(r.status, 202);
  let s;
  for (let i = 0; i < 100; i++) {
    s = await (await fetch(`${base}/projects/ok/test`)).json();
    if (!s.rodando) break;
    await new Promise((res) => setTimeout(res, 100));
  }
  assert.equal(s.rodando, false);
  assert.equal(s.codigo, 0);
  assert.match(s.saida, /tudo-ok/);
});

async function runAndWait(id) {
  assert.equal((await fetch(`${base}/projects/${id}/test`, { method: "POST" })).status, 202);
  let s;
  for (let i = 0; i < 100; i++) {
    s = await (await fetch(`${base}/projects/${id}/test`)).json();
    if (!s.rodando) return s;
    await new Promise((res) => setTimeout(res, 100));
  }
  return s;
}

test("a finished run is appended to the test note inside the vault, nothing else changes", async () => {
  const s = await runAndWait("nota");
  assert.equal(s.nota.gravada, true, s.nota.motivo);
  const texto = fs.readFileSync(path.join(dir, "vault", "TESTS.md"), "utf8");
  const linhas = texto.split("\r\n");
  const i = linhas.findIndex((l) => l.includes("(dashboard)"));
  assert.equal(i, 6, "row goes right after the last table row");
  assert.match(linhas[i], /2 testes, 2 passaram, 0 falharam \(~13 ms\)/);
  assert.equal(texto.replace(linhas[i] + "\r\n", ""), NOTA, "the rest of the note is untouched");
  assert.equal(studio.parseTestRuns(texto).length, 2, "the dashboard reads its own row back");
});

test("a note outside the vault is never written", async () => {
  const s = await runAndWait("fora");
  assert.equal(s.nota.gravada, false);
  assert.equal(fs.readFileSync(path.join(dir, "FORA.md"), "utf8"), "intocado");
});

test("insertTestRunRow creates the section or the table when missing", () => {
  const { insertTestRunRow, summarizeTestOutput } = studio;
  assert.equal(
    insertTestRunRow("# T\n", "| r |"),
    "# T\n\n## Execuções registradas\n| Data | Comando | Resultado | Commit |\n|---|---|---|---|\n| r |\n",
  );
  assert.equal(insertTestRunRow("## Execuções registradas\nnada\n", "| r |").split("\n")[3], "| r |");
  assert.equal(summarizeTestOutput("sem resumo", 1, 2000), "falhou (código 1) (~2000 ms)");
});
