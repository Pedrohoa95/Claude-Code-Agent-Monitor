/**
 * @file Read-only router for the game-development studio: lists the subagent
 * definitions in the Claude Code agents folder, and the project notes of the
 * Obsidian knowledge base (Noname). Files are only read, never written.
 * Personalização local (cópia de teste), não é parte do upstream.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { Router } = require("express");
const { __sameOriginGuard: sameOriginGuard } = require("./run");

const router = Router();

const AGENTS_DIR = process.env.STUDIO_AGENTS_DIR || path.join(os.homedir(), ".claude", "agents");
const VAULT_PROJECT_DIR =
  process.env.STUDIO_VAULT_PROJECT_DIR || "C:/AI/KnowledgeBase/01_Projetos/Noname";

// Fixed list of notes: no user input reaches the filesystem path, so no traversal.
const PROJECT_ROOT_NOTES = ["STATUS.md", "BACKLOG.md", "TESTS.md", "SESSIONS.md", "CHANGELOG.md"];
const PRODUCTION_DIR = "01_Production";

// Flat `key: value` pairs of a leading `---` frontmatter block (quotes stripped).
// Returns null when the text has no frontmatter block.
function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return null;
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (kv) fields[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return fields;
}

// Parses the frontmatter of one agent .md. Returns null without a name.
function parseAgentFile(text) {
  const fields = parseFrontmatter(text);
  if (!fields || !fields.name) return null;
  const list = (v) => (v ? v.replace(/^\[|\]$/g, "").split(",").map((t) => t.trim()).filter(Boolean) : []);
  return {
    name: fields.name,
    description: fields.description || "",
    model: fields.model || null,
    tools: list(fields.tools),
    skills: list(fields.skills),
    prompt: text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim(),
  };
}

function listAgents(dir = AGENTS_DIR) {
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".md"));
  } catch {
    return []; // folder missing: empty list, not an error
  }
  const agents = [];
  for (const f of files) {
    try {
      const agent = parseAgentFile(fs.readFileSync(path.join(dir, f), "utf8"));
      if (agent) agents.push(agent);
    } catch {
      /* unreadable file: skip it */
    }
  }
  return agents.sort((a, b) => a.name.localeCompare(b.name));
}

// Summary of one project note: title, id, status and date from its frontmatter.
function summarizeNote(relFile, text) {
  const f = parseFrontmatter(text) || {};
  return {
    file: relFile,
    title: f.title || path.basename(relFile, ".md"),
    id: f.id || null,
    status: f.status || null,
    updated: f.updated || null,
  };
}

function listProjectNotes(projectDir = VAULT_PROJECT_DIR) {
  const candidates = [
    ...PROJECT_ROOT_NOTES,
    ...listMarkdownIn(path.join(projectDir, PRODUCTION_DIR)).map((f) => `${PRODUCTION_DIR}/${f}`),
  ];
  const notes = [];
  for (const rel of candidates) {
    try {
      notes.push(summarizeNote(rel, fs.readFileSync(path.join(projectDir, rel), "utf8")));
    } catch {
      /* missing or unreadable note: skip it */
    }
  }
  return notes;
}

function listMarkdownIn(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  } catch {
    return [];
  }
}

// GET /api/studio/agents - subagent definitions available to the studio
router.get("/agents", (_req, res) => {
  res.json({ agents: listAgents().map(({ prompt, ...a }) => a) });
});

// GET /api/studio/obsidian/notes - project notes of the Noname knowledge base
router.get("/obsidian/notes", (_req, res) => {
  res.json({ notes: listProjectNotes() });
});

const CATALOG_PATH =
  process.env.STUDIO_CATALOG_PATH || "C:/AI/KnowledgeBase/07_Skills_MCP/AGENT_CATALOG.json";
const EVENTS_PATH =
  process.env.STUDIO_EVENTS_PATH || "C:/AI/GameDevelopmentStudio/events/events.jsonl";

// Pure: joins the official catalog with installed agent files and real hook events.
// Never invents a state: "visto nos eventos" only when a real event carries agent_type.
// "Em execução" needs live session data, so it is not reported here.
function buildCatalogView(catalog, installed, events) {
  const byName = new Map(installed.map((a) => [a.name, a]));
  const seen = new Map();
  for (const e of events) {
    if (!e || !e.agent_type) continue;
    const s = seen.get(e.agent_type) || { count: 0, last: null };
    s.count++;
    if (!s.last || e.ts > s.last) s.last = e.ts;
    seen.set(e.agent_type, s);
  }
  const agents = catalog.agentes.map((c) => {
    const inst = byName.get(c.id) || null;
    return {
      id: c.id,
      nome: c.nome,
      departamento: c.departamento,
      modeloRecomendado: c.modelo_recomendado,
      responsabilidade: c.responsabilidade,
      modosPrioritarios: c.modos_prioritarios || [],
      coordenador: c.coordenador === true,
      estado: inst ? "disponível" : "previsto",
      instalado: inst !== null,
      modeloInstalado: inst ? inst.model : null,
      modeloDiferente: inst && inst.model ? inst.model !== c.modelo_recomendado : false,
      visto: seen.get(c.id) || null,
    };
  });
  const catalogIds = new Set(catalog.agentes.map((c) => c.id));
  const foraDoCatalogo = installed.filter((a) => !catalogIds.has(a.name)).map((a) => a.name);
  return {
    departamentos: catalog.departamentos,
    agentes: agents,
    foraDoCatalogo,
    contagem: {
      previstos: agents.length,
      instalados: agents.filter((a) => a.instalado).length,
    },
  };
}

function readEvents(file = EVENTS_PATH) {
  let lines;
  try {
    lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
  const out = [];
  for (const l of lines) {
    try {
      out.push(JSON.parse(l));
    } catch {
      /* torn line: skip */
    }
  }
  return out;
}

// GET /api/studio/catalog - 22 agentes oficiais do V2.1 + estado real
router.get("/catalog", (_req, res) => {
  let catalog;
  try {
    catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
  } catch (err) {
    return res.status(500).json({ error: { message: "catálogo indisponível: " + err.message } });
  }
  res.json(buildCatalogView(catalog, listAgents(), readEvents()));
});

// Game Protocol: modos e níveis da skill `game-protocol` (~/.claude/skills), com os
// agentes prioritários de cada modo vindos do catálogo oficial.
const PROTOCOL_MODES = [
  { id: "COMPLEXIDADE", slug: "complexidade", foco: "sistemas, funcionalidades, protótipos jogáveis" },
  { id: "POLIMENTO", slug: "polimento", foco: "visual, usabilidade, acabamento, correção de problemas" },
  { id: "EXPANSÃO", slug: "expansao", foco: "conteúdo, mapas, personagens, mecânicas" },
  { id: "OTIMIZAÇÃO", slug: "otimizacao", foco: "desempenho, estabilidade, carregamento, recursos" },
  { id: "VALIDAÇÃO", slug: "validacao", foco: "testes, regressões, validação de entregas" },
  { id: "REFATORAÇÃO", slug: "refatoracao", foco: "arquitetura, modularização, qualidade do código" },
];
const PROTOCOL_LEVELS = [
  { id: "LOW", slug: "low", descricao: "alterações pequenas e pontuais" },
  { id: "MEDIUM", slug: "medium", descricao: "melhorias em um sistema específico" },
  { id: "HIGH", slug: "high", descricao: "desenvolvimento completo de uma funcionalidade" },
  { id: "MASTER", slug: "master", descricao: "múltiplos sistemas relacionados" },
  { id: "MAX", slug: "max", descricao: "revisão profunda do escopo selecionado" },
  { id: "MAX AGGRESSIVE", slug: "max-aggressive", descricao: "pode reconstruir sistemas problemáticos, preservando o que foi aprovado (exige backup)" },
];

// Pure: modes and levels with priority agents (joined with install state) and the
// command to run. Never runs anything: the round starts only when the user runs it.
function buildProtocolView(catalog, installedNames) {
  const installed = new Set(installedNames);
  const byId = new Map(catalog.agentes.map((a) => [a.id, a]));
  const modes = PROTOCOL_MODES.map((m) => {
    const agentes = catalog.agentes
      .filter((a) => (a.modos_prioritarios || []).includes(m.id))
      .map((a) => ({ id: a.id, nome: a.nome, instalado: installed.has(a.id) }));
    return { ...m, agentes };
  });
  const levels = PROTOCOL_LEVELS.map((l) => ({ ...l }));
  return {
    modos: modes,
    niveis: levels,
    // Pair of the skill slugs, e.g. /game-protocol complexidade high
    comando: (modeSlug, levelSlug) => `/game-protocol ${modeSlug} ${levelSlug}`,
    agentesSemModo: [...byId.keys()].filter((id) => !modes.some((m) => m.agentes.some((x) => x.id === id))),
    executa: false,
  };
}

// GET /api/studio/protocol - modos, níveis e agentes prioritários (não executa nada)
router.get("/protocol", (_req, res) => {
  let catalog;
  try {
    catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
  } catch (err) {
    return res.status(500).json({ error: { message: "catálogo indisponível: " + err.message } });
  }
  const v = buildProtocolView(catalog, listAgents().map((a) => a.name));
  res.json({ modos: v.modos, niveis: v.niveis, executa: false });
});

const PROJECTS_PATH =
  process.env.STUDIO_PROJECTS_PATH || "C:/AI/KnowledgeBase/07_Skills_MCP/GAME_PROJECTS.json";

// Read-only git facts about a project folder. Never writes; never throws.
function gitFacts(folder) {
  const { execFileSync } = require("child_process");
  const run = (args) =>
    execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
  try {
    const branch = run(["rev-parse", "--abbrev-ref", "HEAD"]).trim();
    const last = run(["log", "-1", "--format=%h%x09%ad%x09%s", "--date=short"]).trim().split("\t");
    const changed = run(["status", "--porcelain"]).split("\n").filter(Boolean).length;
    return { repo: true, branch, ultimoCommit: last[0] ? { hash: last[0], data: last[1], assunto: last[2] } : null, arquivosAlterados: changed };
  } catch {
    return { repo: false, branch: null, ultimoCommit: null, arquivosAlterados: null };
  }
}

// Pure: joins the project registry with the facts a reader supplies (injected for tests).
function buildProjectsView(registry, facts) {
  return {
    projetos: registry.projetos.map((p) => {
      const f = facts(p.pasta) || {};
      return {
        id: p.id,
        nome: p.nome,
        motor: p.motor,
        pasta: p.pasta,
        pastaExiste: f.exists !== false,
        repositorio: f.repo === true,
        branch: f.branch ?? null,
        ultimoCommit: f.ultimoCommit ?? null,
        arquivosAlterados: f.arquivosAlterados ?? null,
        notaObsidianExiste: f.noteExists === true,
        comandoTeste: p.comandoTeste,
        comandoBuild: p.comandoBuild,
        comandoDev: p.comandoDev || null,
        urlPreview: p.urlPreview || null,
        notaObsidian: p.notaObsidian || null,
        notaTestes: p.notaTestes || null,
      };
    }),
  };
}

// GET /api/studio/projects - projetos de jogos (somente leitura)
router.get("/projects", (_req, res) => {
  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(PROJECTS_PATH, "utf8"));
  } catch (err) {
    return res.status(500).json({ error: { message: "registro indisponível: " + err.message } });
  }
  const facts = (folder) => {
    const exists = fs.existsSync(folder);
    if (!exists) return { exists: false, repo: false };
    return { exists: true, ...gitFacts(folder) };
  };
  const view = buildProjectsView(registry, facts);
  // nota do Obsidian verificada por projeto (caminho fixo do registro)
  for (const p of view.projetos) {
    const reg = registry.projetos.find((r) => r.id === p.id);
    p.notaObsidianExiste = !!reg?.notaObsidian && fs.existsSync(reg.notaObsidian);
  }
  res.json(view);
});

// ── Criar e editar projetos no registro ────────────────────────────────────────
// The registry's commands run on click, so editing it is as powerful as running a
// command: writes go through the same-origin guard and strict field validation.
const PROJECT_FIELDS = ["nome", "motor", "pasta", "notaObsidian", "notaTestes", "comandoTeste", "comandoBuild", "comandoDev", "urlPreview"];
const REQUIRED_FIELDS = ["nome", "motor", "pasta"];

// Pure: returns { erros, projeto } with only known fields, trimmed, empty ones dropped.
function validateProject(input, { exigirId }) {
  const erros = [];
  const src = input && typeof input === "object" ? input : {};
  const projeto = {};
  if (exigirId) {
    const id = typeof src.id === "string" ? src.id.trim() : "";
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) erros.push("id: use letras minúsculas, números e hífen");
    projeto.id = id;
  }
  for (const f of PROJECT_FIELDS) {
    const v = src[f];
    if (v === undefined || v === null || v === "") continue;
    if (typeof v !== "string") {
      erros.push(`${f}: deve ser texto`);
      continue;
    }
    const t = v.trim();
    if (t.length > 500 || /[\r\n\0]/.test(t)) {
      erros.push(`${f}: texto inválido`);
      continue;
    }
    if (t) projeto[f] = t;
  }
  for (const f of REQUIRED_FIELDS) if (!projeto[f]) erros.push(`${f}: obrigatório`);
  for (const f of ["pasta", "notaObsidian", "notaTestes"]) {
    if (projeto[f] && !path.isAbsolute(projeto[f])) erros.push(`${f}: caminho absoluto`);
  }
  if (projeto.urlPreview && !/^https?:\/\/[^\s]+$/.test(projeto.urlPreview)) erros.push("urlPreview: deve começar com http:// ou https://");
  return { erros, projeto };
}

// Atomic write: a crash mid-write never leaves a half-written registry.
function writeRegistry(registry, file = PROJECTS_PATH) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(registry, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, file);
}

function readRegistryOr500(res) {
  try {
    return JSON.parse(fs.readFileSync(PROJECTS_PATH, "utf8"));
  } catch (err) {
    res.status(500).json({ error: { message: "registro indisponível: " + err.message } });
    return null;
  }
}

// POST /api/studio/projects - cria um projeto no registro
router.post("/projects", sameOriginGuard, (req, res) => {
  const { erros, projeto } = validateProject(req.body, { exigirId: true });
  if (erros.length) return res.status(400).json({ error: { message: erros.join("; "), erros } });
  const registry = readRegistryOr500(res);
  if (!registry) return;
  if (registry.projetos.some((p) => p.id === projeto.id)) {
    return res.status(409).json({ error: { message: "já existe um projeto com esse id" } });
  }
  registry.projetos.push(projeto);
  writeRegistry(registry);
  res.status(201).json(projeto);
});

// PUT /api/studio/projects/:id - substitui os campos do projeto (o id não muda)
router.put("/projects/:id", sameOriginGuard, (req, res) => {
  const { erros, projeto } = validateProject(req.body, { exigirId: false });
  if (erros.length) return res.status(400).json({ error: { message: erros.join("; "), erros } });
  const registry = readRegistryOr500(res);
  if (!registry) return;
  const i = registry.projetos.findIndex((p) => p.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: { message: "projeto não registrado" } });
  registry.projetos[i] = { id: req.params.id, ...projeto };
  writeRegistry(registry);
  res.json(registry.projetos[i]);
});

// Pure: test runs from the "Execuções registradas" table of a project's TESTS.md.
// Only rows that were actually written down; nothing is run or inferred.
function parseTestRuns(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Execuções registradas/.test(l));
  if (start < 0) return [];
  const runs = [];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^##\s/.test(l)) break; // next section
    if (!/^\|/.test(l) || /^\|\s*-/.test(l)) continue; // not a table row, or separator
    const cells = l.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length < 4 || cells[0] === "Data") continue; // header
    const [data, comando, resultado, commit] = cells;
    runs.push({ data, comando: comando.replace(/`/g, ""), resultado, commit: commit.replace(/`/g, "") });
  }
  return runs;
}

// Pure: the "Resultado" cell, in the note's own wording. Reads the node --test
// summary ("ℹ tests 13" / "# tests 13"); other runners fall back to the exit code.
function summarizeTestOutput(saida, codigo, duracaoMs) {
  const num = (k) => {
    const m = saida.match(new RegExp(`^(?:ℹ|#) ${k} ([\\d.]+)`, "m"));
    return m ? Number(m[1]) : null;
  };
  const total = num("tests");
  const ms = Math.round(num("duration_ms") ?? duracaoMs ?? 0);
  if (total === null) return `${codigo === 0 ? "passou" : `falhou (código ${codigo})`} (~${ms} ms)`;
  const fail = num("fail") ?? 0;
  const extra = codigo !== 0 && fail === 0 ? `, saiu com código ${codigo}` : "";
  return `${total} testes, ${num("pass") ?? 0} passaram, ${fail} falharam${extra} (~${ms} ms)`;
}

// Pure: puts one row at the end of the "Execuções registradas" table, creating the
// section or table when missing. Everything else in the note stays byte-for-byte.
function insertTestRunRow(text, row) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const header = ["| Data | Comando | Resultado | Commit |", "|---|---|---|---|"];
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Execuções registradas/.test(l));
  if (start < 0) {
    const base = text === "" || text.endsWith("\n") ? text : text + eol;
    return base + ["", "## Execuções registradas", ...header, row, ""].join(eol);
  }
  let last = -1;
  for (let i = start + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) if (/^\|/.test(lines[i])) last = i;
  if (last < 0) lines.splice(start + 1, 0, ...header, row);
  else lines.splice(last + 1, 0, row);
  return lines.join(eol);
}

const tableCell = (s) => String(s).replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");

// Appends a finished dashboard run to the project's test note. Writes only to an
// existing .md inside the Obsidian vault; never creates or rewrites other content.
function recordTestRun(p, run) {
  if (!p.notaTestes) return { gravada: false, motivo: "projeto sem notaTestes no registro" };
  const rel = path.relative(path.resolve(VAULT_ROOT), path.resolve(p.notaTestes));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || !/\.md$/i.test(rel)) {
    return { gravada: false, motivo: "notaTestes fora do cofre do Obsidian" };
  }
  try {
    const atual = fs.readFileSync(p.notaTestes, "utf8");
    const g = gitFacts(p.pasta);
    const commit = g.ultimoCommit
      ? `\`${g.ultimoCommit.hash}\`${g.arquivosAlterados ? " + alterações não commitadas" : ""}`
      : "sem git";
    const cells = [
      new Date(run.inicio).toLocaleDateString("sv-SE"), // YYYY-MM-DD, local time
      `\`${run.comando}\` (dashboard)`,
      summarizeTestOutput(run.saida, run.codigo, run.duracaoMs),
      commit,
    ];
    const linha = `| ${cells.map(tableCell).join(" | ")} |`;
    const tmp = `${p.notaTestes}.dashboard-tmp`;
    fs.writeFileSync(tmp, insertTestRunRow(atual, linha));
    fs.renameSync(tmp, p.notaTestes);
    return { gravada: true, caminho: p.notaTestes, linha };
  } catch (err) {
    return { gravada: false, motivo: err.message };
  }
}

// GET /api/studio/qa - execuções de teste registradas por projeto (somente leitura)
router.get("/qa", (_req, res) => {
  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(PROJECTS_PATH, "utf8"));
  } catch (err) {
    return res.status(500).json({ error: { message: "registro indisponível: " + err.message } });
  }
  const projetos = registry.projetos.map((p) => {
    let runs = [];
    let notaExiste = false;
    if (p.notaTestes) {
      try {
        runs = parseTestRuns(fs.readFileSync(p.notaTestes, "utf8"));
        notaExiste = true;
      } catch {
        /* nota ausente: sem execuções */
      }
    }
    const ordenadas = [...runs].reverse(); // mais recente primeiro (a tabela cresce para baixo)
    return {
      id: p.id,
      nome: p.nome,
      notaExiste,
      execucoes: ordenadas,
      ultimaExecucao: ordenadas[0] || null,
      comandoTeste: p.comandoTeste,
    };
  });
  res.json({ projetos, executa: false });
});

// Pure: one agent's page. Runs are grouped by agent_id (or session when the agent ran
// as the main session); a SubagentStop may carry an empty agent_type, so ids are
// collected first. Concurrency = most runs of this agent open at the same instant.
function buildAgentDetail(id, catalog, installed, events) {
  const cat = catalog.agentes.find((a) => a.id === id) || null;
  const inst = installed.find((a) => a.name === id) || null;
  if (!cat && !inst) return null;
  const keyOf = (e) => e.agent_id || e.session_id;
  const keys = new Set(events.filter((e) => e && e.agent_type === id).map(keyOf));
  const mine = events.filter((e) => e && keys.has(keyOf(e)));
  const runs = new Map();
  for (const e of mine) {
    const k = keyOf(e);
    const r = runs.get(k) || { id: k, sessao: e.session_id, inicio: e.ts, fim: e.ts, eventos: 0, ferramentas: {}, terminou: false };
    if (e.ts < r.inicio) r.inicio = e.ts;
    if (e.ts > r.fim) r.fim = e.ts;
    r.eventos++;
    if (e.tool_name) r.ferramentas[e.tool_name] = (r.ferramentas[e.tool_name] || 0) + 1;
    if (e.event === "SubagentStop" || e.event === "SessionEnd") r.terminou = true;
    runs.set(k, r);
  }
  const execucoes = [...runs.values()].sort((a, b) => (a.inicio < b.inicio ? 1 : -1));
  // starts before ends at the same instant, so touching runs count as overlapping
  const marks = execucoes
    .flatMap((r) => [[r.inicio, 1], [r.fim, -1]])
    .sort((a, b) => (a[0] === b[0] ? b[1] - a[1] : a[0] < b[0] ? -1 : 1));
  let open = 0;
  let concorrenciaMax = 0;
  for (const [, d] of marks) concorrenciaMax = Math.max(concorrenciaMax, (open += d));
  const dep = cat && catalog.departamentos.find((d) => d.id === cat.departamento);
  return {
    id,
    catalogo: cat && {
      nome: cat.nome,
      departamento: cat.departamento,
      departamentoNome: dep ? dep.nome : null,
      modeloRecomendado: cat.modelo_recomendado,
      responsabilidade: cat.responsabilidade,
      modosPrioritarios: cat.modos_prioritarios || [],
      coordenador: cat.coordenador === true,
    },
    instalado: inst,
    execucoes,
    concorrenciaMax,
    historico: mine
      .slice(-100)
      .reverse()
      .map((e) => ({ ts: e.ts, evento: e.event, sessao: e.session_id, ferramenta: e.tool_name || null })),
  };
}

// GET /api/studio/agents/:id - página do agente (catálogo, arquivo, histórico, execuções)
router.get("/agents/:id", (req, res) => {
  let catalog = { departamentos: [], agentes: [] };
  try {
    catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
  } catch {
    /* sem catálogo: só o arquivo instalado */
  }
  const detail = buildAgentDetail(req.params.id, catalog, listAgents(), readEvents());
  if (!detail) return res.status(404).json({ error: { message: "agente não encontrado" } });
  res.json(detail);
});

// ── Execução sob clique: testes e servidor de desenvolvimento ──────────────────
// Only commands written in GAME_PROJECTS.json run; the request carries just the
// project id. Same-origin guard (as /api/run) blocks drive-by POSTs from web pages.
const { spawn } = require("child_process");

const MAX_LOG = 20000;
const TEST_TIMEOUT_MS = 10 * 60 * 1000;
const devServers = new Map(); // id -> { child, log, inicio, codigoSaida }
const testRuns = new Map(); // id -> { rodando, codigo, saida, inicio, duracaoMs }

function findProject(id) {
  const registry = JSON.parse(fs.readFileSync(PROJECTS_PATH, "utf8"));
  return registry.projetos.find((p) => p.id === id) || null;
}

function appendLog(prev, chunk) {
  const s = prev + chunk;
  return s.length > MAX_LOG ? s.slice(-MAX_LOG) : s;
}

function killTree(child) {
  if (process.platform === "win32") {
    // sync, so it also works inside the process "exit" handler
    require("child_process").spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
}

function devStatus(id, p) {
  const d = devServers.get(id);
  return {
    rodando: !!d && d.codigoSaida === null,
    pid: d ? d.child.pid : null,
    inicio: d ? d.inicio : null,
    codigoSaida: d ? d.codigoSaida : null,
    url: p ? p.urlPreview || null : null,
    log: d ? d.log : "",
  };
}

// Resolves :id against the registry; 404 when unknown, 400 when the folder is gone.
function withProject(req, res, field) {
  let p;
  try {
    p = findProject(req.params.id);
  } catch (err) {
    res.status(500).json({ error: { message: "registro indisponível: " + err.message } });
    return null;
  }
  if (!p) {
    res.status(404).json({ error: { message: "projeto não registrado" } });
    return null;
  }
  if (field && !p[field]) {
    res.status(400).json({ error: { message: `projeto sem ${field} no registro` } });
    return null;
  }
  if (!fs.existsSync(p.pasta)) {
    res.status(400).json({ error: { message: "pasta do projeto não encontrada" } });
    return null;
  }
  return p;
}

router.get("/projects/:id/dev", (req, res) => {
  let p = null;
  try {
    p = findProject(req.params.id);
  } catch {
    /* registro ausente: status sem url */
  }
  res.json(devStatus(req.params.id, p));
});

router.post("/projects/:id/dev/start", sameOriginGuard, (req, res) => {
  const p = withProject(req, res, "comandoDev");
  if (!p) return;
  if (devStatus(p.id, p).rodando) return res.json(devStatus(p.id, p));
  const child = spawn(p.comandoDev, { cwd: p.pasta, shell: true, windowsHide: true });
  const d = { child, log: "", inicio: new Date().toISOString(), codigoSaida: null };
  devServers.set(p.id, d);
  child.stdout.on("data", (c) => (d.log = appendLog(d.log, c.toString())));
  child.stderr.on("data", (c) => (d.log = appendLog(d.log, c.toString())));
  child.on("error", (err) => {
    d.log = appendLog(d.log, `\n[erro ao iniciar] ${err.message}\n`);
    d.codigoSaida = -1;
  });
  child.on("exit", (code) => (d.codigoSaida = code ?? -1));
  res.json(devStatus(p.id, p));
});

router.post("/projects/:id/dev/stop", sameOriginGuard, (req, res) => {
  const d = devServers.get(req.params.id);
  if (d && d.codigoSaida === null) killTree(d.child);
  res.json({ parado: true });
});

router.get("/projects/:id/test", (req, res) => {
  res.json(testRuns.get(req.params.id) || { rodando: false, codigo: null, saida: "", inicio: null, duracaoMs: null });
});

// Starts the registry's comandoTeste and returns at once; the client polls GET.
router.post("/projects/:id/test", sameOriginGuard, (req, res) => {
  const p = withProject(req, res, "comandoTeste");
  if (!p) return;
  const cur = testRuns.get(p.id);
  if (cur && cur.rodando) return res.status(409).json({ error: { message: "testes já em execução" } });
  const run = { rodando: true, codigo: null, saida: "", inicio: new Date().toISOString(), duracaoMs: null, comando: p.comandoTeste };
  testRuns.set(p.id, run);
  const t0 = Date.now();
  const child = spawn(p.comandoTeste, { cwd: p.pasta, shell: true, windowsHide: true });
  const timer = setTimeout(() => {
    run.saida = appendLog(run.saida, `\n[tempo esgotado após ${TEST_TIMEOUT_MS / 60000} min]\n`);
    killTree(child);
  }, TEST_TIMEOUT_MS);
  const finish = (code) => {
    if (!run.rodando) return;
    clearTimeout(timer);
    run.rodando = false;
    run.codigo = code;
    run.duracaoMs = Date.now() - t0;
    run.nota = recordTestRun(p, run);
  };
  child.stdout.on("data", (c) => (run.saida = appendLog(run.saida, c.toString())));
  child.stderr.on("data", (c) => (run.saida = appendLog(run.saida, c.toString())));
  child.on("error", (err) => {
    run.saida = appendLog(run.saida, `\n[erro ao iniciar] ${err.message}\n`);
    finish(-1);
  });
  child.on("close", (code) => finish(code ?? -1));
  res.status(202).json(run);
});

// Dev servers die with the dashboard so no orphan keeps the port.
process.once("exit", () => {
  for (const d of devServers.values()) if (d.codigoSaida === null) killTree(d.child);
});

// ── Workflow visual: fluxo planejado + o que os eventos mostram ────────────────
// Planned flow of the studio (same roles as the collector's viewer). Columns are
// stages; roles in one column may run in parallel.
const FLUXO_ETAPAS = [
  ["lead-game-developer"],
  ["game-architect"],
  ["gameplay-programmer", "ui-programmer"],
  ["qa-tester"],
  ["code-reviewer"],
  ["documentation-agent"],
];
const FLUXO_LIGACOES = FLUXO_ETAPAS.slice(1).flatMap((col, i) =>
  FLUXO_ETAPAS[i].flatMap((de) => col.map((para) => ({ de, para }))),
);

// Pure: per session, which roles really ran, whether a run is still open, and the
// order roles started in. A role is lit only by an event whose agent_type names it.
function buildWorkflowView(events, sessionId) {
  const comPapel = events.filter((e) => e && e.agent_type);
  const sessoesMap = new Map();
  for (const e of comPapel) {
    const s = sessoesMap.get(e.session_id) || { id: e.session_id, inicio: e.ts, fim: e.ts, papeis: new Set() };
    if (e.ts < s.inicio) s.inicio = e.ts;
    if (e.ts > s.fim) s.fim = e.ts;
    s.papeis.add(e.agent_type);
    sessoesMap.set(e.session_id, s);
  }
  const sessoes = [...sessoesMap.values()]
    .sort((a, b) => (a.fim < b.fim ? 1 : -1))
    .map((s) => ({ id: s.id, inicio: s.inicio, fim: s.fim, papeis: s.papeis.size }));
  const sessao = sessionId && sessoesMap.has(sessionId) ? sessionId : sessoes[0]?.id ?? null;

  const daSessao = events.filter((e) => e && e.session_id === sessao);
  const encerrada = daSessao.some((e) => e.event === "SessionEnd");
  // run key: subagent id, or the session itself when the role ran as the main agent
  const keyOf = (e) => e.agent_id || e.session_id;
  const papelDe = new Map();
  for (const e of daSessao) if (e.agent_type) papelDe.set(keyOf(e), e.agent_type);
  const runs = new Map();
  for (const e of daSessao) {
    const papel = papelDe.get(keyOf(e));
    if (!papel) continue;
    const r = runs.get(keyOf(e)) || { papel, inicio: e.ts, fim: e.ts, terminou: false, ferramentas: 0 };
    if (e.ts < r.inicio) r.inicio = e.ts;
    if (e.ts > r.fim) r.fim = e.ts;
    if (e.tool_name) r.ferramentas++;
    if (e.event === "SubagentStop" || e.event === "SessionEnd" || (e.event === "Stop" && !e.agent_id)) r.terminou = true;
    runs.set(keyOf(e), r);
  }
  const papeis = {};
  for (const r of runs.values()) {
    const p = papeis[r.papel] || { execucoes: 0, abertas: 0, ferramentas: 0, inicio: r.inicio, fim: r.fim };
    p.execucoes++;
    if (!r.terminou) p.abertas++;
    p.ferramentas += r.ferramentas;
    if (r.inicio < p.inicio) p.inicio = r.inicio;
    if (r.fim > p.fim) p.fim = r.fim;
    papeis[r.papel] = p;
  }
  for (const p of Object.values(papeis)) {
    // an open run in a session that already ended has no stop event: not running
    p.estado = p.abertas > 0 && !encerrada ? "rodando" : "concluido";
  }
  const ordem = [...runs.values()].sort((a, b) => (a.inicio < b.inicio ? -1 : 1)).map((r) => r.papel);
  const trans = new Map();
  for (let i = 1; i < ordem.length; i++) {
    if (ordem[i] === ordem[i - 1]) continue;
    const k = `${ordem[i - 1]}>${ordem[i]}`;
    trans.set(k, (trans.get(k) || 0) + 1);
  }
  const noFluxo = new Set(FLUXO_ETAPAS.flat());
  return {
    etapas: FLUXO_ETAPAS,
    ligacoesPlanejadas: FLUXO_LIGACOES,
    sessoes,
    sessao,
    encerrada,
    papeis,
    ordem,
    transicoes: [...trans].map(([k, n]) => {
      const [de, para] = k.split(">");
      return { de, para, n };
    }),
    foraDoFluxo: Object.keys(papeis).filter((p) => !noFluxo.has(p)),
  };
}

// GET /api/studio/workflow?session=<id> - fluxo do estúdio com o estado real da sessão
router.get("/workflow", (req, res) => {
  const session = typeof req.query.session === "string" ? req.query.session : null;
  res.json(buildWorkflowView(readEvents(), session));
});

// ── Diagramas do Obsidian (.canvas, JSON Canvas) ───────────────────────────────
const CANVAS_DIR = process.env.STUDIO_CANVAS_DIR || path.join(VAULT_PROJECT_DIR, "12_Canvas");
const VAULT_ROOT = process.env.STUDIO_VAULT_ROOT || "C:/AI/KnowledgeBase";

// Pure: keeps only the JSON Canvas fields the viewer draws; drops malformed items.
function parseCanvas(text) {
  const c = JSON.parse(text);
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const nodes = (Array.isArray(c.nodes) ? c.nodes : [])
    .filter((n) => n && typeof n.id === "string" && [n.x, n.y, n.width, n.height].every((v) => num(v) !== null))
    .map((n) => ({
      id: n.id,
      type: n.type,
      x: n.x,
      y: n.y,
      width: n.width,
      height: n.height,
      text: typeof n.text === "string" ? n.text : null,
      file: typeof n.file === "string" ? n.file : null,
      url: typeof n.url === "string" ? n.url : null,
      label: typeof n.label === "string" ? n.label : null,
      color: typeof n.color === "string" ? n.color : null,
    }));
  const ids = new Set(nodes.map((n) => n.id));
  const edges = (Array.isArray(c.edges) ? c.edges : [])
    .filter((e) => e && ids.has(e.fromNode) && ids.has(e.toNode))
    .map((e) => ({
      id: e.id,
      fromNode: e.fromNode,
      toNode: e.toNode,
      fromSide: e.fromSide || null,
      toSide: e.toSide || null,
      label: typeof e.label === "string" ? e.label : null,
      color: typeof e.color === "string" ? e.color : null,
    }));
  return { nodes, edges };
}

// GET /api/studio/canvases - diagramas .canvas da pasta do projeto (somente leitura)
router.get("/canvases", (_req, res) => {
  const canvases = [];
  for (const f of listCanvasFiles()) {
    try {
      const c = parseCanvas(fs.readFileSync(path.join(CANVAS_DIR, f), "utf8"));
      // file nodes: absolute path for the obsidian:// link, plus whether it exists
      for (const n of c.nodes) {
        if (n.file) {
          n.caminho = path.join(VAULT_ROOT, n.file);
          n.existe = fs.existsSync(n.caminho);
        }
      }
      canvases.push({ arquivo: f, nome: path.basename(f, ".canvas"), ...c });
    } catch (err) {
      canvases.push({ arquivo: f, nome: path.basename(f, ".canvas"), erro: err.message, nodes: [], edges: [] });
    }
  }
  res.json({ pasta: CANVAS_DIR, canvases });
});

function listCanvasFiles() {
  try {
    return fs.readdirSync(CANVAS_DIR).filter((f) => f.endsWith(".canvas")).sort();
  } catch {
    return [];
  }
}

module.exports = router;
module.exports.parseCanvas = parseCanvas;
module.exports.buildWorkflowView = buildWorkflowView;
module.exports.buildAgentDetail = buildAgentDetail;
module.exports.validateProject = validateProject;
module.exports.parseTestRuns = parseTestRuns;
module.exports.summarizeTestOutput = summarizeTestOutput;
module.exports.insertTestRunRow = insertTestRunRow;
module.exports.buildProjectsView = buildProjectsView;
module.exports.buildProtocolView = buildProtocolView;
module.exports.buildCatalogView = buildCatalogView;
module.exports.parseFrontmatter = parseFrontmatter;
module.exports.parseAgentFile = parseAgentFile;
module.exports.listAgents = listAgents;
module.exports.summarizeNote = summarizeNote;
module.exports.listProjectNotes = listProjectNotes;
