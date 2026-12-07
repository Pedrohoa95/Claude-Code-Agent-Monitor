/**
 * @file StudioAgents.tsx
 * @description Tela do estúdio de jogos: lista os agentes (subagentes) definidos
 * em ~/.claude/agents, somente leitura. Textos em português (pt-BR).
 * Personalização local da cópia de teste.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { StudioWorkflowPanel } from "./StudioWorkflow";
import { StudioCanvasPanel } from "./StudioCanvas";
import {
  api,
  type StudioAgent,
  type StudioCatalog,
  type StudioCatalogAgent,
  type StudioDevStatus,
  type StudioProjectInput,
  type StudioTestRunLive,
  type StudioNote,
  type StudioProject,
  type StudioProtocol,
  type StudioQa,
} from "../lib/api";

export function StudioAgents() {
  const [agents, setAgents] = useState<StudioAgent[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.studio
      .agents()
      .then((res) => {
        if (!cancelled) setAgents(res.agents);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="p-6 space-y-4">
      <header>
        <h1 className="text-xl font-semibold">Estúdio de jogos</h1>
        <p className="text-sm text-gray-500">
          Agentes definidos em <code>~/.claude/agents</code>. Somente leitura.
        </p>
      </header>

      {error && (
        <p className="text-sm text-red-600">Não foi possível carregar os agentes: {error}</p>
      )}
      {!error && agents === null && <p className="text-sm text-gray-500">Carregando…</p>}
      {agents && agents.length === 0 && (
        <p className="text-sm text-gray-500">Nenhum agente encontrado.</p>
      )}

      {agents && agents.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left border-b">
              <th className="py-2 pr-4">Agente</th>
              <th className="py-2 pr-4">Descrição</th>
              <th className="py-2 pr-4">Modelo</th>
              <th className="py-2 pr-4">Ferramentas</th>
              <th className="py-2 pr-4">Skills</th>
            </tr>
          </thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.name} className="border-b align-top">
                <td className="py-2 pr-4 font-mono">
                  <Link to={`/studio/agents/${a.name}`} className="underline">
                    {a.name}
                  </Link>
                </td>
                <td className="py-2 pr-4">{a.description || "—"}</td>
                <td className="py-2 pr-4">{a.model ?? "—"}</td>
                <td className="py-2 pr-4">{a.tools.length ? a.tools.join(", ") : "—"}</td>
                <td className="py-2 pr-4">{a.skills.length ? a.skills.join(", ") : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <AgentCatalog />
      <StudioWorkflowPanel />
      <StudioCanvasPanel />
      <GameProtocolPanel />
      <GameProjects />
      <GameQaCenter />
      <ObsidianNotes />
    </div>
  );
}

// QA Center: execuções de teste já registradas em cada projeto (somente leitura).
function GameQaCenter() {
  const [data, setData] = useState<StudioQa | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.studio
      .qa()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <p className="text-sm text-red-600">Não foi possível carregar o QA: {error}</p>;
  if (!data) return <p className="text-sm text-gray-500">Carregando QA…</p>;

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Game QA Center</h2>
      <p className="text-sm text-gray-500">
        Mostra só as execuções já anotadas na nota de testes de cada projeto. Nada é executado
        daqui.
      </p>
      {data.projetos.map((p) => (
        <div key={p.id} className="border rounded p-3 space-y-2 text-sm">
          <div className="font-medium">{p.nome}</div>
          {!p.notaExiste && <p className="text-gray-500">Nota de testes não encontrada.</p>}
          {p.notaExiste && p.execucoes.length === 0 && (
            <p className="text-gray-500">Nenhuma execução registrada.</p>
          )}
          {p.execucoes.length > 0 && (
            <table className="w-full">
              <thead>
                <tr className="text-left border-b">
                  <th className="py-1 pr-4">Data</th>
                  <th className="py-1 pr-4">Comando</th>
                  <th className="py-1 pr-4">Resultado</th>
                  <th className="py-1 pr-4">Commit</th>
                </tr>
              </thead>
              <tbody>
                {p.execucoes.map((r, i) => (
                  <tr key={`${r.data}-${i}`} className="border-b">
                    <td className="py-1 pr-4">{r.data}</td>
                    <td className="py-1 pr-4 font-mono text-xs">{r.comando}</td>
                    <td className="py-1 pr-4">{r.resultado}</td>
                    <td className="py-1 pr-4 font-mono text-xs">{r.commit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
    </section>
  );
}

// Projetos de jogos registrados: estado real do git (somente leitura).
function GameProjects() {
  const [projects, setProjects] = useState<StudioProject[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  // null = formulário fechado; "" = novo projeto; id = editando esse projeto
  const [editando, setEditando] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.studio
      .projects()
      .then((res) => {
        if (!cancelled) setProjects(res.projetos);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [versao]);

  if (error)
    return <p className="text-sm text-red-600">Não foi possível carregar os projetos: {error}</p>;
  if (!projects) return <p className="text-sm text-gray-500">Carregando projetos…</p>;

  const salvo = () => {
    setEditando(null);
    setVersao((v) => v + 1);
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-3">
        <h2 className="text-lg font-semibold">Projetos de jogos</h2>
        {editando === null && (
          <button
            type="button"
            className="border rounded px-2 py-1 text-sm"
            onClick={() => setEditando("")}
          >
            Novo projeto
          </button>
        )}
      </div>
      {editando !== null && (
        <ProjectForm
          key={editando}
          inicial={projects.find((p) => p.id === editando) ?? null}
          onSalvo={salvo}
          onCancelar={() => setEditando(null)}
        />
      )}
      {projects.length === 0 && <p className="text-sm text-gray-500">Nenhum projeto registrado.</p>}
      {projects.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left border-b">
              <th className="py-2 pr-4">Projeto</th>
              <th className="py-2 pr-4">Motor</th>
              <th className="py-2 pr-4">Branch</th>
              <th className="py-2 pr-4">Último commit</th>
              <th className="py-2 pr-4">Alterações</th>
              <th className="py-2 pr-4">Nota Obsidian</th>
              <th className="py-2 pr-4">Testes</th>
              <th className="py-2 pr-4" aria-label="Ações" />
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id} className="border-b align-top">
                <td className="py-2 pr-4">
                  {p.nome}
                  <div className="font-mono text-xs text-gray-500">{p.pasta}</div>
                  {!p.pastaExiste && (
                    <div className="text-xs text-red-600">pasta não encontrada</div>
                  )}
                </td>
                <td className="py-2 pr-4">{p.motor}</td>
                <td className="py-2 pr-4">{p.repositorio ? p.branch : "não é repositório git"}</td>
                <td className="py-2 pr-4">
                  {p.ultimoCommit
                    ? `${p.ultimoCommit.hash} · ${p.ultimoCommit.data} · ${p.ultimoCommit.assunto}`
                    : "—"}
                </td>
                <td className="py-2 pr-4">
                  {p.arquivosAlterados === null
                    ? "—"
                    : p.arquivosAlterados === 0
                      ? "limpo"
                      : `${p.arquivosAlterados} arquivo(s)`}
                </td>
                <td className="py-2 pr-4">{p.notaObsidianExiste ? "sim" : "não"}</td>
                <td className="py-2 pr-4 font-mono text-xs">{p.comandoTeste}</td>
                <td className="py-2 pr-4">
                  <button
                    type="button"
                    className="border rounded px-2 py-1"
                    onClick={() => setEditando(p.id)}
                  >
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {projects
        .filter((p) => p.pastaExiste)
        .map((p) => (
          <ProjectActions key={p.id} project={p} />
        ))}
    </section>
  );
}

const CAMPOS_PROJETO: {
  campo: keyof StudioProjectInput;
  rotulo: string;
  dica?: string;
  obrigatorio?: boolean;
}[] = [
  { campo: "nome", rotulo: "Nome", obrigatorio: true },
  { campo: "motor", rotulo: "Motor", dica: "ex.: Godot 4.7", obrigatorio: true },
  {
    campo: "pasta",
    rotulo: "Pasta",
    dica: "caminho absoluto, ex.: C:/Claude/meu-jogo",
    obrigatorio: true,
  },
  {
    campo: "notaObsidian",
    rotulo: "Nota de status (Obsidian)",
    dica: "caminho absoluto do STATUS.md",
  },
  {
    campo: "notaTestes",
    rotulo: "Nota de testes (Obsidian)",
    dica: "caminho absoluto do TESTS.md",
  },
  { campo: "comandoTeste", rotulo: "Comando de teste", dica: "ex.: npm test" },
  { campo: "comandoBuild", rotulo: "Comando de build", dica: "ex.: npm run build" },
  {
    campo: "comandoDev",
    rotulo: "Comando do servidor de dev",
    dica: "ex.: npm run dev -- --port 5181 --strictPort",
  },
  { campo: "urlPreview", rotulo: "URL do preview", dica: "ex.: http://localhost:5181" },
];

// Cria (inicial = null) ou edita um projeto do registro. O id só é escolhido na criação.
function ProjectForm({
  inicial,
  onSalvo,
  onCancelar,
}: {
  inicial: StudioProject | null;
  onSalvo: () => void;
  onCancelar: () => void;
}) {
  const [valores, setValores] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = { id: inicial?.id ?? "" };
    for (const { campo } of CAMPOS_PROJETO)
      v[campo] = (inicial?.[campo as keyof StudioProject] as string | null) ?? "";
    return v;
  });
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setSalvando(true);
    const dados = { ...valores } as unknown as StudioProjectInput;
    const req = inicial
      ? api.studio.updateProject(inicial.id, dados)
      : api.studio.createProject(dados);
    req
      .then(onSalvo)
      .catch((err: Error) => setErro(err.message))
      .finally(() => setSalvando(false));
  };

  const input = (campo: string, rotulo: string, dica?: string, obrigatorio?: boolean) => (
    <label key={campo} className="flex flex-col gap-1">
      <span>
        {rotulo}
        {obrigatorio && " *"}
      </span>
      <input
        className="border rounded px-2 py-1 font-mono text-xs"
        placeholder={dica}
        required={obrigatorio}
        value={valores[campo]}
        onChange={(e) => setValores((v) => ({ ...v, [campo]: e.target.value }))}
      />
    </label>
  );

  return (
    <form onSubmit={enviar} className="border rounded p-3 space-y-3 text-sm">
      <div className="font-medium">{inicial ? `Editar ${inicial.nome}` : "Novo projeto"}</div>
      <p className="text-gray-500">
        Grava em GAME_PROJECTS.json. Os comandos de teste e do servidor rodam na sua máquina quando
        você clica nos botões do projeto.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {inicial ? (
          <div className="flex flex-col gap-1">
            <span>Id</span>
            <code className="px-2 py-1 font-mono text-xs">{inicial.id}</code>
          </div>
        ) : (
          input("id", "Id", "letras minúsculas, números e hífen", true)
        )}
        {CAMPOS_PROJETO.map((c) => input(c.campo, c.rotulo, c.dica, c.obrigatorio))}
      </div>
      {erro && <p className="text-red-600">{erro}</p>}
      <div className="flex gap-2">
        <button type="submit" className="border rounded px-2 py-1" disabled={salvando}>
          {salvando ? "Salvando…" : "Salvar"}
        </button>
        <button type="button" className="border rounded px-2 py-1" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

// Game Preview e testes sob clique. Só os comandos do registro rodam; nada roda sozinho.
function ProjectActions({ project: p }: { project: StudioProject }) {
  const [dev, setDev] = useState<StudioDevStatus | null>(null);
  const [run, setRun] = useState<StudioTestRunLive | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const refresh = () => {
    api.studio
      .devStatus(p.id)
      .then(setDev)
      .catch(() => {});
    api.studio
      .testStatus(p.id)
      .then(setRun)
      .catch(() => {});
  };
  useEffect(refresh, [p.id]);
  // polls only while something runs
  const ativo = !!dev?.rodando || !!run?.rodando;
  useEffect(() => {
    if (!ativo) return;
    const t = setInterval(refresh, 1000);
    return () => clearInterval(t);
  }, [ativo, p.id]);

  const acao = (f: () => Promise<unknown>) => {
    setErro(null);
    f()
      .then(refresh)
      .catch((e: Error) => setErro(e.message));
  };

  return (
    <div className="border rounded p-3 space-y-2 text-sm">
      <div className="font-medium">{p.nome}: preview e testes</div>
      {erro && <p className="text-red-600">{erro}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <strong>Game Preview:</strong>
        {p.urlPreview ? (
          <a href={p.urlPreview} target="_blank" rel="noreferrer" className="underline font-mono">
            {p.urlPreview}
          </a>
        ) : (
          <span className="text-gray-500">sem urlPreview no registro</span>
        )}
        {p.comandoDev &&
          (dev?.rodando ? (
            <button
              type="button"
              className="border rounded px-2 py-1"
              onClick={() => acao(() => api.studio.devStop(p.id))}
            >
              Parar servidor
            </button>
          ) : (
            <button
              type="button"
              className="border rounded px-2 py-1"
              onClick={() => acao(() => api.studio.devStart(p.id))}
            >
              Iniciar servidor
            </button>
          ))}
        <span className="text-gray-500">
          {dev?.rodando
            ? `rodando (pid ${dev.pid})`
            : dev?.codigoSaida != null
              ? `parado (código ${dev.codigoSaida})`
              : "parado"}
        </span>
      </div>
      {p.comandoDev && <div className="font-mono text-xs text-gray-500">{p.comandoDev}</div>}
      {dev?.log && (
        <details>
          <summary className="cursor-pointer">Saída do servidor</summary>
          <pre className="whitespace-pre-wrap border rounded p-2 text-xs max-h-60 overflow-auto">
            {dev.log}
          </pre>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <strong>Testes:</strong>
        <code className="font-mono text-xs">{p.comandoTeste}</code>
        <button
          type="button"
          className="border rounded px-2 py-1"
          disabled={!!run?.rodando}
          onClick={() => acao(() => api.studio.testStart(p.id))}
        >
          {run?.rodando ? "Rodando…" : "Rodar testes"}
        </button>
        {run && !run.rodando && run.codigo !== null && (
          <span className={run.codigo === 0 ? "text-green-700" : "text-red-600"}>
            {run.codigo === 0 ? "passou" : `falhou (código ${run.codigo})`}
            {run.duracaoMs !== null && ` · ${(run.duracaoMs / 1000).toFixed(1)} s`}
          </span>
        )}
      </div>
      {run?.nota &&
        (run.nota.gravada ? (
          <p className="text-xs text-gray-500">
            Registrado no Obsidian: <code>{run.nota.caminho}</code>
          </p>
        ) : (
          <p className="text-xs text-red-600">Não registrado no Obsidian: {run.nota.motivo}</p>
        ))}
      {run?.saida && (
        <details open={!run.rodando && run.codigo !== 0}>
          <summary className="cursor-pointer">Saída dos testes</summary>
          <pre className="whitespace-pre-wrap border rounded p-2 text-xs max-h-80 overflow-auto">
            {run.saida}
          </pre>
        </details>
      )}
    </div>
  );
}

// Game Protocol: escolhe modo e nível e mostra o comando. Não executa a rodada:
// o comando é copiado e rodado pelo usuário no Claude Code (com a skill game-protocol).
function GameProtocolPanel() {
  const [data, setData] = useState<StudioProtocol | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modeIdx, setModeIdx] = useState(0);
  const [levelIdx, setLevelIdx] = useState(1);

  useEffect(() => {
    let cancelled = false;
    api.studio
      .protocol()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error)
    return (
      <p className="text-sm text-red-600">Não foi possível carregar o Game Protocol: {error}</p>
    );
  if (!data) return <p className="text-sm text-gray-500">Carregando Game Protocol…</p>;

  const mode = data.modos[modeIdx];
  const level = data.niveis[levelIdx];
  if (!mode || !level) return null;
  const command = `/game-protocol ${mode.slug} ${level.slug}`;

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Game Protocol</h2>
      <p className="text-sm text-gray-500">
        Escolha modo e nível para montar o comando. O dashboard não executa a rodada; copie o
        comando e rode no Claude Code.
      </p>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex flex-col gap-1">
          Modo
          <select
            className="border rounded px-2 py-1"
            value={modeIdx}
            onChange={(e) => setModeIdx(Number(e.target.value))}
          >
            {data.modos.map((m, i) => (
              <option key={m.id} value={i}>
                {m.id}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Nível
          <select
            className="border rounded px-2 py-1"
            value={levelIdx}
            onChange={(e) => setLevelIdx(Number(e.target.value))}
          >
            {data.niveis.map((l, i) => (
              <option key={l.id} value={i}>
                {l.id}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-sm">
        <strong>Foco:</strong> {mode.foco}. <strong>Nível:</strong> {level.descricao}.
      </p>
      <div className="text-sm">
        <strong>Agentes prioritários:</strong>{" "}
        {mode.agentes.length === 0
          ? "nenhum definido para este modo"
          : mode.agentes.map((a) => `${a.nome}${a.instalado ? "" : " (não instalado)"}`).join(", ")}
      </div>
      <div className="flex items-center gap-2 text-sm">
        <code className="border rounded px-2 py-1 bg-gray-50">{command}</code>
        <button
          type="button"
          className="border rounded px-2 py-1"
          onClick={() => void navigator.clipboard?.writeText(command)}
        >
          Copiar
        </button>
      </div>
    </section>
  );
}

// Organograma: coordenador no topo, um ramo por departamento, agentes abaixo.
// Verde = instalado; cinza tracejado = previsto. Cada nó abre a página do agente.
function OrgChart({ data }: { data: StudioCatalog }) {
  const coords = data.agentes.filter((a) => a.coordenador);
  const no = (a: StudioCatalogAgent) => (
    <Link
      key={a.id}
      to={`/studio/agents/${a.id}`}
      title={`${a.id} · ${a.instalado ? "instalado" : "previsto"}`}
      className={`block rounded px-2 py-1 text-xs border ${
        a.instalado
          ? "border-green-600 text-green-800 bg-green-50"
          : "border-dashed border-gray-400 text-gray-500"
      }`}
    >
      {a.nome}
    </Link>
  );
  return (
    <div className="space-y-2">
      <h2 className="text-lg font-semibold">Organograma</h2>
      <div className="overflow-x-auto">
        <div className="min-w-[900px] flex flex-col items-center">
          <div className="flex gap-2">
            {coords.length ? (
              coords.map(no)
            ) : (
              <span className="text-xs text-gray-500">sem coordenador no catálogo</span>
            )}
          </div>
          <div className="h-4 border-l border-gray-400" aria-hidden />
          <div
            className="w-full grid gap-3 border-t border-gray-400 pt-4"
            style={{
              gridTemplateColumns: `repeat(${data.departamentos.length || 1}, minmax(0, 1fr))`,
            }}
          >
            {data.departamentos.map((dep) => {
              const membros = data.agentes.filter(
                (a) => a.departamento === dep.id && !a.coordenador
              );
              const inst = membros.filter((a) => a.instalado).length;
              return (
                <div key={dep.id} className="space-y-2">
                  <div className="rounded border px-2 py-1 text-xs font-medium text-center">
                    {dep.id} · {dep.nome}
                    <div className="font-normal text-gray-500">
                      {inst}/{membros.length} instalados
                    </div>
                  </div>
                  <div className="space-y-1 border-l border-gray-300 pl-2 ml-2">
                    {membros.map(no)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// Catálogo oficial V2.1 (22 agentes, 6 departamentos) com o estado real de cada um.
function AgentCatalog() {
  const [data, setData] = useState<StudioCatalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [depFiltro, setDepFiltro] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState("");
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const alternar = (id: string) =>
    setSelecionados((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  useEffect(() => {
    let cancelled = false;
    api.studio
      .catalog()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error)
    return <p className="text-sm text-red-600">Não foi possível carregar o catálogo: {error}</p>;
  if (!data) return <p className="text-sm text-gray-500">Carregando catálogo…</p>;

  const termo = busca.trim().toLowerCase();
  const visiveis = data.agentes.filter(
    (a) =>
      (!depFiltro || a.departamento === depFiltro) &&
      (!estadoFiltro || a.estado === estadoFiltro) &&
      (!termo || `${a.nome} ${a.id} ${a.responsabilidade}`.toLowerCase().includes(termo))
  );
  const pedido = `Use os subagentes ${selecionados.join(", ")} nesta tarefa: `;

  return (
    <section className="space-y-4">
      <OrgChart data={data} />
      <h2 className="text-lg font-semibold">Catálogo de agentes (V2.1)</h2>
      <p className="text-sm text-gray-500">
        Previstos: {data.contagem.previstos} · Instalados: {data.contagem.instalados}. Agentes ainda
        não instalados aparecem como previstos; nenhum estado de execução é inferido.
      </p>
      <div className="flex flex-wrap gap-3 text-sm">
        <input
          className="border rounded px-2 py-1"
          placeholder="Buscar agente"
          aria-label="Buscar agente"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <select
          className="border rounded px-2 py-1"
          aria-label="Departamento"
          value={depFiltro}
          onChange={(e) => setDepFiltro(e.target.value)}
        >
          <option value="">Todos os departamentos</option>
          {data.departamentos.map((d) => (
            <option key={d.id} value={d.id}>
              {d.id} · {d.nome}
            </option>
          ))}
        </select>
        <select
          className="border rounded px-2 py-1"
          aria-label="Estado"
          value={estadoFiltro}
          onChange={(e) => setEstadoFiltro(e.target.value)}
        >
          <option value="">Todos os estados</option>
          <option value="disponível">Instalados</option>
          <option value="previsto">Previstos</option>
        </select>
      </div>
      {selecionados.length > 0 && (
        <div className="border rounded p-2 text-sm space-y-1">
          <div>
            <strong>Participantes ({selecionados.length}):</strong> {selecionados.join(", ")}
          </div>
          <div className="flex items-center gap-2">
            <code className="border rounded px-2 py-1 bg-gray-50">{pedido}</code>
            <button
              type="button"
              className="border rounded px-2 py-1"
              onClick={() => void navigator.clipboard?.writeText(pedido)}
            >
              Copiar
            </button>
            <button
              type="button"
              className="border rounded px-2 py-1"
              onClick={() => setSelecionados([])}
            >
              Limpar
            </button>
          </div>
        </div>
      )}
      {data.departamentos.map((dep) => {
        const members = visiveis.filter((a) => a.departamento === dep.id);
        if (members.length === 0) return null;
        return (
          <div key={dep.id} className="space-y-2">
            <h3 className="font-medium">
              {dep.id} · {dep.nome}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {members.map((a) => (
                <article key={a.id} className="border rounded p-3 space-y-1 text-sm">
                  <div className="flex justify-between gap-2">
                    <label className="flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={selecionados.includes(a.id)}
                        onChange={() => alternar(a.id)}
                        disabled={!a.instalado}
                        title={
                          a.instalado
                            ? "Selecionar como participante"
                            : "Só agentes instalados podem participar"
                        }
                      />
                      <Link to={`/studio/agents/${a.id}`} className="underline">
                        {a.nome}
                      </Link>
                    </label>
                    <span className={a.instalado ? "text-green-700" : "text-gray-500"}>
                      {a.estado}
                    </span>
                  </div>
                  <div className="font-mono text-xs text-gray-500">{a.id}</div>
                  <p>{a.responsabilidade}</p>
                  <p className="text-xs">
                    Modelo recomendado: {a.modeloRecomendado}
                    {a.instalado && a.modeloInstalado && (
                      <>
                        {" "}
                        · instalado: {a.modeloInstalado}
                        {a.modeloDiferente ? " (difere)" : ""}
                      </>
                    )}
                  </p>
                  {a.modosPrioritarios.length > 0 && (
                    <p className="text-xs">Protocolo: {a.modosPrioritarios.join(", ")}</p>
                  )}
                  <p className="text-xs">
                    {a.visto
                      ? `Visto nos eventos: ${a.visto.count} (último ${a.visto.last ?? "—"})`
                      : "Sem evento real registrado"}
                  </p>
                </article>
              ))}
            </div>
          </div>
        );
      })}
      {data.foraDoCatalogo.length > 0 && (
        <p className="text-xs text-gray-500">
          Instalados fora do catálogo: {data.foraDoCatalogo.join(", ")}
        </p>
      )}
    </section>
  );
}

// Notas do projeto Noname no Obsidian (somente leitura).
function ObsidianNotes() {
  const [notes, setNotes] = useState<StudioNote[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.studio
      .obsidianNotes()
      .then((res) => {
        if (!cancelled) setNotes(res.notes);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">Notas do projeto (Obsidian)</h2>
      {error && <p className="text-sm text-red-600">Não foi possível carregar as notas: {error}</p>}
      {!error && notes === null && <p className="text-sm text-gray-500">Carregando…</p>}
      {notes && notes.length === 0 && (
        <p className="text-sm text-gray-500">Nenhuma nota encontrada.</p>
      )}
      {notes && notes.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left border-b">
              <th className="py-2 pr-4">Nota</th>
              <th className="py-2 pr-4">ID</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">Atualizada</th>
              <th className="py-2 pr-4">Arquivo</th>
            </tr>
          </thead>
          <tbody>
            {notes.map((n) => (
              <tr key={n.file} className="border-b align-top">
                <td className="py-2 pr-4">{n.title}</td>
                <td className="py-2 pr-4 font-mono">{n.id ?? "—"}</td>
                <td className="py-2 pr-4">{n.status ?? "—"}</td>
                <td className="py-2 pr-4">{n.updated ?? "—"}</td>
                <td className="py-2 pr-4 font-mono text-xs">{n.file}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
