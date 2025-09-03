import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

const REPORTS_DIR = path.join(
  process.cwd(),
  "public",
  "crawler",
  "Robo_IA_Comodidades"
);

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const entries = await fs.readdir(REPORTS_DIR, { withFileTypes: true });

    const candidates = await Promise.all(
      entries
        .filter((e) => e.isFile())
        .map((e) => e.name)
        .filter((name) => /\.(xlsx|csv|json)$/i.test(name))
        .map(async (name) => {
          const fullPath = path.join(REPORTS_DIR, name);
          const stat = await fs.stat(fullPath);
          return { name, modified: stat.mtimeMs };
        })
    );

    if (candidates.length === 0) {
      return NextResponse.json(
        { error: "No reports found" },
        { status: 404 }
      );
    }

    candidates.sort((a, b) => b.modified - a.modified);
    const latest = candidates[0];

    return NextResponse.json({
      name: latest.name,
      url: `/crawler/Robo_IA_Comodidades/${encodeURIComponent(latest.name)}`,
      modified: latest.modified,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message ?? "Failed to find latest report" },
      { status: 500 }
    );
  }
}

