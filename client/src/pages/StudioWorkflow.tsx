/**
 * @file StudioWorkflow.tsx
 * @description Workflow visual do estúdio: o fluxo planejado de agentes desenhado
 * como grafo, aceso pelos eventos reais da sessão escolhida. Atualiza a cada 3 s.
 * Somente leitura. Personalização local da cópia de teste.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, type StudioWorkflow } from "../lib/api";

const NO_L = 160;
const NO_A = 58;
const COL = 210;
const LIN = 90;
const MARGEM = 20;
/** free band above and below the nodes for off-plan arrows */
const ARCO = 60;
const TOPO = MARGEM + ARCO;

const ESTILO = {
  rodando: { borda: "#d97706", fundo: "rgba(217,119,6,0.15)", rotulo: "rodando" },
  concluido: { borda: "#16a34a", fundo: "rgba(22,163,74,0.15)", rotulo: "concluído" },
  nenhum: { borda: "#9ca3af", fundo: "transparent", rotulo: "sem evento" },
} as const;

export function StudioWorkflowPanel() {
  const [data, setData] = useState<StudioWorkflow | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sessao, setSessao] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    const carregar = () =>
      api.studio
        .workflow(sessao)
        .then((d) => {
          if (!cancelled) {
            setData(d);
            setErro(null);
          }
        })
        .catch((e: Error) => {
          if (!cancelled) setErro(e.message);
        });
    void carregar();
    const t = setInterval(carregar, 3000); // events.jsonl is not on the WebSocket, so poll
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [sessao]);

  if (erro && !data)
    return <p className="text-sm text-red-600">Não foi possível carregar o workflow: {erro}</p>;
  if (!data) return <p className="text-sm text-gray-500">Carregando workflow…</p>;

  // node positions: one column per stage, roles of a stage stacked and centered
  const maxLinhas = Math.max(...data.etapas.map((c) => c.length));
  const pos = new Map<string, { x: number; y: number }>();
  data.etapas.forEach((col, i) =>
    col.forEach((papel, j) =>
      pos.set(papel, {
        x: MARGEM + i * COL,
        y: TOPO + ((maxLinhas - col.length) * LIN) / 2 + j * LIN,
      })
    )
  );
  const BASE = TOPO + (maxLinhas - 1) * LIN + NO_A;
  const largura = MARGEM * 2 + (data.etapas.length - 1) * COL + NO_L;
  const altura = BASE + ARCO + MARGEM;

  const seta = (de: string, para: string) => {
    const a = pos.get(de);
    const b = pos.get(para);
    if (!a || !b) return null;
    return { x1: a.x + NO_L, y1: a.y + NO_A / 2, x2: b.x, y2: b.y + NO_A / 2 };
  };
  const planejada = new Set(data.ligacoesPlanejadas.map((l) => `${l.de}>${l.para}`));

  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">Workflow do estúdio</h2>
      <p className="text-sm text-gray-500">
        Fluxo planejado dos agentes. Cada papel acende só com evento real dos hooks nesta sessão; as
        setas cheias mostram a ordem em que os papéis de fato começaram. Atualiza a cada 3 s.
      </p>

      {data.sessoes.length === 0 ? (
        <p className="text-sm text-gray-500">
          Nenhuma sessão com agentes do estúdio nos eventos ainda.
        </p>
      ) : (
        <label className="flex items-center gap-2 text-sm">
          Sessão
          <select
            className="border rounded px-2 py-1 font-mono text-xs"
            value={data.sessao ?? ""}
            onChange={(e) => setSessao(e.target.value)}
          >
            {data.sessoes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id.slice(0, 8)} · {new Date(s.fim).toLocaleString("pt-BR")} · {s.papeis}{" "}
                papel(éis)
              </option>
            ))}
          </select>
          {data.sessao && (
            <Link to={`/sessions/${data.sessao}`} className="underline text-xs">
              abrir sessão
            </Link>
          )}
          {data.sessao && !data.encerrada && (
            <span className="text-xs text-amber-600">sessão sem SessionEnd</span>
          )}
        </label>
      )}

      <div className="overflow-x-auto">
        <svg
          width={largura}
          height={altura}
          viewBox={`0 0 ${largura} ${altura}`}
          role="img"
          aria-label="Diagrama do fluxo de agentes do estúdio"
        >
          <defs>
            <marker
              id="wf-seta"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M0,0 L10,5 L0,10 z" fill="#6366f1" />
            </marker>
            <marker
              id="wf-seta-plan"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto"
            >
              <path d="M0,0 L10,5 L0,10 z" fill="#9ca3af" />
            </marker>
          </defs>

          {data.ligacoesPlanejadas.map((l) => {
            const s = seta(l.de, l.para);
            return (
              s && (
                <line
                  key={`p-${l.de}-${l.para}`}
                  {...s}
                  stroke="#9ca3af"
                  strokeDasharray="4 4"
                  markerEnd="url(#wf-seta-plan)"
                />
              )
            );
          })}

          {data.transicoes.map((t) => {
            const a = pos.get(t.de);
            const b = pos.get(t.para);
            if (!a || !b) return null;
            let x1, y1, x2, y2, cx, cy;
            if (planejada.has(`${t.de}>${t.para}`)) {
              ({ x1, y1, x2, y2 } = seta(t.de, t.para)!);
              cy = (y1 + y2) / 2;
            } else if (a.x === b.x) {
              // same stage (parallel roles): loop out of the right edges
              x1 = x2 = a.x + NO_L;
              y1 = a.y + NO_A / 2;
              y2 = b.y + NO_A / 2;
              cx = a.x + NO_L + 50;
              cy = (y1 + y2) / 2;
            } else {
              // off-plan hops arc through the free band above (forward) or below (backward)
              // the nodes, from node edge centers, so they never cross a box
              const acima = b.x > a.x;
              x1 = a.x + NO_L / 2;
              x2 = b.x + NO_L / 2;
              y1 = acima ? a.y : a.y + NO_A;
              y2 = acima ? b.y : b.y + NO_A;
              const faixa = acima ? TOPO - ARCO / 2 : BASE + ARCO / 2;
              cy = 2 * faixa - (y1 + y2) / 2; // quadratic peak lands on the band
            }
            cx ??= (x1 + x2) / 2;
            // label at the curve's midpoint (quadratic at t = 0.5)
            const mx = ((x1 + x2) / 2 + cx) / 2;
            const my = ((y1 + y2) / 2 + cy) / 2;
            return (
              <g key={`t-${t.de}-${t.para}`}>
                <path
                  d={`M${x1},${y1} Q${cx},${cy} ${x2},${y2}`}
                  fill="none"
                  stroke="#6366f1"
                  strokeWidth={1.5 + Math.min(t.n, 4)}
                  markerEnd="url(#wf-seta)"
                  opacity={0.8}
                />
                <text x={mx} y={my - 4} textAnchor="middle" fontSize="11" fill="#6366f1">
                  {t.n}×
                </text>
              </g>
            );
          })}

          {data.etapas.flat().map((papel) => {
            const p = pos.get(papel)!;
            const info = data.papeis[papel];
            const est = ESTILO[info ? info.estado : "nenhum"];
            return (
              <Link key={papel} to={`/studio/agents/${papel}`}>
                <g>
                  <title>
                    {info
                      ? `${papel}: ${est.rotulo} · ${info.execucoes} execução(ões) · ${info.ferramentas} uso(s) de ferramenta`
                      : `${papel}: sem evento nesta sessão`}
                  </title>
                  <rect
                    x={p.x}
                    y={p.y}
                    width={NO_L}
                    height={NO_A}
                    rx={8}
                    fill={est.fundo}
                    stroke={est.borda}
                    strokeWidth={info ? 2 : 1}
                    strokeDasharray={info ? undefined : "4 3"}
                  />
                  <text
                    x={p.x + NO_L / 2}
                    y={p.y + 23}
                    textAnchor="middle"
                    fontSize="12"
                    fill="currentColor"
                  >
                    {papel}
                  </text>
                  <text
                    x={p.x + NO_L / 2}
                    y={p.y + 42}
                    textAnchor="middle"
                    fontSize="11"
                    fill={est.borda}
                  >
                    {info ? `${est.rotulo} · ${info.execucoes}×` : est.rotulo}
                  </text>
                </g>
              </Link>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap gap-4 text-xs text-gray-500">
        <span>
          <span style={{ color: ESTILO.concluido.borda }}>■</span> concluído
        </span>
        <span>
          <span style={{ color: ESTILO.rodando.borda }}>■</span> rodando (início sem evento de fim)
        </span>
        <span>□ sem evento</span>
        <span>- - - fluxo planejado</span>
        <span style={{ color: "#6366f1" }}>→ ordem real de início</span>
      </div>
      {data.ordem.length > 0 && (
        <p className="text-xs">
          <strong>Ordem real:</strong> {data.ordem.join(" → ")}
        </p>
      )}
      {data.foraDoFluxo.length > 0 && (
        <p className="text-xs text-gray-500">
          Agentes desta sessão fora do fluxo: {data.foraDoFluxo.join(", ")}
        </p>
      )}
    </section>
  );
}
