/**
 * Testes do registro de agentes do studio (server/routes/studio.js).
 * Personalização local da cópia de teste.
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { parseAgentFile, listAgents } = require("../routes/studio");

test("parseAgentFile reads name, description, model and tools", () => {
  const text = "---\nname: qa-tester\ndescription: Testa jogos\nmodel: sonnet\ntools: Read, Bash, Grep, Glob\n---\n\ncorpo";
  assert.deepEqual(parseAgentFile(text), {
    name: "qa-tester",
    description: "Testa jogos",
    model: "sonnet",
    tools: ["Read", "Bash", "Grep", "Glob"],
    skills: [],
    prompt: "corpo",
  });
});

test("buildWorkflowView lights only roles with real events and keeps start order", () => {
  const { buildWorkflowView } = require("../routes/studio");
  const ev = (ts, session_id, event, agent_id, agent_type, tool_name = null) => ({ ts, session_id, event, agent_id, agent_type, tool_name });
  const events = [
    ev("2026-01-01T00:00:00Z", "s1", "SubagentStart", "a", "lead-game-developer"),
    ev("2026-01-01T00:00:01Z", "s1", "SubagentStart", "b", "game-architect"),
    ev("2026-01-01T00:00:02Z", "s1", "PostToolUse", "b", "game-architect", "Read"),
    ev("2026-01-01T00:00:03Z", "s1", "SubagentStop", "b", ""), // empty type: still counted via agent_id
    ev("2026-01-01T00:00:04Z", "s1", "SubagentStart", "c", "meu-extra"),
    ev("2026-01-01T00:00:05Z", "s0", "SessionStart", null, "qa-tester"),
    ev("2026-01-01T00:00:06Z", "s0", "SessionEnd", null, ""),
  ];
  const v = buildWorkflowView(events, "s1");
  assert.equal(v.sessao, "s1");
  assert.deepEqual(v.ordem, ["lead-game-developer", "game-architect", "meu-extra"]);
  assert.equal(v.papeis["game-architect"].estado, "concluido");
  assert.equal(v.papeis["game-architect"].ferramentas, 1);
  assert.equal(v.papeis["lead-game-developer"].estado, "rodando"); // open run, session not ended
  assert.equal(v.papeis["qa-tester"], undefined); // other session
  assert.deepEqual(v.foraDoFluxo, ["meu-extra"]);
  assert.deepEqual(v.transicoes[0], { de: "lead-game-developer", para: "game-architect", n: 1 });
  assert.ok(v.ligacoesPlanejadas.some((l) => l.de === "game-architect" && l.para === "ui-programmer"));

  const s0 = buildWorkflowView(events, "s0");
  assert.equal(s0.papeis["qa-tester"].estado, "concluido");
  assert.equal(buildWorkflowView(events, "nao-existe").sessao, s0.sessoes[0].id); // falls back to latest
  assert.equal(buildWorkflowView([], null).sessao, null);
});

test("parseCanvas keeps drawable nodes and drops dangling edges", () => {
  const { parseCanvas } = require("../routes/studio");
  const c = parseCanvas(
    JSON.stringify({
      nodes: [
        { id: "a", type: "text", text: "**Oi**", x: 0, y: 0, width: 100, height: 50, extra: 1 },
        { id: "b", type: "file", file: "x/STATUS.md", x: 200, y: 0, width: 100, height: 50 },
        { id: "ruim", type: "text", x: "0", y: 0, width: 10, height: 10 },
      ],
      edges: [
        { id: "e1", fromNode: "a", toNode: "b", fromSide: "right", toSide: "left", label: "ler" },
        { id: "e2", fromNode: "a", toNode: "ruim" },
      ],
    }),
  );
  assert.deepEqual(c.nodes.map((n) => n.id), ["a", "b"]);
  assert.equal(c.nodes[0].extra, undefined);
  assert.equal(c.nodes[1].file, "x/STATUS.md");
  assert.deepEqual(c.edges.map((e) => e.id), ["e1"]);
  assert.equal(c.edges[0].label, "ler");
  assert.throws(() => parseCanvas("não é json"));
});

test("parseAgentFile reads skills as a list", () => {
  assert.deepEqual(parseAgentFile("---\nname: x\nskills: [tdd, qa]\n---\n").skills, ["tdd", "qa"]);
});

test("buildAgentDetail groups runs by agent_id, keeps empty-type stops, counts concurrency", () => {
  const { buildAgentDetail } = require("../routes/studio");
  const catalog = {
    departamentos: [{ id: "05", nome: "QA" }],
    agentes: [{ id: "qa-tester", nome: "QA", departamento: "05", modelo_recomendado: "sonnet", responsabilidade: "x" }],
  };
  const installed = [{ name: "qa-tester", skills: ["tdd"], tools: [], prompt: "p" }];
  const ev = (ts, event, agent_id, agent_type, tool_name = null) => ({ ts, event, session_id: "s", agent_id, agent_type, tool_name });
  const events = [
    ev("2026-01-01T00:00:00Z", "SubagentStart", "a1", "qa-tester"),
    ev("2026-01-01T00:00:01Z", "SubagentStart", "a2", "qa-tester"),
    ev("2026-01-01T00:00:02Z", "PostToolUse", "a1", "qa-tester", "Bash"),
    ev("2026-01-01T00:00:03Z", "SubagentStop", "a1", ""),
    ev("2026-01-01T00:00:04Z", "SubagentStop", "a2", ""),
    ev("2026-01-01T00:00:05Z", "SubagentStart", "b1", "ui-programmer"),
  ];
  const d = buildAgentDetail("qa-tester", catalog, installed, events);
  assert.equal(d.execucoes.length, 2);
  assert.ok(d.execucoes.every((r) => r.terminou));
  assert.equal(d.concorrenciaMax, 2);
  assert.equal(d.historico.length, 5);
  assert.deepEqual(d.execucoes.find((r) => r.id === "a1").ferramentas, { Bash: 1 });
  assert.equal(d.catalogo.departamentoNome, "QA");
  assert.equal(buildAgentDetail("nao-existe", catalog, installed, events), null);
});

test("parseAgentFile returns null without frontmatter or name", () => {
  assert.equal(parseAgentFile("sem frontmatter"), null);
  assert.equal(parseAgentFile("---\ndescription: x\n---\n"), null);
});

test("listAgents reads only .md files and skips broken ones", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-agents-"));
  try {
    fs.writeFileSync(path.join(dir, "b.md"), "---\nname: beta\n---\n");
    fs.writeFileSync(path.join(dir, "a.md"), "---\nname: alpha\ntools: Read\n---\n");
    fs.writeFileSync(path.join(dir, "ruim.md"), "sem frontmatter");
    fs.writeFileSync(path.join(dir, "nota.txt"), "---\nname: ignorado\n---\n");
    const names = listAgents(dir).map((a) => a.name);
    assert.deepEqual(names, ["alpha", "beta"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("listAgents returns [] when the folder is missing", () => {
  assert.deepEqual(listAgents(path.join(os.tmpdir(), "nao-existe-" + Date.now())), []);
});

const { summarizeNote, listProjectNotes } = require("../routes/studio");

test("summarizeNote reads title, id, status and updated, stripping quotes", () => {
  const text = '---\nid: F-001\ntitle: "Sistema de pesca"\nstatus: in-progress\nupdated: 2026-12-07\n---\n# x';
  assert.deepEqual(summarizeNote("01_Production/F-001.md", text), {
    file: "01_Production/F-001.md",
    title: "Sistema de pesca",
    id: "F-001",
    status: "in-progress",
    updated: "2026-12-07",
  });
});

test("summarizeNote falls back to the file name when there is no frontmatter", () => {
  const n = summarizeNote("STATUS.md", "# sem frontmatter");
  assert.equal(n.title, "STATUS");
  assert.equal(n.status, null);
});

test("listProjectNotes reads the fixed root notes and 01_Production only", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-"));
  try {
    fs.writeFileSync(path.join(dir, "STATUS.md"), "---\nstatus: ok\n---\n");
    fs.writeFileSync(path.join(dir, "segredo.md"), "---\nstatus: nao\n---\n");
    fs.mkdirSync(path.join(dir, "01_Production"));
    fs.writeFileSync(path.join(dir, "01_Production", "F-009.md"), "---\nid: F-009\n---\n");
    const files = listProjectNotes(dir).map((n) => n.file);
    assert.deepEqual(files, ["STATUS.md", "01_Production/F-009.md"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const { buildCatalogView } = require("../routes/studio");

test("buildCatalogView marks installed vs planned and never invents execution", () => {
  const catalog = {
    departamentos: [{ id: "01", nome: "Direção" }],
    agentes: [
      { id: "game-architect", nome: "Game Architect", departamento: "01", modelo_recomendado: "opus", responsabilidade: "x", modos_prioritarios: ["REFATORAÇÃO"] },
      { id: "game-designer", nome: "Game Designer", departamento: "01", modelo_recomendado: "sonnet", responsabilidade: "y" },
    ],
  };
  const installed = [
    { name: "game-architect", description: "", model: "sonnet", tools: [] },
    { name: "minha-extra", description: "", model: null, tools: [] },
  ];
  const events = [
    { agent_type: "game-architect", ts: "2026-12-07T10:00:00Z" },
    { agent_type: "game-architect", ts: "2026-12-07T11:00:00Z" },
    { event: "Stop", ts: "2026-12-07T12:00:00Z" },
  ];
  const v = buildCatalogView(catalog, installed, events);
  const [arq, des] = v.agentes;
  assert.equal(arq.estado, "disponível");
  assert.equal(arq.instalado, true);
  assert.equal(arq.modeloDiferente, true); // opus recomendado, sonnet instalado
  assert.deepEqual(arq.visto, { count: 2, last: "2026-12-07T11:00:00Z" });
  assert.equal(des.estado, "previsto");
  assert.equal(des.visto, null); // no event, no invented state
  assert.deepEqual(v.foraDoCatalogo, ["minha-extra"]);
  assert.deepEqual(v.contagem, { previstos: 2, instalados: 1 });
  assert.deepEqual(arq.modosPrioritarios, ["REFATORAÇÃO"]);
});

const { buildProtocolView } = require("../routes/studio");

test("buildProtocolView lists six modes and six levels, never runs anything", () => {
  const catalog = {
    agentes: [
      { id: "game-architect", nome: "Game Architect", modos_prioritarios: ["COMPLEXIDADE", "REFATORAÇÃO"] },
      { id: "qa-tester", nome: "QA Tester", modos_prioritarios: ["VALIDAÇÃO"] },
      { id: "task-manager", nome: "Task Manager", modos_prioritarios: [] },
    ],
  };
  const v = buildProtocolView(catalog, ["game-architect"]);
  assert.equal(v.modos.length, 6);
  assert.equal(v.niveis.length, 6);
  assert.equal(v.executa, false);
  const comp = v.modos.find((m) => m.id === "COMPLEXIDADE");
  assert.deepEqual(comp.agentes, [{ id: "game-architect", nome: "Game Architect", instalado: true }]);
  assert.equal(v.modos.find((m) => m.id === "POLIMENTO").agentes.length, 0);
  assert.equal(v.comando("complexidade", "high"), "/game-protocol complexidade high");
  assert.deepEqual(v.agentesSemModo, ["task-manager"]);
  assert.equal(v.niveis.at(-1).slug, "max-aggressive");
});

const { buildProjectsView } = require("../routes/studio");

test("buildProjectsView reports git facts and a missing folder without throwing", () => {
  const registry = {
    projetos: [
      { id: "a", nome: "A", motor: "x", pasta: "C:/a", comandoTeste: "npm test", comandoBuild: "npm run build" },
      { id: "b", nome: "B", motor: "y", pasta: "C:/nao-existe", comandoTeste: "t", comandoBuild: "b" },
    ],
  };
  const facts = (folder) =>
    folder === "C:/a"
      ? { exists: true, repo: true, branch: "main", ultimoCommit: { hash: "abc", data: "2026-12-07", assunto: "x" }, arquivosAlterados: 3 }
      : { exists: false, repo: false };
  const v = buildProjectsView(registry, facts);
  assert.equal(v.projetos[0].branch, "main");
  assert.equal(v.projetos[0].arquivosAlterados, 3);
  assert.equal(v.projetos[0].pastaExiste, true);
  assert.equal(v.projetos[1].pastaExiste, false);
  assert.equal(v.projetos[1].repositorio, false);
  assert.equal(v.projetos[1].branch, null);
});

const { parseTestRuns } = require("../routes/studio");

test("parseTestRuns reads only the recorded table rows, in order", () => {
  const md = [
    "# Testes",
    "## Execuções registradas",
    "| Data | Comando | Resultado | Commit |",
    "|---|---|---|---|",
    "| 2026-12-05 | `npm test` | 6 testes, 6 passaram, 0 falharam | `3343c94` |",
    "| 2026-12-07 | `npm test` | 13 testes, 13 passaram, 0 falharam | `3d06db3` |",
    "",
    "## Regressão necessária",
    "| x | y | z | w |",
  ].join("\n");
  const runs = parseTestRuns(md);
  assert.equal(runs.length, 2);
  assert.deepEqual(runs[1], { data: "2026-12-07", comando: "npm test", resultado: "13 testes, 13 passaram, 0 falharam", commit: "3d06db3" });
  assert.deepEqual(parseTestRuns("sem seção"), []);
});
