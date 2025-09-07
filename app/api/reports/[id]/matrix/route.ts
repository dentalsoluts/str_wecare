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
    const matrixFile: string | null = report?.matrixFilePath || null
    if (!matrixFile || !existsSync(matrixFile)) {
      return NextResponse.json({ error: "Relatório de comodidades não encontrado" }, { status: 404 })
    }
    const data = await readFile(matrixFile)
    const name = basename(matrixFile)
    return new NextResponse(data, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}"`,
      },
    })
  } catch (e) {
    return NextResponse.json({ error: "Falha ao baixar relatório de comodidades" }, { status: 500 })
  }
}

