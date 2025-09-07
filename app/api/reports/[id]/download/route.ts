import { NextResponse } from "next/server"
import { readFile } from "fs/promises"
import { existsSync } from "fs"
import { join, basename, extname } from "path"

export const runtime = "nodejs"

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const reportPath = join(process.cwd(), "reports", `${params.id}.json`)
    if (!existsSync(reportPath)) {
      return NextResponse.json({ error: "Relatório não encontrado" }, { status: 404 })
    }
    const content = await readFile(reportPath, "utf-8")
    const report = JSON.parse(content)
    const filePath: string | null = report?.generatedFilePath || null
    if (!filePath || !existsSync(filePath)) {
      return NextResponse.json({ error: "Arquivo do relatório não encontrado" }, { status: 404 })
    }
    const data = await readFile(filePath)
    const name = basename(filePath)
    const ext = extname(name).toLowerCase()
    const ct =
      ext === ".csv"
        ? "text/csv"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    return new NextResponse(data, {
      headers: {
        "Content-Type": ct,
        "Content-Disposition": `attachment; filename="${name}"`,
      },
    })
  } catch (e) {
    return NextResponse.json({ error: "Falha ao baixar relatório" }, { status: 500 })
  }
}

