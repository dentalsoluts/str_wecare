"use client"

import type React from "react"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Sidebar } from "@/components/sidebar"
import { Upload, Play, CheckCircle, AlertCircle, Building2, Home, Hotel, Download, FileText } from "lucide-react"
import { cn } from "@/lib/utils"

type CrawlerType = "booking" | "airbnb" | "hotels" | null
type ProcessingStatus = "idle" | "uploading" | "processing" | "completed" | "error"

const crawlerOptions = [
  {
    id: "booking" as const,
    name: "Booking.com",
    description: "Extrair dados de hotéis e acomodações do Booking.com",
    icon: Building2,
    color: "bg-blue-500",
  },
  {
    id: "airbnb" as const,
    name: "Airbnb",
    description: "Coletar informações de propriedades do Airbnb",
    icon: Home,
    color: "bg-pink-500",
  },
  {
    id: "hotels" as const,
    name: "Hotéis Gerais",
    description: "Crawler genérico para sites de hotéis diversos",
    icon: Hotel,
    color: "bg-green-500",
  },
]

export default function CrawlerPage() {
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [selectedCrawler, setSelectedCrawler] = useState<CrawlerType>(null)
  const [uploadedFile, setUploadedFile] = useState<File | null>(null)
  const [uploadedFilename, setUploadedFilename] = useState<string>("")
  const [processingStatus, setProcessingStatus] = useState<ProcessingStatus>("idle")
  const [dragActive, setDragActive] = useState(false)
  const [results, setResults] = useState<any>(null)
  const [processingLogs, setProcessingLogs] = useState<string[]>([])
  const [showReport, setShowReport] = useState(false)
  const router = useRouter()

  const startProcessing = async (crawlerType: CrawlerType, filename: string) => {
    if (!crawlerType || !filename) return
    try {
      setProcessingStatus("processing")
      setProcessingLogs(["Iniciando processamento..."])
      const result = await runCrawler(crawlerType, filename)
      if ((result as any)?.error) throw new Error((result as any).error)
      setResults(result)
      setProcessingStatus("completed")
      setProcessingLogs((prev) => [...prev, "Processamento concluído com sucesso!"])
    } catch (error) {
      console.error("Erro no processamento:", error)
      setProcessingStatus("error")
      setProcessingLogs((prev) => [
        ...prev,
        `Erro: ${error instanceof Error ? error.message : "Erro desconhecido"}`,
      ])
    }
  }

  const normalizeForExport = (rows: any[]) => {
    return rows.map((row) => {
      const out: Record<string, any> = {}
      Object.entries(row || {}).forEach(([k, v]) => {
        if (v === null || v === undefined) {
          out[k] = ""
        } else if (Array.isArray(v)) {
          out[k] = v.join(", ")
        } else if (typeof v === "object") {
          try {
            out[k] = JSON.stringify(v)
          } catch {
            out[k] = String(v)
          }
        } else {
          out[k] = v
        }
      })
      return out
    })
  }

  const handleDownloadExcel = async () => {
    if (!results?.results || results.results.length === 0) return
    const data = normalizeForExport(results.results)
    try {
      // tenta gerar .xlsx via xlsx; se não houver, cai para CSV
      // @ts-ignore
      const mod = await import("xlsx").catch(() => null)
      const XLSX = (mod && (mod as any).default) || mod
      if (XLSX) {
        const ws = XLSX.utils.json_to_sheet(data)
        const wb = XLSX.utils.book_new()
        XLSX.utils.book_append_sheet(wb, ws, "Resultados")
        const wbout = XLSX.write(wb, { bookType: "xlsx", type: "array" })
        const blob = new Blob([wbout], { type: "application/octet-stream" })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = `crawler-resultados-${selectedCrawler || "geral"}.xlsx`
        a.click()
        URL.revokeObjectURL(url)
      } else {
        // fallback para CSV
        const headers = Array.from(
          data.reduce((set: Set<string>, r: any) => {
            Object.keys(r).forEach((k) => set.add(k))
            return set
          }, new Set<string>())
        )
        const csvRows = [headers.join(",")]
        data.forEach((row) => {
          const line = headers
            .map((h) => {
              const cell = row[h] ?? ""
              const s = String(cell).replace(/"/g, '""')
              return `"${s}` + `"`
            })
            .join(",")
          csvRows.push(line)
        })
        const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = `crawler-resultados-${selectedCrawler || "geral"}.csv`
        a.click()
        URL.revokeObjectURL(url)
      }
    } catch (e) {
      console.error("Falha ao exportar resultados:", e)
    }
    setShowReport(true)
  }

  const getReportColumns = (): string[] => {
    const rows: any[] = results?.results || []
    if (!rows.length) return []
    const preferredByType: Record<Exclude<CrawlerType, null>, string[]> = {
      booking: [
        "source_row",
        "name",
        "price",
        "rating",
        "location",
        "availability",
        "checkin_date",
        "checkout_date",
      ],
      airbnb: [
        "source_row",
        "title",
        "price_per_night",
        "rating",
        "reviews_count",
        "host_name",
        "property_type",
        "guests_capacity",
        "location",
        "amenities",
        "checkin_date",
        "checkout_date",
      ],
      hotels: [
        "source_row",
        "name",
        "price",
        "rating",
        "location",
        "source_website",
        "amenities",
        "availability",
        "checkin_date",
        "checkout_date",
      ],
    }
    const dynamic = Array.from(
      rows.slice(0, 5).reduce((set: Set<string>, r: any) => {
        Object.keys(r || {}).forEach((k) => set.add(k))
        return set
      }, new Set<string>())
    )
    const preferred = selectedCrawler ? preferredByType[selectedCrawler] : []
    const ordered = [...preferred.filter((c) => dynamic.includes(c)), ...dynamic.filter((c) => !preferred.includes(c))]
    return ordered
  }

  const isExcelFile = (file: File) => {
    const name = file?.name || ""
    const ext = name.includes(".") ? name.split(".").pop()?.toLowerCase() : ""
    return ["xls", "xlsx", "xlsm", "xlsb", "xlt", "xltx", "xltm", "csv"].includes(ext || "")
  }

  useEffect(() => {
    const auth = localStorage.getItem("isAuthenticated")
    if (!auth) {
      router.push("/login")
    } else {
      setIsAuthenticated(true)
    }
  }, [router])

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true)
    } else if (e.type === "dragleave") {
      setDragActive(false)
    }
  }

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0]
      if (isExcelFile(file)) {
        setUploadedFile(file)
        // Upload imediato ao soltar o arquivo
        try {
          setProcessingStatus("uploading")
          setProcessingLogs(["Fazendo upload do arquivo..."])
          const filename = await uploadFile(file)
          setUploadedFilename(filename)
          setProcessingLogs(["Arquivo enviado com sucesso"]) 
          // Se já houver um crawler selecionado, inicia automaticamente
          if (selectedCrawler) {
            await startProcessing(selectedCrawler, filename)
          } else {
            setProcessingStatus("idle")
          }
        } catch (err) {
          console.error("Erro no upload:", err)
          setProcessingStatus("error")
          setProcessingLogs(["Erro no upload do arquivo"]) 
        }
      }
    }
  }

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0]
      if (!isExcelFile(file)) {
        setProcessingStatus("error")
        setProcessingLogs(["Tipo de arquivo inválido. Selecione um arquivo Excel/CSV."])
        return
      }
      setUploadedFile(file)
      // Upload imediato ao selecionar o arquivo
      try {
        setProcessingStatus("uploading")
        setProcessingLogs(["Fazendo upload do arquivo..."])
        const filename = await uploadFile(file)
        setUploadedFilename(filename)
        setProcessingLogs(["Arquivo enviado com sucesso"]) 
        if (selectedCrawler) {
          await startProcessing(selectedCrawler, filename)
        } else {
          setProcessingStatus("idle")
        }
      } catch (err) {
        console.error("Erro no upload:", err)
        setProcessingStatus("error")
        setProcessingLogs(["Erro no upload do arquivo"]) 
      }
    }
  }

  const uploadFile = async (file: File): Promise<string> => {
    const formData = new FormData()
    formData.append("file", file)

    const response = await fetch("/api/upload", {
      method: "POST",
      body: formData,
    })

    if (!response.ok) {
      throw new Error("Erro no upload do arquivo")
    }

    const result = await response.json()
    return result.filename
  }

  const runCrawler = async (crawlerType: string, filename: string) => {
    const response = await fetch("/api/crawler", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        crawlerType,
        filename,
      }),
    })

    if (!response.ok) {
      throw new Error("Erro no processamento do crawler")
    }

    return await response.json()
  }

  const handleStartCrawler = async () => {
    if (!selectedCrawler || !uploadedFilename) return

    await startProcessing(selectedCrawler, uploadedFilename)
  }

  const getStatusIcon = () => {
    switch (processingStatus) {
      case "uploading":
      case "processing":
        return <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary" />
      case "completed":
        return <CheckCircle className="h-4 w-4 text-green-500" />
      case "error":
        return <AlertCircle className="h-4 w-4 text-red-500" />
      default:
        return null
    }
  }

  const getStatusText = () => {
    switch (processingStatus) {
      case "uploading":
        return "Fazendo upload do arquivo..."
      case "processing":
        return "Processando dados com Python..."
      case "completed":
        return "Processamento concluído com sucesso!"
      case "error":
        return "Erro durante o processamento"
      default:
        return ""
    }
  }

  if (!isAuthenticated) {
    return <div>Carregando...</div>
  }

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      <main className="flex-1 p-6">
        <div className="max-w-6xl mx-auto">
          <div className="mb-8">
            <h1 className="text-3xl font-bold text-foreground mb-2">Crawler</h1>
            <p className="text-muted-foreground">
              Selecione o tipo de crawler, faça upload do arquivo Excel e inicie o processamento
            </p>
          </div>

          {/* Crawler Selection */}
          <div className="mb-8">
            <h2 className="text-xl font-semibold mb-4">Selecione o Tipo de Crawler</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {crawlerOptions.map((option) => {
                const Icon = option.icon
                const isSelected = selectedCrawler === option.id
                return (
                  <Card
                    key={option.id}
                    className={cn(
                      "cursor-pointer transition-all duration-200 hover:shadow-md",
                      isSelected && "ring-2 ring-primary border-primary",
                    )}
                    onClick={() => setSelectedCrawler(option.id)}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-3">
                        <div className={cn("p-2 rounded-lg", option.color)}>
                          <Icon className="h-5 w-5 text-white" />
                        </div>
                        <div>
                          <CardTitle className="text-lg">{option.name}</CardTitle>
                          {isSelected && (
                            <Badge variant="default" className="mt-1">
                              Selecionado
                            </Badge>
                          )}
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <CardDescription>{option.description}</CardDescription>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          </div>

          {/* File Upload */}
          <div className="mb-8">
            <h2 className="text-xl font-semibold mb-4">Upload do Arquivo Excel</h2>
            <Card>
              <CardContent className="p-6">
                <div
                  className={cn(
                    "border-2 border-dashed rounded-lg p-8 text-center transition-colors",
                    dragActive ? "border-primary bg-primary/5" : "border-muted-foreground/25",
                    uploadedFile && "border-green-500 bg-green-50",
                  )}
                  onDragEnter={handleDrag}
                  onDragLeave={handleDrag}
                  onDragOver={handleDrag}
                  onDrop={handleDrop}
                >
                  {uploadedFile ? (
                    <div className="space-y-2">
                      <CheckCircle className="h-12 w-12 text-green-500 mx-auto" />
                      <p className="text-lg font-medium text-green-700">Arquivo carregado com sucesso!</p>
                      <p className="text-sm text-muted-foreground">{uploadedFile.name}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setUploadedFile(null)
                      setUploadedFilename("")
                      setProcessingStatus("idle")
                      setProcessingLogs([])
                    }}
                  >
                    Remover arquivo
                  </Button>
                </div>
              ) : (
                    <div className="space-y-4">
                      <Upload className="h-12 w-12 text-muted-foreground mx-auto" />
                      <div>
                        <p className="text-lg font-medium">Arraste e solte seu arquivo Excel aqui</p>
                        <p className="text-sm text-muted-foreground">ou clique para selecionar</p>
                      </div>
                      <input
                        type="file"
                        accept=".xls,.xlsx,.xlsm,.xlsb,.xlt,.xltx,.xltm,.csv"
                        onChange={handleFileInput}
                        className="hidden"
                        id="file-upload"
                      />
                      <Button variant="outline" onClick={() => document.getElementById("file-upload")?.click()}>
                        Selecionar Arquivo
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Processing Section */}
          <div className="mb-8">
            <h2 className="text-xl font-semibold mb-4">Processamento</h2>
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="space-y-2">
                    <p className="font-medium">
                      Status:{" "}
                      {selectedCrawler
                        ? `Crawler ${crawlerOptions.find((o) => o.id === selectedCrawler)?.name}`
                        : "Nenhum crawler selecionado"}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Arquivo: {uploadedFile ? uploadedFile.name : uploadedFilename || "Nenhum arquivo carregado"}
                    </p>
                    {processingStatus !== "idle" && (
                      <div className="flex items-center gap-2">
                        {getStatusIcon()}
                        <span className="text-sm">{getStatusText()}</span>
                      </div>
                    )}
                  </div>
                  <Button
                    onClick={handleStartCrawler}
                    disabled={
                      !selectedCrawler ||
                      !uploadedFilename ||
                      processingStatus === "processing" ||
                      processingStatus === "uploading"
                    }
                    className="gap-2"
                  >
                    <Play className="h-4 w-4" />
                    {processingStatus === "processing" || processingStatus === "uploading"
                      ? "Processando..."
                      : "Iniciar Crawler"}
                  </Button>
                </div>

                {processingLogs.length > 0 && (
                  <div className="mt-4 p-4 bg-muted rounded-lg">
                    <h4 className="font-medium mb-2">Logs de Processamento:</h4>
                    <div className="space-y-1 text-sm font-mono">
                      {processingLogs.map((log, index) => (
                        <div key={index} className="text-muted-foreground">
                          {log}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {processingStatus === "completed" && results && (
            <div>
              <h2 className="text-xl font-semibold mb-4">Resultados</h2>
              <Card>
                <CardHeader>
                  <CardTitle className="text-green-600">Processamento Concluído</CardTitle>
                  <CardDescription>
                    O crawler Python foi executado com sucesso. Confira os resultados abaixo.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                    <div className="text-center p-4 bg-muted rounded-lg">
                      <p className="text-2xl font-bold text-primary">{results.total_records || 0}</p>
                      <p className="text-sm text-muted-foreground">Registros no Excel</p>
                    </div>
                    <div className="text-center p-4 bg-muted rounded-lg">
                      <p className="text-2xl font-bold text-primary">{results.success_rate || 0}%</p>
                      <p className="text-sm text-muted-foreground">Taxa de sucesso</p>
                    </div>
                    <div className="text-center p-4 bg-muted rounded-lg">
                      <p className="text-2xl font-bold text-primary">
                        {results.hotels_found || results.properties_found || 0}
                      </p>
                      <p className="text-sm text-muted-foreground">Itens encontrados</p>
                    </div>
                  </div>

                  {/* Mostrar alguns resultados */}
                  {results.results && results.results.length > 0 && (
                    <div className="mb-4">
                      <h4 className="font-medium mb-2">Primeiros Resultados:</h4>
                      <div className="space-y-2 max-h-60 overflow-y-auto">
                        {results.results.slice(0, 5).map((item: any, index: number) => (
                          <div key={index} className="p-3 bg-muted rounded border-l-4 border-primary">
                            <p className="font-medium">{item.name || item.title}</p>
                            <p className="text-sm text-muted-foreground">
                              Preço: R$ {item.price || item.price_per_night} | Rating: {item.rating} | Local:{" "}
                              {item.location}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <Button variant="outline" className="gap-2 bg-transparent" onClick={handleDownloadExcel}>
                      <Download className="h-4 w-4" />
                      Baixar Resultados Excel
                    </Button>
                    <Button variant="outline" className="gap-2 bg-transparent" onClick={() => setShowReport(true)}>
                      <FileText className="h-4 w-4" />
                      Ver Relatório Completo
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {showReport && results?.results?.length > 0 && (
            <div className="mt-6">
              <Card>
                <CardHeader>
                  <CardTitle>Relatório Completo</CardTitle>
                  <CardDescription>
                    Visualização detalhada dos dados processados ({results.results.length} linhas)
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="w-full overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr>
                          {getReportColumns().map((col) => (
                            <th key={col} className="text-left p-2 border-b">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {results.results.slice(0, 500).map((row: any, idx: number) => (
                          <tr key={idx} className="hover:bg-muted/50">
                            {getReportColumns().map((col) => {
                              const val = row?.[col]
                              const rendered = Array.isArray(val)
                                ? val.join(", ")
                                : typeof val === "object" && val !== null
                                ? JSON.stringify(val)
                                : val ?? ""
                              return (
                                <td key={col} className="p-2 border-b align-top">
                                  {String(rendered)}
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-4 flex justify-between text-xs text-muted-foreground">
                    <span>
                      Mostrando {Math.min(500, results.results.length)} de {results.results.length} linhas
                    </span>
                    <Button variant="outline" size="sm" onClick={() => setShowReport(false)} className="bg-transparent">
                      Fechar relatório
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
