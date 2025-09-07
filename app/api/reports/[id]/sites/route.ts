import { NextResponse } from "next/server"
import { readFile } from "fs/promises"
import { existsSync } from "fs"
import { join, basename } from "path"

export const runtime = "nodejs"

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const reportPath = join(process.cwd(), "reports", `${params.id}.json`)
    if (!existsSync(reportPath)) {
      return NextResponse.json({ error: "Relatório não encontrado" }, { status: 404 })
    }
    const content = await readFile(reportPath, "utf-8")
    const report = JSON.parse(content)
    const sitesFile: string | null = report?.sitesFilePath || null
    if (!sitesFile || !existsSync(sitesFile)) {
      return NextResponse.json({ error: "Arquivo sites não encontrado" }, { status: 404 })
    }
    const data = await readFile(sitesFile)
    const name = basename(sitesFile)
    return new NextResponse(data, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
      },
    })
  } catch (e) {
    return NextResponse.json({ error: "Falha ao baixar arquivo de sites" }, { status: 500 })
  }
}

