import { type NextRequest, NextResponse } from "next/server"
import { spawn } from "child_process"
import { join, dirname, extname, basename } from "path"
import { mkdir, writeFile, readdir, stat, readFile } from "fs/promises"
import { existsSync } from "fs"

export const runtime = "nodejs"

export async function POST(request: NextRequest) {
  try {
    const { crawlerType, filename } = await request.json()

    if (!crawlerType || !filename) {
      return NextResponse.json({ error: "Parâmetros obrigatórios não fornecidos" }, { status: 400 })
    }

    // Resolver script do bot conforme estrutura nova (e manter compatibilidade com antiga)
    const scriptPath = resolveScriptPath(crawlerType as string)
    const filePath = join(process.cwd(), "uploads", filename)
    const scriptDir = dirname(scriptPath)
    const startTime = Date.now()

    // Garante pastas de saída esperadas pelos bots (sem alterar o código dos bots)
    await ensureBotOutputDirs(crawlerType as string)

    // Pré-gerar arquivo de sites_<tipo>.txt a partir do arquivo enviado (se possível)
    try {
      await generateSitesFromInput(crawlerType as string, scriptDir, filePath)
    } catch (e) {
      console.warn("Não foi possível gerar sites_* a partir do input:", e)
    }

    // Executar script Python (tolerante a falhas)
    let result: any = null
    let runError: any = null
    try {
      const args = determineArgs(scriptPath, filePath)
      const extraEnv = await loadEnvForScript(scriptDir)
      result = await runPythonScript(scriptPath, args, { cwd: scriptDir, env: extraEnv })
    } catch (e: any) {
      console.error("Falha ao executar bot (continuando para tentar capturar arquivo gerado):", e)
      runError = e
    }

    // Tentar localizar o arquivo gerado pelo bot (Excel/CSV) após a execução
    const preferPaths: string[] = []
    // caminhos conhecidos de saída por tipo
    if ((crawlerType as string) === "airbnb") {
      preferPaths.push(
        join(process.cwd(), "public", "crawler", "Robo_IA_Comodidades", "airbnb", "Lista_Site_Comodidades_Airbnb.xlsx")
      )
    } else if ((crawlerType as string) === "booking") {
      preferPaths.push(
        join(process.cwd(), "public", "crawler", "Robo_IA_Comodidades", "booking", "Lista_Site_Comodidades_Booking.xlsx")
      )
    } else if ((crawlerType as string) === "hotels") {
      preferPaths.push(
        join(process.cwd(), "public", "crawler", "Robo_IA_Comodidades", "hoteis", "Lista_Site_Comodidades_Hoteis.xlsx"),
        join(process.cwd(), "public", "crawler", "Robo_IA_Comodidades", "hotels", "Lista_Site_Comodidades_Hotels.xlsx")
      )
    }

    const generatedFile = await findGeneratedOutput([
      scriptDir,
      join(process.cwd(), "outputs"),
      join(process.cwd(), "reports"),
      join(process.cwd(), "uploads"),
    ], startTime, preferPaths)

    // Analisar arquivo gerado (se encontrado)
    let analyzed: any = null
    if (generatedFile) {
      try {
        analyzed = await runPythonScript(
          join(process.cwd(), "scripts", "analyzer", "analyze_tabular.py"),
          [generatedFile],
          { cwd: process.cwd() }
        )
      } catch (e) {
        // Se análise falhar, segue com resultado original
        analyzed = null
      }
    }

    // Se nada foi gerado, tenta fallback: coletar amenities direto dos sites_* e criar um Excel mínimo
    let fallbackUsed = false
    let sitesForType: string | null = null
    if (!generatedFile) {
      const typeKey = (crawlerType as string) === "hotels" ? "hoteis" : (crawlerType as string)
      const candidate = join(scriptDir, `sites_${typeKey}.txt`)
      if (existsSync(candidate)) {
        sitesForType = candidate
        const outDir = join(process.cwd(), "public", "crawler", "Robo_IA_Comodidades", typeKey)
        await mkdir(outDir, { recursive: true })
        const outExcel =
          typeKey === "airbnb"
            ? join(outDir, "Lista_Site_Comodidades_Airbnb.xlsx")
            : typeKey === "booking"
            ? join(outDir, "Lista_Site_Comodidades_Booking.xlsx")
            : join(outDir, "Lista_Site_Comodidades_Hoteis.xlsx")

        try {
          const built = await runPythonScript(
            join(process.cwd(), "scripts", "fallback", "collect_amenities_from_sites.py"),
            [typeKey, candidate, outExcel],
            { cwd: process.cwd() }
          )
          if (existsSync(outExcel)) {
            generatedFile = outExcel
            fallbackUsed = true
            // re-analisa para montar o relatório
            analyzed = await runPythonScript(
              join(process.cwd(), "scripts", "analyzer", "analyze_tabular.py"),
              [generatedFile],
              { cwd: process.cwd() }
            )
          }
        } catch (e) {
          // fallback falhou, seguirá fluxo normal
        }
      }
    }

    // Se ainda assim nada foi gerado e o bot falhou, retornar erro
    if (!generatedFile && !result && runError) {
      return NextResponse.json(
        { error: `Falha ao executar o bot e nenhum arquivo foi gerado: ${String(runError)}` },
        { status: 500 }
      )
    }

    // Persistir relatório no servidor (arquivo JSON)
    const reportsDir = join(process.cwd(), "reports")
    await mkdir(reportsDir, { recursive: true })
    const reportId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const downloadApiUrl = `/api/reports/${reportId}/download`

    const payloadResult = analyzed || result || {}

    // Construir/atualizar relatório de comodidades no formato solicitado
    let matrixPath: string | null = null
    if (generatedFile) {
      try {
        const platformKey = (crawlerType as string) === "hotels" ? "hoteis" : (crawlerType as string)
        const built = await runPythonScript(
          join(process.cwd(), "scripts", "analyzer", "build_comodidades_matrix.py"),
          [platformKey, generatedFile, join(process.cwd(), "public", "crawler", "Robo_IA_Comodidades")],
          { cwd: process.cwd() }
        )
        if (built && (built as any).matrix_path) {
          matrixPath = (built as any).matrix_path as string
        }
      } catch (e) {
        // segue sem matrix
        matrixPath = null
      }
    }

    // Gera arquivo sites_*.txt com as URLs coletadas (a partir dos resultados analisados)
    let sitesUrl: string | null = null
    let sitesFilePath: string | null = null
    try {
      const rows: any[] = Array.isArray(payloadResult?.results) ? payloadResult.results : []
      const urls = extractUrlsFromRows(rows)
      if (urls.length) {
        // onde salvar: junto do Excel, na mesma pasta base por tipo
        const base = join(process.cwd(), "public", "crawler", "Robo_IA_Comodidades")
        const typeDir = (crawlerType as string) === "airbnb" ? "airbnb" : (crawlerType as string) === "booking" ? "booking" : "hoteis"
        const outDir = join(base, typeDir)
        await mkdir(outDir, { recursive: true })
        const fname = `sites_${crawlerType}.txt`
        sitesFilePath = join(outDir, fname)
        await writeFile(sitesFilePath, urls.join("\n"), "utf-8")
        // o download será exposto via /api/reports/[id]/sites
      }
    } catch (e) {
      // ignora falhas ao gerar sites
    }
    const reportPayload = {
      id: reportId,
      createdAt: new Date().toISOString(),
      crawlerType,
      filename,
      generatedFilePath: generatedFile || null,
      matrixFilePath: matrixPath,
      downloadUrl: downloadApiUrl,
      sitesFilePath: sitesFilePath,
      sitesUrl: sitesFilePath ? `/api/reports/${reportId}/sites` : null,
      summary: {
        total_records: payloadResult?.total_records ?? null,
        processed_records: payloadResult?.processed_records ?? null,
        success_rate: payloadResult?.success_rate ?? null,
        hotels_found: payloadResult?.hotels_found ?? payloadResult?.properties_found ?? null,
      },
      results: payloadResult?.results ?? [],
      raw: payloadResult,
    }
    const reportPath = join(reportsDir, `${reportId}.json`)
    await writeFile(reportPath, JSON.stringify(reportPayload, null, 2), "utf-8")

    // Resposta enxuta para evitar payloads grandes/instáveis: inclui apenas resumo e prévia
    const previewResults = Array.isArray(payloadResult?.results)
      ? (payloadResult.results as any[]).slice(0, 25)
      : []
    return NextResponse.json({
      reportId,
      downloadUrl: downloadApiUrl,
      matrixUrl: matrixPath ? `/api/reports/${reportId}/matrix` : null,
      sitesUrl: reportPayload.sitesUrl,
      total_records: reportPayload.summary.total_records,
      processed_records: reportPayload.summary.processed_records,
      success_rate: reportPayload.summary.success_rate,
      hotels_found: reportPayload.summary.hotels_found,
      results: previewResults,
    })
  } catch (error) {
    console.error("Erro no processamento:", error)
    return NextResponse.json({ error: "Erro interno do servidor" }, { status: 500 })
  }
}

function runPythonScript(
  scriptPath: string,
  args: string[] = [],
  opts?: { cwd?: string; env?: Record<string, string | undefined> }
): Promise<any> {
  return new Promise((resolve, reject) => {
    const candidates = Array.from(
      new Set([
        process.env.PYTHON_EXECUTABLE,
        process.env.PYTHON,
        process.platform === "win32" ? "python" : "python3",
        process.platform === "win32" ? "py" : "python",
        "python3",
        "python",
      ].filter(Boolean) as string[])
    )

    let attempt = 0

    const trySpawn = () => {
      const cmd = candidates[attempt]
      if (!cmd) {
        reject(new Error("Nenhum comando Python encontrado (python/python3)."))
        return
      }

      let stdout = ""
      let stderr = ""

      const child = spawn(cmd, [scriptPath, ...args], {
        cwd: opts?.cwd,
        env: { ...process.env, ...(opts?.env || {}), PYTHONIOENCODING: "utf-8" },
      })

      child.stdout.on("data", (data) => { stdout += data.toString() })
      child.stderr.on("data", (data) => { stderr += data.toString() })

      child.on("error", (err: any) => {
        if ((err as any)?.code === "ENOENT" && attempt < candidates.length - 1) {
          attempt += 1
          trySpawn()
          return
        }
        console.error("Erro ao executar Python:", err)
        reject(err)
      })

      child.on("close", (code) => {
        if (code !== 0) {
          console.error("Erro no script Python:", stderr)
          reject(new Error(`Script Python falhou com código ${code}: ${stderr}`))
          return
        }
        try {
          const start = stdout.indexOf("{")
          const end = stdout.lastIndexOf("}")
          if (start !== -1 && end !== -1 && end > start) {
            const jsonStr = stdout.slice(start, end + 1)
            const result = JSON.parse(jsonStr)
            resolve(result)
            return
          }
          resolve({ message: "Script executado com sucesso (sem JSON detectado)", output: stdout })
        } catch (parseError) {
          console.error("Erro ao parsear resultado:", parseError)
          resolve({ message: "Script executado mas resultado não pôde ser parseado", output: stdout })
        }
      })
    }

    trySpawn()
  })
}

function resolveScriptPath(crawlerType: string): string {
  const root = process.cwd()
  const candidatesByType: Record<string, string[]> = {
    booking: [
      join(root, "scripts", "booking", "bot_booking.py"),
      join(root, "scripts", "booking_crawler.py"),
    ],
    airbnb: [
      join(root, "scripts", "airbnb", "bot_airbnb.py"),
      join(root, "scripts", "airbnb_crawler.py"),
    ],
    hotels: [
      // prioriza caminho informado pelo usuário
      join(root, "scripts", "hoteis", "bot_hoteis.py"),
      join(root, "scripts", "hotels", "bot_hotels.py"),
      join(root, "scripts", "hotels_crawler.py"),
    ],
  }
  const cand = candidatesByType[crawlerType] || []
  for (const p of cand) {
    if (existsSync(p)) return p
  }
  // Última tentativa: scripts/<type>.py
  const fallback = join(root, "scripts", `${crawlerType}.py`)
  if (existsSync(fallback)) return fallback
  throw new Error(`Script do crawler não encontrado para tipo: ${crawlerType}`)
}

async function findGeneratedOutput(dirs: string[], sinceMs: number, preferPaths: string[] = []): Promise<string | null> {
  const exts = new Set([".xlsx", ".xls", ".csv", ".xlsm", ".xlsb"]) // arquivos aceitáveis
  let newest: { path: string; mtimeMs: number } | null = null

  async function walk(dir: string) {
    try {
      const entries = await readdir(dir, { withFileTypes: true })
      for (const ent of entries) {
        const full = join(dir, ent.name)
        if (ent.isDirectory()) {
          await walk(full)
        } else {
          const ext = extname(ent.name).toLowerCase()
          if (exts.has(ext)) {
            const st = await stat(full)
            if (st.mtimeMs >= sinceMs - 1000) {
              if (!newest || st.mtimeMs > newest.mtimeMs) newest = { path: full, mtimeMs: st.mtimeMs }
            }
          }
        }
      }
    } catch {}
  }

  for (const d of dirs) {
    if (existsSync(d)) await walk(d)
  }
  if (newest?.path) return newest.path
  // fallback: retorna algum caminho conhecido que exista, mesmo se antigo
  for (const p of preferPaths) {
    if (existsSync(p)) return p
  }
  return null
}

async function ensureBotOutputDirs(crawlerType: string) {
  // Muitos bots salvam em public/crawler/Robo_IA_Comodidades/<tipo>/...xlsx
  const base = join(process.cwd(), "public", "crawler", "Robo_IA_Comodidades")
  const map: Record<string, string[]> = {
    booking: [join(base, "booking")],
    airbnb: [join(base, "airbnb")],
    hotels: [join(base, "hoteis"), join(base, "hotels")],
  }
  const dirs = map[crawlerType] || []
  for (const d of dirs) {
    await mkdir(d, { recursive: true }).catch(() => {})
  }
}

function determineArgs(scriptPath: string, filePath: string): string[] {
  const lc = scriptPath.replace(/\\/g, "/").toLowerCase()
  const base = basename(lc)
  // Bots novos geralmente não esperam argumentos; crawlers antigos sim
  if (base.startsWith("bot_") && base.endsWith(".py")) {
    return []
  }
  return [filePath]
}

async function loadEnvForScript(scriptDir: string): Promise<Record<string, string>> {
  const candidates = [
    join(scriptDir, ".env"),
    join(process.cwd(), "scripts", ".env"),
    join(process.cwd(), ".env"),
  ]
  const out: Record<string, string> = {}

  for (const p of candidates) {
    try {
      const data = await readFile(p, "utf-8")
      parseDotEnv(data, out)
    } catch (_) {
      // ignore missing
    }
  }
  return out
}

function parseDotEnv(content: string, target: Record<string, string>) {
  const lines = content.split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith("#")) continue
    const eq = line.indexOf("=")
    if (eq === -1) continue
    const key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!(key in target)) {
      target[key] = val
    }
  }
}

function extractUrlsFromRows(rows: any[]): string[] {
  const preferredKeys = new Set([
    "url",
    "file_url",
    "link",
    "listing_url",
    "site",
    "source_url",
    "page_url",
    "urls",
    "links",
  ])
  const out: string[] = []
  const seen = new Set<string>()

  const addUrl = (raw: string) => {
    if (!raw) return
    let s = raw.trim()
    if (!s) return
    // normaliza aspas
    s = s.replace(/^"|"$/g, "")
    // prefixa esquema se parecer domínio/caminho
    if (!/^https?:\/\//i.test(s) && /^(www\.|[\w-]+\.[\w.-]+).*/i.test(s)) {
      s = `https://${s}`
    }
    // valida formato básico
    if (!/^https?:\/\//i.test(s)) return
    if (!seen.has(s)) {
      seen.add(s)
      out.push(s)
    }
  }

  const extractFromValue = (val: any) => {
    if (val == null) return
    if (Array.isArray(val)) {
      for (const item of val) extractFromValue(item)
      return
    }
    let s = String(val)
    if (!s) return
    // tenta achar múltiplas URLs usando regex
    const urlRegex = /https?:\/\/[^\s"'<>]+/gi
    const matches = s.match(urlRegex)
    if (matches && matches.length) {
      for (const m of matches) addUrl(m)
      return
    }
    // tenta separar por vírgula/; / espaço
    for (const chunk of s.split(/[\s,;]+/)) {
      addUrl(chunk)
    }
  }

  for (const r of rows) {
    const lowerMap: Record<string, any> = {}
    Object.keys(r || {}).forEach((k) => (lowerMap[k.toLowerCase()] = r[k]))

    // 1) tenta pelas chaves preferidas
    let foundPreferred = false
    for (const key of Object.keys(lowerMap)) {
      if (preferredKeys.has(key)) {
        extractFromValue(lowerMap[key])
        foundPreferred = true
      }
    }

    // 2) se não achou, escaneia todos os campos à procura de URLs
    if (!foundPreferred) {
      for (const key of Object.keys(lowerMap)) {
        extractFromValue(lowerMap[key])
      }
    }
  }
  return out
}

async function generateSitesFromInput(crawlerType: string, scriptDir: string, inputFilePath: string) {
  try {
    // Analisa o arquivo de entrada para extrair possíveis URLs
    const analyzer = join(process.cwd(), "scripts", "analyzer", "analyze_tabular.py")
    const analyzed = await runPythonScript(analyzer, [inputFilePath], { cwd: process.cwd() })
    const rows: any[] = Array.isArray(analyzed?.results) ? analyzed.results : []
    const urls = extractUrlsFromRows(rows)
    if (!urls.length) return

    const typeKey = crawlerType === "hotels" ? "hoteis" : crawlerType
    const fname = `sites_${typeKey}.txt`
    const targetInScript = join(scriptDir, fname)
    await writeFile(targetInScript, urls.join("\n"), "utf-8")

    // Também replica em public/crawler/Robo_IA_Comodidades/<tipo>/ para inspeção
    const base = join(process.cwd(), "public", "crawler", "Robo_IA_Comodidades")
    const typeDir = crawlerType === "airbnb" ? "airbnb" : crawlerType === "booking" ? "booking" : "hoteis"
    const outDir = join(base, typeDir)
    await mkdir(outDir, { recursive: true })
    await writeFile(join(outDir, fname), urls.join("\n"), "utf-8")
  } catch (e) {
    // Se falhar, segue sem seeds
    throw e
  }
}
