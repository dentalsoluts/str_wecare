import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { join } from "path"
import { readFile } from "fs/promises"
import { Sidebar } from "@/components/sidebar"

type Report = {
  id: string
  createdAt: string
  crawlerType: string
  filename: string
  summary: any
  results: any[]
  raw?: any
}

async function loadReport(id: string): Promise<Report | null> {
  try {
    const file = join(process.cwd(), "reports", `${id}.json`)
    const data = await readFile(file, "utf-8")
    return JSON.parse(data)
  } catch {
    return null
  }
}

function getColumns(rows: any[], crawlerType?: string) {
  if (!rows?.length) return [] as string[]
  const preferredByType: Record<string, string[]> = {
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
    rows.slice(0, 10).reduce((set: Set<string>, r: any) => {
      Object.keys(r || {}).forEach((k) => set.add(k))
      return set
    }, new Set<string>())
  )
  const preferred = crawlerType ? preferredByType[crawlerType] || [] : []
  const ordered = [
    ...preferred.filter((c) => dynamic.includes(c)),
    ...dynamic.filter((c) => !preferred.includes(c)),
  ]
  return ordered
}

export default async function ReportPage({ params }: { params: { id: string } }) {
  const report = await loadReport(params.id)

  if (!report) {
    return (
      <div className="flex min-h-screen bg-background">
        <Sidebar />
        <main className="flex-1 p-6">
          <div className="max-w-6xl mx-auto">
            <Card>
              <CardHeader>
                <CardTitle>Relatório não encontrado</CardTitle>
                <CardDescription>Verifique o ID do relatório e tente novamente.</CardDescription>
              </CardHeader>
            </Card>
          </div>
        </main>
      </div>
    )
  }

  const cols = getColumns(report.results || [], report.crawlerType)

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      <main className="flex-1 p-6">
        <div className="max-w-6xl mx-auto">
          <div className="mb-6">
            <h1 className="text-3xl font-bold text-foreground mb-2">Relatório</h1>
            <p className="text-muted-foreground">
              ID: {report.id} • {new Date(report.createdAt).toLocaleString()} • {report.crawlerType}
            </p>
          </div>
          {(report?.downloadUrl || report?.sitesUrl || report?.matrixFilePath || report?.matrixUrl) && (
            <div className="mb-6 flex gap-3">
              {report?.downloadUrl && (
                <Button asChild>
                  <a href={report.downloadUrl} target="_blank" rel="noreferrer">
                    Baixar Arquivo Gerado
                  </a>
                </Button>
              )}
              {(report as any)?.matrixUrl && (
                <Button variant="outline" asChild>
                  <a href={(report as any).matrixUrl} target="_blank" rel="noreferrer">
                    Baixar Relatório Comodidades
                  </a>
                </Button>
              )}
              {report?.sitesUrl && (
                <Button variant="outline" asChild>
                  <a href={report.sitesUrl} target="_blank" rel="noreferrer">
                    Baixar Sites (.txt)
                  </a>
                </Button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="text-center p-4 bg-muted rounded-lg">
              <p className="text-2xl font-bold text-primary">{report.summary?.total_records ?? 0}</p>
              <p className="text-sm text-muted-foreground">Registros no Excel</p>
            </div>
            <div className="text-center p-4 bg-muted rounded-lg">
              <p className="text-2xl font-bold text-primary">{report.summary?.success_rate ?? 0}%</p>
              <p className="text-sm text-muted-foreground">Taxa de sucesso</p>
            </div>
            <div className="text-center p-4 bg-muted rounded-lg">
              <p className="text-2xl font-bold text-primary">{report.summary?.hotels_found ?? 0}</p>
              <p className="text-sm text-muted-foreground">Itens encontrados</p>
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Dados</CardTitle>
              <CardDescription>Pré-visualização de até 1000 linhas do relatório</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="w-full overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      {cols.map((c) => (
                        <th key={c} className="text-left p-2 border-b">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(report.results || []).slice(0, 1000).map((row, idx) => (
                      <tr key={idx} className="hover:bg-muted/50">
                        {cols.map((c) => {
                          const v = row?.[c]
                          const rendered = Array.isArray(v)
                            ? v.join(", ")
                            : typeof v === "object" && v !== null
                            ? JSON.stringify(v)
                            : v ?? ""
                          return (
                            <td key={c} className="p-2 border-b align-top">
                              {String(rendered)}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  )
}
