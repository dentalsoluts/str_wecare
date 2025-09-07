import { NextResponse } from "next/server"
import { readFile } from "fs/promises"
import { join } from "path"

export const runtime = "nodejs"

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const reportPath = join(process.cwd(), "reports", `${params.id}.json`)
    const content = await readFile(reportPath, "utf-8")
    const json = JSON.parse(content)
    return NextResponse.json(json)
  } catch (e: any) {
    return NextResponse.json({ error: "Relatório não encontrado" }, { status: 404 })
  }
}

