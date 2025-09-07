import { useRouter } from 'next/router';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

type ResultItem = { url?: string; sobre?: string; comodidades?: string };
type ImagesManifest = Record<string, string[]>;

function sanitizeFolderName(rawUrl: string): string {
  const allowed = "-_.() abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let out = '';
  for (const c of rawUrl) out += allowed.includes(c) ? c : '_';
  if (out.length > 180) out = out.slice(0, 180);
  return out;
}

export default function RelatorioDetalhadoPage() {
  const router = useRouter();
  const { id } = router.query as { id?: string };
  const [items, setItems] = useState<ResultItem[] | null>(null);
  const [manifest, setManifest] = useState<ImagesManifest>({});
  const [error, setError] = useState<string | null>(null);

  const base = id ? `/reports/${id}` : '';
  const jsonPrimary = id ? `${base}/resultados.json` : '';
  const jsonFallback = id ? `/reports/${id}.json` : '';
  const manifestUrl = id ? `${base}/images.json` : '';
  const downloadUrlXlsx = id ? `${base}/relatorio.xlsx` : '';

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
        const arr = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) as ResultItem[];
        if (active) setItems(arr);
      } catch (e: any) {
        if (active) setError(e?.message || 'Erro ao carregar relatório');
      }
    })();
    (async () => {
      try {
        const res = await fetch(manifestUrl);
        if (!res.ok) return; // Manifest é opcional
        const data = await res.json();
        if (typeof data === 'object' && data) setManifest(data);
      } catch {}
    })();
    return () => { active = false; };
  }, [id, jsonPrimary, jsonFallback, manifestUrl]);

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
      const folder = sanitizeFolderName(it.url || '');
      const files = manifest[folder] || [];
      const thumbs = files.slice(0, 8).map((f) => `${base}/images/${folder}/${f}`);
      return { idx, url: it.url || '', comodidadesList, sobreParagraphs, thumbs };
    });
  }, [items, manifest, base]);

  return (
    <main style={{ padding: 24, maxWidth: 1100, margin: '0 auto' }}>
      <h1>Relatório detalhado #{id}</h1>
      <p style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <a href={jsonPrimary} download>Baixar resultados (.json)</a>
        <span style={{ color: '#9ca3af' }}>|</span>
        {downloadUrlXlsx && <a href={downloadUrlXlsx} download>Baixar Excel (.xlsx)</a>}
        <span style={{ color: '#9ca3af' }}>|</span>
        <Link href={`/relatorios/${id}`}>Versão simples</Link>
        <span style={{ color: '#9ca3af' }}>|</span>
        <Link href="/">Voltar</Link>
      </p>

      {error && <p style={{ color: 'crimson' }}>Erro: {error}</p>}
      {!items && !error && <p>Carregando…</p>}
      {items && items.length === 0 && <p>Nenhum resultado encontrado.</p>}

      {pretty.map(({ idx, url, comodidadesList, sobreParagraphs, thumbs }) => (
        <section key={idx} style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 16, background: '#fff' }}>
          <h3 style={{ marginTop: 0 }}>
            <a href={url} target="_blank" rel="noreferrer">{url}</a>
          </h3>

          {thumbs.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8, marginBottom: 12 }}>
              {thumbs.map((src, i) => (
                <img key={i} src={src} alt={`foto ${i+1}`} style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 6, border: '1px solid #e5e7eb' }} />
              ))}
            </div>
          )}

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
                <ul style={{ margin: 0, paddingLeft: 18, columns: 2, columnGap: 24 }}>
                  {comodidadesList.map((c, i) => <li key={i} style={{ breakInside: 'avoid' }}>{c}</li>)}
                </ul>
              )}
            </div>
          </div>
        </section>
      ))}
    </main>
  );
}

