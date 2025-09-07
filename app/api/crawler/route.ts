import { NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { spawn } from 'child_process';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// Increase allowed duration for long-running bots (primarily for Vercel/serverful)
export const maxDuration = 300;

type RunResult = { code: number; stdout: string; stderr: string };

function runPythonOnce(python: string, args: string[], cwd: string): Promise<RunResult> {
  return new Promise((resolve) => {
    const env = { ...process.env, PYTHONIOENCODING: process.env.PYTHONIOENCODING || 'utf-8' } as NodeJS.ProcessEnv;
    const child = spawn(python, args, { cwd, windowsHide: true, env });

    let stdout = '';
    let stderr = '';

    const forward = process.env.FORWARD_CRAWLER_LOGS !== 'false';
    const cap = (s: string) => (s.length > 8000 ? s.slice(-8000) : s);

    child.stdout.on('data', (d) => {
      const text = d.toString();
      stdout = cap(stdout + text);
      if (forward) process.stdout.write(text);
    });
    child.stderr.on('data', (d) => {
      const text = d.toString();
      stderr = cap(stderr + text);
      if (forward) process.stderr.write(text);
    });
    child.on('error', (err) => {
      const msg = String(err?.message || err);
      if (forward) console.error('[crawler] spawn error:', msg);
      resolve({ code: -1, stdout, stderr: msg });
    });
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

async function runPythonWithFallback(args: string[], cwd: string): Promise<{ python: string } & RunResult> {
  const isWin = process.platform === 'win32';
  const candidates: string[] = [];
  const fromEnv = (process.env.PYTHON_EXECUTABLE || '').trim();
  if (fromEnv) candidates.push(fromEnv);
  if (isWin) {
    candidates.push('python', 'py');
  } else {
    candidates.push('python', 'python3');
  }
  // Deduplicate while preserving order
  const seen = new Set<string>();
  const tries = candidates.filter((c) => !!c && !seen.has(c) && (seen.add(c), true));

  let last: RunResult | null = null;
  for (const exe of tries) {
    const r = await runPythonOnce(exe, args, cwd);
    if (!(r.code === -1 && /ENOENT|not found/i.test(r.stderr))) {
      return { python: exe, ...r };
    }
    last = r;
  }
  return { python: tries[tries.length - 1] || 'python', ...(last || { code: -1, stdout: '', stderr: 'No python found' }) };
}

function resolveScriptPath(crawlerType: string): { script: string; cwd: string } {
  const root = process.cwd();
  const pub = path.join(root, 'public', 'crawler');

  const baseCandidates = [
    path.join(pub, 'Robo_IA_Comodidades'),
    path.join(pub, 'robo_ia_comodidades'),
  ];

  const normalizedType = crawlerType.toLowerCase();
  const scriptName = `bot_${normalizedType}.py`;

  for (const base of baseCandidates) {
    const typeDir = path.join(base, normalizedType);
    const candidate = path.join(typeDir, scriptName);
    if (fs.existsSync(candidate)) {
      return { script: candidate, cwd: typeDir };
    }
  }

  // Legacy: script directly in base folder
  for (const base of baseCandidates) {
    const candidate = path.join(base, scriptName);
    if (fs.existsSync(candidate)) {
      return { script: candidate, cwd: base };
    }
  }

  throw new Error(`Script do crawler não encontrado para tipo: ${crawlerType}`);
}

function findReportFile(preferPaths: string[] = []): string | null {
  const root = process.cwd();
  const candidates: string[] = [];

  candidates.push(...preferPaths);

  const bases = [
    path.join(root, 'public', 'crawler', 'Robo_IA_Comodidades'),
    path.join(root, 'public', 'crawler', 'robo_ia_comodidades'),
  ];
  const names = [
    'Relatorio_Comodidades.xlsx',
    'Relatório_Comodidades.xlsx',
    'relatorio_comodidades.xlsx',
  ];
  for (const b of bases) {
    for (const n of names) candidates.push(path.join(b, n));
  }

  for (const p of candidates) if (fs.existsSync(p)) return p;
  return null;
}

function ensureBotOutputDirs() {
  try {
    const repoAirbnbUpper = path.join(process.cwd(), 'public', 'crawler', 'Robo_IA_Comodidades', 'airbnb');
    const repoAirbnbLower = path.join(process.cwd(), 'public', 'crawler', 'robo_ia_comodidades', 'airbnb');
    const siblingRoot = path.dirname(process.cwd());
    const siblingPublic = path.join(siblingRoot, 'crawler-wecare', 'public');
    const siblingUpper = path.join(siblingPublic, 'crawler', 'Robo_IA_Comodidades', 'airbnb');
    const siblingLower = path.join(siblingPublic, 'crawler', 'robo_ia_comodidades', 'airbnb');
    const toCreate = [repoAirbnbUpper, repoAirbnbLower, siblingPublic, siblingUpper, siblingLower];
    for (const d of toCreate) {
      try { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); } catch {}
    }
  } catch {}
}

function candidateResultsFiles(): string[] {
  const list: string[] = [];
  const fromEnv = (process.env.RESULTS_JSON_PATH || '').trim();
  if (fromEnv) list.push(fromEnv);
  const siblingRoot = path.dirname(process.cwd());
  list.push(path.join(siblingRoot, 'crawler-wecare', 'public', 'resultados.json'));
  list.push(path.join(process.cwd(), 'public', 'resultados.json'));
  list.push(path.join(process.cwd(), 'public', 'crawler', 'Robo_IA_Comodidades', 'resultados.json'));
  list.push(path.join(process.cwd(), 'public', 'crawler', 'robo_ia_comodidades', 'resultados.json'));
  return list;
}

function readJsonLines(file: string): any[] {
  try {
    const raw = fs.readFileSync(file, 'utf-8');
    const lines = raw.split(/\r?\n/).filter(Boolean);
    const arr: any[] = [];
    for (const line of lines) {
      try { arr.push(JSON.parse(line)); } catch {}
    }
    return arr;
  } catch {
    return [];
  }
}

export async function POST(req: Request) {
  try {
    // Prevent concurrent executions that could clash with shared files
    if (globalThis.__crawlerRunning) {
      return NextResponse.json(
        { ok: false, error: 'Uma execução já está em andamento' },
        { status: 409 }
      );
    }

    let body: any = {};
    try {
      body = await req.json();
    } catch {}

    const url = new URL(req.url);
    const typeParam = url.searchParams.get('type');
    const crawlerType: string = (body?.type || body?.crawlerType || body?.crawler || typeParam || '').toString();

    if (!crawlerType) {
      return NextResponse.json({ ok: false, error: 'Parâmetro "type" é obrigatório' }, { status: 400 });
    }

    const { script, cwd: initialCwd } = resolveScriptPath(crawlerType);

    // Prepare a short run directory to avoid Windows MAX_PATH issues for image folders
    const sourceDir = initialCwd;
    const parent = path.dirname(initialCwd);
    const siteListInSource = path.join(sourceDir, 'sites_airbnb.txt');
    const siteListInParent = path.join(parent, 'sites_airbnb.txt');
    const verifyInSource = path.join(sourceDir, 'verifica_imagens_airbnb.py');
    const verifyInParent = path.join(parent, 'verifica_imagens_airbnb.py');

    const runBase = process.env.CRAWLER_RUN_BASE || path.join(os.tmpdir(), 'str-crawler');
    const runDir = path.join(runBase, `airbnb-${Date.now()}`);
    try { fs.mkdirSync(runDir, { recursive: true }); } catch {}
    // Copy required runtime files into runDir
    try {
      const siteSrc = fs.existsSync(siteListInSource) ? siteListInSource : (fs.existsSync(siteListInParent) ? siteListInParent : null);
      if (siteSrc) fs.copyFileSync(siteSrc, path.join(runDir, 'sites_airbnb.txt'));
    } catch {}
    try {
      const verifySrc = fs.existsSync(verifyInSource) ? verifyInSource : (fs.existsSync(verifyInParent) ? verifyInParent : null);
      if (verifySrc) fs.copyFileSync(verifySrc, path.join(runDir, 'verifica_imagens_airbnb.py'));
    } catch {}

    let cwd = runDir;

    const startedAt = Date.now();

    // Ensure expected output directories exist to avoid FileNotFoundError from the bot
    ensureBotOutputDirs();

    // Mark as running for the duration of the process
    // @ts-ignore
    globalThis.__crawlerRunning = true;
    const { python, code, stdout, stderr } = await runPythonWithFallback([script], cwd);
    // @ts-ignore
    globalThis.__crawlerRunning = false;

    // Gather JSON results produced by the bot (JSONL file)
    let resultsFile: string | null = null;
    for (const f of candidateResultsFiles()) {
      if (fs.existsSync(f)) { resultsFile = f; break; }
    }
    const results = resultsFile ? readJsonLines(resultsFile) : [];

    // Optionally expose a downloadable copy under public/reports
    let downloadUrlJson: string | null = null;
    let downloadUrlXlsx: string | null = null;
    let imagesManifestUrl: string | null = null;
    let reportId: string | null = null;
    let imagesBaseUrl: string | null = null;

    if (resultsFile && results.length) {
      const reportsRoot = path.join(process.cwd(), 'public', 'reports');
      if (!fs.existsSync(reportsRoot)) fs.mkdirSync(reportsRoot, { recursive: true });
      const id = `${Date.now()}`;
      const reportDir = path.join(reportsRoot, id);
      const imagesDir = path.join(reportDir, 'images');
      try { if (!fs.existsSync(reportDir)) fs.mkdirSync(reportDir, { recursive: true }); } catch {}
      try { if (!fs.existsSync(imagesDir)) fs.mkdirSync(imagesDir, { recursive: true }); } catch {}

      // Copy results.jsonl into folder and also keep legacy top-level file for backward compatibility
      const dstFolderJson = path.join(reportDir, 'resultados.json');
      const dstLegacyJson = path.join(reportsRoot, `${id}.json`);
      try { fs.copyFileSync(resultsFile, dstFolderJson); } catch {}
      try { fs.copyFileSync(resultsFile, dstLegacyJson); } catch {}
      downloadUrlJson = `/reports/${id}/resultados.json`;
      reportId = id;
      imagesBaseUrl = `/reports/${id}/images`;

      // Copy images from run directory into public folder and build manifest
      const manifest: Record<string, string[]> = {};
      try {
        const entries = fs.readdirSync(cwd, { withFileTypes: true });
        for (const ent of entries) {
          if (!ent.isDirectory()) continue;
          const srcFolder = path.join(cwd, ent.name);
          // Only copy if folder has any image files
          let files: string[] = [];
          try {
            files = fs
              .readdirSync(srcFolder)
              .filter((n) => /\.(jpe?g|png|gif|webp)$/i.test(n));
          } catch { files = []; }
          if (!files.length) continue;
          const dstFolder = path.join(imagesDir, ent.name);
          try { if (!fs.existsSync(dstFolder)) fs.mkdirSync(dstFolder, { recursive: true }); } catch {}
          for (const fname of files) {
            try { fs.copyFileSync(path.join(srcFolder, fname), path.join(dstFolder, fname)); } catch {}
          }
          manifest[ent.name] = files;
        }
      } catch {}
      try {
        const manifestPath = path.join(reportDir, 'images.json');
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
        imagesManifestUrl = `/reports/${id}/images.json`;
      } catch {}

      // Try to locate and copy the Excel workbook for download convenience
      const excelNames = [
        'Lista_Site_Comodidades_Airbnb.xlsx',
        'Relatorio_Comodidades.xlsx',
        'Relatório_Comodidades.xlsx',
        'relatorio_comodidades.xlsx',
      ];
      const excelBases = [
        path.join(path.dirname(process.cwd()), 'crawler-wecare', 'public', 'crawler', 'Robo_IA_Comodidades', 'airbnb'),
        path.join(process.cwd(), 'public', 'crawler', 'Robo_IA_Comodidades', 'airbnb'),
        path.join(process.cwd(), 'public', 'crawler', 'robo_ia_comodidades', 'airbnb'),
      ];
      let excelSrc: string | null = null;
      for (const b of excelBases) {
        for (const n of excelNames) {
          const p = path.join(b, n);
          if (fs.existsSync(p)) { excelSrc = p; break; }
        }
        if (excelSrc) break;
      }
      if (excelSrc) {
        const dstX = path.join(reportDir, 'relatorio.xlsx');
        try { fs.copyFileSync(excelSrc, dstX); downloadUrlXlsx = `/reports/${id}/relatorio.xlsx`; } catch {}
      }
    }

    const ok = code === 0 || results.length > 0;
    const resBody = {
      ok,
      type: crawlerType,
      script,
      cwd,
      python,
      code,
      startedAt,
      finishedAt: Date.now(),
      stdout: stdout?.slice(0, 4000),
      stderr: stderr?.slice(0, 4000),
      resultsCount: results.length,
      results,
      resultsFile,
      downloadUrlJson,
      id: reportId,
      downloadUrlXlsx,
      imagesBaseUrl,
      imagesManifestUrl,
    };

    return NextResponse.json(resBody, { status: ok ? 200 : 500 });
  } catch (err: any) {
    // @ts-ignore
    globalThis.__crawlerRunning = false;
    return NextResponse.json(
      { ok: false, error: err?.message ?? 'Erro inesperado' },
      { status: 500 }
    );
  }
}
