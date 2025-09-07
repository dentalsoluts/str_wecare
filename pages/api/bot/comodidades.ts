import type { NextApiRequest, NextApiResponse } from 'next';
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';

function runPython(python: string, args: string[]) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(python, args, { cwd: process.cwd(), windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

function findBotFolder() {
  const base = path.join(process.cwd(), 'public', 'crawler');
  const lower = path.join(base, 'robo_ia_comodidades');
  const upper = path.join(base, 'Robo_IA_Comodidades');
  if (fs.existsSync(lower)) return lower;
  if (fs.existsSync(upper)) return upper;
  return lower; // default target even if not present yet
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const botDir = findBotFolder();
    const script = path.join(botDir, 'bot_airbnb.py');
    if (!fs.existsSync(script)) {
      return res.status(400).json({ ok: false, error: `Bot não encontrado em ${script}` });
    }

    const python = process.env.PYTHON_EXECUTABLE || 'python';
    const { code, stdout, stderr } = await runPython(python, [script]);

    if (code !== 0) {
      return res.status(500).json({
        ok: false,
        error: 'Falha ao executar o bot',
        code,
        stderr: stderr?.slice(0, 4000),
      });
    }

    const possibleNames = [
      'Relatorio_Comodidades.xlsx',
      'Relatório_Comodidades.xlsx',
      'relatorio_comodidades.xlsx',
    ];

    let src: string | null = null;
    for (const name of possibleNames) {
      const p = path.join(botDir, name);
      if (fs.existsSync(p)) {
        src = p;
        break;
      }
    }

    if (!src) {
      return res.status(404).json({ ok: false, error: 'Relatório não encontrado após a execução do bot' });
    }

    const reportsDir = path.join(process.cwd(), 'public', 'reports');
    if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir, { recursive: true });

    const id = `${Date.now()}`;
    const dst = path.join(reportsDir, `${id}.xlsx`);
    fs.copyFileSync(src, dst);

    return res.status(200).json({
      ok: true,
      id,
      downloadUrl: `/reports/${id}.xlsx`,
      stdout: stdout?.slice(0, 1000),
    });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message ?? 'Erro inesperado' });
  }
}

