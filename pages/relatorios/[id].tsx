import { useRouter } from 'next/router';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

type ResultItem = { url?: string; sobre?: string; comodidades?: string };

export default function RelatorioPage() {
  const router = useRouter();
  const { id } = router.query as { id?: string };
  const [items, setItems] = useState<ResultItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const jsonPrimary = id ? `/reports/${id}/resultados.json` : '';
  const jsonFallback = id ? `/reports/${id}.json` : '';
  const downloadUrlXlsx = id ? `/reports/${id}/relatorio.xlsx` : '';

  useEffect(() => {
    if (!id) return;
    let active = true;
    (async () => {
      try {
        let res = await fetch(jsonPrimary);
        if (!res.ok) res = await fetch(jsonFallback);
        if (!res.ok) throw new Error('Falha ao carregar o relatório');
        const text = await res.text();
        const lines = text.split(/\r?\n/).filter(Boolean);
        const arr = lines.map((l) => {
          try { return JSON.parse(l); } catch { return null; }
        }).filter(Boolean) as ResultItem[];
        if (active) setItems(arr);
      } catch (e: any) {
        if (active) setError(e?.message || 'Erro ao carregar');
      }
    })();
    return () => { active = false; };
  }, [id, downloadUrlJson]);

  const pretty = useMemo(() => {
    return (items || []).map((it, idx) => {
      const comodidadesList = (it.comodidades || '')
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      const sobreParagraphs = (it.sobre || '')
        .split(/\n{2,}|\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      return { idx, url: it.url || '', comodidadesList, sobreParagraphs };
    });
  }, [items]);

  return (
    <main style={{ padding: 24, maxWidth: 900, margin: '0 auto' }}>
      <h1>Relatório #{id}</h1>
      <p>
        <a href={jsonPrimary} download>Baixar resultados (.json)</a>
        {" "}|{" "}
        <a href={jsonFallback} download>(alternativo)</a>
        {downloadUrlXlsx && (
          <>
            {" "}|{" "}
            <a href={downloadUrlXlsx} download>Baixar Excel (.xlsx)</a>
          </>
        )}
      </p>

      {error && <p style={{ color: 'crimson' }}>Erro: {error}</p>}
      {!items && !error && <p>Carregando…</p>}

      {items && items.length === 0 && <p>Nenhum resultado encontrado.</p>}

      {pretty.map(({ idx, url, comodidadesList, sobreParagraphs }) => (
        <section key={idx} style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>
            <a href={url} target="_blank" rel="noreferrer">{url}</a>
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div>
              <h4 style={{ margin: '8px 0' }}>Sobre este espaço</h4>
              {sobreParagraphs.length === 0 ? (
                <p style={{ color: '#6b7280' }}>[NÃO ENCONTRADO]</p>
              ) : (
                sobreParagraphs.map((p, i) => <p key={i} style={{ margin: '6px 0' }}>{p}</p>)
              )}
            </div>
            <div>
              <h4 style={{ margin: '8px 0' }}>Comodidades</h4>
              {comodidadesList.length === 0 ? (
                <p style={{ color: '#6b7280' }}>[NÃO ENCONTRADO]</p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {comodidadesList.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              )}
            </div>
          </div>
        </section>
      ))}

      <p style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <Link href={`/relatorios/${id}/detalhado`}>Ver detalhado (com fotos)</Link>
        <span style={{ color: '#9ca3af' }}>|</span>
        <Link href="/">Voltar</Link>
      </p>
    </main>
  );
}
