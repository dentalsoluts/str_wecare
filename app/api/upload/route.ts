import { type NextRequest, NextResponse } from "next/server"
import { writeFile, mkdir } from "fs/promises"
import { join, extname } from "path"

export const runtime = "nodejs"

export async function POST(request: NextRequest) {
  try {
    const data = await request.formData()
    const file: File | null = data.get("file") as unknown as File

    if (!file) {
      return NextResponse.json({ error: "Nenhum arquivo foi enviado" }, { status: 400 })
    }

    // Verificar se é um arquivo Excel/CSV (variações comuns)
    const allowedExt = new Set([".xlsx", ".xls", ".xlsm", ".xlsb", ".xlt", ".xltx", ".xltm", ".csv"])
    const fileExt = extname(file.name || "").toLowerCase()
    if (!allowedExt.has(fileExt)) {
      return NextResponse.json(
        { error: "Apenas arquivos do Excel ou CSV são aceitos (.xls, .xlsx, .xlsm, .xlsb, .xlt, .xltx, .xltm, .csv)" },
        { status: 400 }
      )
    }

    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)

    // Salvar arquivo na pasta uploads
    const uploadsDir = join(process.cwd(), "uploads")
    const filename = `${Date.now()}-${file.name}`
    const filepath = join(uploadsDir, filename)

    // Garante que a pasta de uploads exista
    await mkdir(uploadsDir, { recursive: true })
    await writeFile(filepath, buffer)

    return NextResponse.json({
      message: "Arquivo enviado com sucesso",
      filename,
      filepath,
      size: file.size,
    })
  } catch (error) {
    console.error("Erro no upload:", error)
    return NextResponse.json({ error: "Erro interno do servidor" }, { status: 500 })
  }
}
