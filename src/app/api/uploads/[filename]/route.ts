import { NextRequest, NextResponse } from "next/server";
import { getBackendMode } from "@/lib/env";
import { readLocalUpload } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  // Only serves validated local uploads in local_pg dev/test mode
  if (getBackendMode() !== "local_pg") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { filename } = await context.params;
  const file = await readLocalUpload(filename);
  if (!file) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(file.buffer), {
    status: 200,
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
