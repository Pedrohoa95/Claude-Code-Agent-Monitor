/**
 * @file StudioCanvas.tsx
 * @description Mostra os diagramas .canvas (JSON Canvas) do Obsidian do projeto,
 * somente leitura. Notas de arquivo abrem no Obsidian. Personalização local.
 */
import { useEffect, useState } from "react";
import { api, type StudioCanvas, type StudioCanvasNode } from "../lib/api";

// JSON Canvas preset colors 1–6; any other value is used as a CSS color (hex)
const CORES: Record<string, string> = {
  "1": "#ef4444",
  "2": "#f97316",
  "3": "#eab308",
  "4": "#22c55e",
  "5": "#06b6d4",
  "6": "#a855f7",
};
const cor = (c: string | null, padrao: string) => (c ? (CORES[c] ?? c) : padrao);
const PAD = 40;

function ancora(n: StudioCanvasNode, lado: string | null, outro: StudioCanvasNode) {
  const cx = n.x + n.width / 2;
  const cy = n.y + n.height / 2;
  // no side given: pick the side facing the other node
  const s =
    lado ??
    (Math.abs(outro.x - n.x) >= Math.abs(outro.y - n.y)
      ? outro.x > n.x
        ? "right"
        : "left"
      : outro.y > n.y
        ? "bottom"
        : "top");
  if (s === "top") return { x: cx, y: n.y, dx: 0, dy: -1 };
  if (s === "bottom") return { x: cx, y: n.y + n.height, dx: 0, dy: 1 };
  if (s === "left") return { x: n.x, y: cy, dx: -1, dy: 0 };
  return { x: n.x + n.width, y: cy, dx: 1, dy: 0 };
}

// Light markdown: drop emphasis/code markers and turn [[link|alias]] into its alias.
const texto = (t: string) =>
  t
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/^#+\s*/gm, "");

export function StudioCanvasPanel() {
  const [canvases, setCanvases] = useState<StudioCanvas[] | null>(null);
  const [pasta, setPasta] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.studio
      .canvases()
      .then((d) => {
        if (!cancelled) {
          setCanvases(d.canvases);
          setPasta(d.pasta);
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setErro(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (erro)
    return <p className="text-sm text-red-600">Não foi possível carregar os diagramas: {erro}</p>;
  if (!canvases) return <p className="text-sm text-gray-500">Carregando diagramas…</p>;

  const c = canvases[idx];
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">Diagramas do Obsidian</h2>
      <p className="text-sm text-gray-500">
        Arquivos .canvas de <code>{pasta}</code>, somente leitura. Clique numa nota para abri-la no
        Obsidian.
      </p>
      {canvases.length === 0 ? (
        <p className="text-sm text-gray-500">Nenhum arquivo .canvas encontrado.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 text-sm" role="tablist">
            {canvases.map((cv, i) => (
              <button
                key={cv.arquivo}
                type="button"
                role="tab"
                aria-selected={i === idx}
                className={`border rounded px-2 py-1 ${i === idx ? "font-semibold border-indigo-500" : ""}`}
                onClick={() => setIdx(i)}
              >
                {cv.nome}
              </button>
            ))}
          </div>
          {c &&
            (c.erro ? (
              <p className="text-sm text-red-600">Arquivo inválido: {c.erro}</p>
            ) : (
              <CanvasSvg canvas={c} />
            ))}
        </>
      )}
    </section>
  );
}

function CanvasSvg({ canvas }: { canvas: StudioCanvas }) {
  if (canvas.nodes.length === 0) return <p className="text-sm text-gray-500">Diagrama vazio.</p>;
  const minX = Math.min(...canvas.nodes.map((n) => n.x)) - PAD;
  const minY = Math.min(...canvas.nodes.map((n) => n.y)) - PAD;
  const maxX = Math.max(...canvas.nodes.map((n) => n.x + n.width)) + PAD;
  const maxY = Math.max(...canvas.nodes.map((n) => n.y + n.height)) + PAD;
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
  // groups first so they sit behind the other nodes
  const ordem = [...canvas.nodes].sort(
    (a, b) => (a.type === "group" ? -1 : 0) - (b.type === "group" ? -1 : 0)
  );

  return (
    <div className="overflow-auto border rounded" style={{ maxHeight: 640 }}>
      <svg
        width="100%"
        style={{ minWidth: Math.min(maxX - minX, 900), display: "block" }}
        viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`}
        role="img"
        aria-label={`Diagrama ${canvas.nome}`}
      >
        <defs>
          <marker
            id="cv-seta"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M0,0 L10,5 L0,10 z" fill="#9ca3af" />
          </marker>
        </defs>

        {canvas.edges.map((e) => {
          const a = byId.get(e.fromNode)!;
          const b = byId.get(e.toNode)!;
          const p = ancora(a, e.fromSide, b);
          const q = ancora(b, e.toSide, a);
          const k = Math.max(40, Math.hypot(q.x - p.x, q.y - p.y) / 3);
          const d = `M${p.x},${p.y} C${p.x + p.dx * k},${p.y + p.dy * k} ${q.x + q.dx * k},${q.y + q.dy * k} ${q.x},${q.y}`;
          return (
            <g key={e.id}>
              <path
                d={d}
                fill="none"
                stroke={cor(e.color, "#9ca3af")}
                strokeWidth={2}
                markerEnd="url(#cv-seta)"
              />
              {e.label && (
                <text
                  x={(p.x + q.x) / 2 + ((p.dx + q.dx) * k) / 4}
                  y={(p.y + q.y) / 2 + ((p.dy + q.dy) * k) / 4 - 6}
                  textAnchor="middle"
                  fontSize="13"
                  fill="currentColor"
                  stroke="var(--color-bg, #111)"
                  strokeWidth={4}
                  paintOrder="stroke"
                >
                  {e.label}
                </text>
              )}
            </g>
          );
        })}

        {ordem.map((n) => {
          const borda = cor(n.color, n.type === "file" ? "#6366f1" : "#9ca3af");
          const conteudo =
            n.type === "file"
              ? `${n.file?.split("/").pop() ?? ""}${n.existe === false ? " (não encontrado)" : ""}`
              : n.type === "group"
                ? (n.label ?? "")
                : n.type === "link"
                  ? (n.url ?? "")
                  : texto(n.text ?? "");
          const caixa = (
            <g>
              <title>{n.type === "file" ? n.file : conteudo}</title>
              <rect
                x={n.x}
                y={n.y}
                width={n.width}
                height={n.height}
                rx={8}
                fill={n.type === "group" ? "transparent" : `${borda}1f`}
                stroke={borda}
                strokeWidth={n.type === "group" ? 1 : 2}
                strokeDasharray={n.type === "group" ? "6 4" : undefined}
              />
              <foreignObject x={n.x} y={n.y} width={n.width} height={n.height}>
                <div
                  style={{
                    padding: 10,
                    fontSize: 13,
                    lineHeight: 1.35,
                    overflow: "hidden",
                    height: "100%",
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                    fontWeight: n.type === "file" || n.type === "group" ? 600 : 400,
                  }}
                >
                  {conteudo}
                </div>
              </foreignObject>
            </g>
          );
          if (n.type === "file" && n.caminho && n.existe) {
            return (
              <a key={n.id} href={`obsidian://open?path=${encodeURIComponent(n.caminho)}`}>
                {caixa}
              </a>
            );
          }
          if (n.type === "link" && n.url && /^https?:\/\//.test(n.url)) {
            return (
              <a key={n.id} href={n.url} target="_blank" rel="noreferrer">
                {caixa}
              </a>
            );
          }
          return <g key={n.id}>{caixa}</g>;
        })}
      </svg>
    </div>
  );
}
