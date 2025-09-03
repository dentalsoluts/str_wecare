import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

const REPORTS_DIR = path.join(
  process.cwd(),
  "public",
  "crawler",
  "Robo_IA_Comodidades"
);

export const dynamic = "force-dynamic"; // ensure fresh reads of filesystem

export async function GET() {
  try {
    const entries = await fs.readdir(REPORTS_DIR, { withFileTypes: true });

    const fileNames = entries
      .filter((e) => e.isFile())
      .map((e) => e.name)
      .filter((name) => /\.(xlsx|csv|json)$/i.test(name));

    const files = await Promise.all(
      fileNames.map(async (name) => {
        const fullPath = path.join(REPORTS_DIR, name);
        const stat = await fs.stat(fullPath);
        return {
          name,
          size: stat.size,
          modified: stat.mtimeMs,
          url: `/crawler/Robo_IA_Comodidades/${encodeURIComponent(name)}`,
        };
      })
    );

    // Newest first
    files.sort((a, b) => b.modified - a.modified);

    return NextResponse.json({
      count: files.length,
      files,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message ?? "Failed to list reports" },
      { status: 500 }
    );
  }
}

