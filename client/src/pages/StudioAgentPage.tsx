/**
 * @file StudioAgentPage.tsx
 * @description Página de um agente do estúdio: dados do catálogo, arquivo instalado
 * (modelo, ferramentas, skills, instruções), execuções e histórico dos eventos reais.
 * Somente leitura. Personalização local da cópia de teste.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { api, type StudioAgentDetail } from "../lib/api";

export function StudioAgentPage() {
  const { id = "" } = useParams();
  const [data, setData] = useState<StudioAgentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    api.studio
      .agent(id)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const back = (
    <Link to="/studio" className="text-sm underline">
      ← Estúdio
    </Link>
  );
  if (error)
    return (
      <div className="p-6 space-y-2">
        {back}
        <p className="text-sm text-red-600">Não foi possível carregar o agente: {error}</p>
      </div>
    );
  if (!data)
    return (
      <div className="p-6 space-y-2">
        {back}
        <p className="text-sm text-gray-500">Carregando…</p>
      </div>
    );

  const c = data.catalogo;
  const inst = data.instalado;
  return (
    <div className="p-6 space-y-5 text-sm">
      {back}
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">{c?.nome ?? data.id}</h1>
        <div className="font-mono text-xs text-gray-500">{data.id}</div>
        <p>
          {inst ? (
            <span className="text-green-700">instalado</span>
          ) : (
            <span className="text-gray-500">previsto (sem arquivo em ~/.claude/agents)</span>
          )}
          {c && (
            <>
              {" "}
              · Departamento {c.departamento} · {c.departamentoNome ?? "—"}
            </>
          )}
          {c?.coordenador && <> · coordenador</>}
        </p>
      </header>

      {c && (
        <section className="space-y-1">
          <h2 className="font-semibold">Catálogo</h2>
          <p>{c.responsabilidade}</p>
          <p>Modelo recomendado: {c.modeloRecomendado}</p>
          <p>
            Modos do Game Protocol:{" "}
            {c.modosPrioritarios.length ? c.modosPrioritarios.join(", ") : "nenhum"}
          </p>
        </section>
      )}

      {inst && (
        <section className="space-y-1">
          <h2 className="font-semibold">Arquivo instalado</h2>
          <p>{inst.description || "—"}</p>
          <p>
            Modelo: {inst.model ?? "herda da sessão"}
            {c && inst.model && inst.model !== c.modeloRecomendado && " (difere do recomendado)"}
          </p>
          <p>Ferramentas: {inst.tools.length ? inst.tools.join(", ") : "todas (sem restrição)"}</p>
          <p>
            Skills associadas:{" "}
            {inst.skills.length
              ? inst.skills.join(", ")
              : "nenhuma declarada (campo skills do arquivo do agente)"}
          </p>
          <details>
            <summary className="cursor-pointer">Instruções do agente</summary>
            <pre className="whitespace-pre-wrap border rounded p-2 mt-1 text-xs">
              {inst.prompt || "—"}
            </pre>
          </details>
        </section>
      )}

      <section className="space-y-1">
        <h2 className="font-semibold">Execuções (tarefas)</h2>
        <p className="text-gray-500">
          Vindas dos eventos dos hooks. Concorrência máxima observada: {data.concorrenciaMax}.
        </p>
        {data.execucoes.length === 0 ? (
          <p className="text-gray-500">Nenhuma execução registrada.</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="text-left border-b">
                <th className="py-1 pr-4">Início</th>
                <th className="py-1 pr-4">Fim</th>
                <th className="py-1 pr-4">Estado</th>
                <th className="py-1 pr-4">Eventos</th>
                <th className="py-1 pr-4">Ferramentas</th>
                <th className="py-1 pr-4">Sessão</th>
              </tr>
            </thead>
            <tbody>
              {data.execucoes.map((r) => (
                <tr key={r.id} className="border-b align-top">
                  <td className="py-1 pr-4">{fmt(r.inicio)}</td>
                  <td className="py-1 pr-4">{fmt(r.fim)}</td>
                  <td className="py-1 pr-4">{r.terminou ? "terminou" : "sem evento de fim"}</td>
                  <td className="py-1 pr-4">{r.eventos}</td>
                  <td className="py-1 pr-4">
                    {Object.entries(r.ferramentas)
                      .map(([t, n]) => `${t} ×${n}`)
                      .join(", ") || "—"}
                  </td>
                  <td className="py-1 pr-4">
                    <Link to={`/sessions/${r.sessao}`} className="font-mono text-xs underline">
                      {r.sessao.slice(0, 8)}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="space-y-1">
        <h2 className="font-semibold">Histórico de eventos</h2>
        {data.historico.length === 0 ? (
          <p className="text-gray-500">Nenhum evento.</p>
        ) : (
          <ul className="font-mono text-xs space-y-0.5">
            {data.historico.map((h, i) => (
              <li key={`${h.ts}-${i}`}>
                {fmt(h.ts)} · {h.evento}
                {h.ferramenta && ` · ${h.ferramenta}`}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function fmt(ts: string) {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString("pt-BR");
}
