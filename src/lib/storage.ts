import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { getBackendMode, getSupabaseConfig } from "@/lib/env";
import { getSupabaseServiceClient } from "@/lib/db/supabase-adapter";
import { detectImageMime } from "@/lib/validation";

const LOCAL_UPLOAD_DIR = path.join(process.cwd(), ".local-data", "uploads");
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export type UploadPurpose = "contestant" | "logo";

export async function uploadValidatedImage(
  buffer: Buffer,
  purpose: UploadPurpose
): Promise<{ url: string; storagePath: string }> {
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error("Image must be between 1 byte and 5 MB.");
  }

  const detected = detectImageMime(buffer, purpose === "logo");
  if (!detected) {
    throw new Error(
      purpose === "logo"
        ? "Only valid PNG, JPEG, WebP, or safe SVG images are allowed."
        : "Only valid PNG, JPEG, or WebP photographs are allowed."
    );
  }

  let outputBuffer = buffer;
  let ext = detected.ext;
  let mime = detected.mime;

  // Re-encode raster images via sharp to strip EXIF metadata & optimize mobile loading speed
  if (detected.mime !== "image/svg+xml") {
    const pipeline = sharp(buffer).rotate(); // honor EXIF orientation, then strip metadata
    if (purpose === "contestant") {
      outputBuffer = await pipeline
        .resize({ width: 960, height: 1280, fit: "cover", withoutEnlargement: true })
        .webp({ quality: 84 })
        .toBuffer();
    } else {
      outputBuffer = await pipeline
        .resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true })
        .png({ compressionLevel: 8 })
        .toBuffer();
    }
    ext = purpose === "contestant" ? "webp" : "png";
    mime = purpose === "contestant" ? "image/webp" : "image/png";
  }

  const fileName = `${purpose}-${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;
  const mode = getBackendMode();

  if (mode === "supabase") {
    const cfg = getSupabaseConfig();
    const bucket = purpose === "contestant" ? cfg.contestantBucket : cfg.brandBucket;
    const supabase = getSupabaseServiceClient();

    const { error } = await supabase.storage.from(bucket).upload(fileName, outputBuffer, {
      contentType: mime,
      cacheControl: "31536000",
      upsert: false,
    });
    if (error) {
      throw new Error(`Storage upload failed: ${error.message}`);
    }

    const { data } = supabase.storage.from(bucket).getPublicUrl(fileName);
    return {
      url: data.publicUrl,
      storagePath: `${bucket}:${fileName}`,
    };
  }

  // Local PostgreSQL dev/test mode stores validated images safely outside public/
  await fs.mkdir(LOCAL_UPLOAD_DIR, { recursive: true });
  const target = path.join(LOCAL_UPLOAD_DIR, fileName);
  await fs.writeFile(target, outputBuffer);
  return {
    url: `/api/uploads/${fileName}`,
    storagePath: `local:${fileName}`,
  };
}

export async function removeStoredImage(storagePath: string | null | undefined): Promise<void> {
  if (!storagePath) return;
  try {
    if (storagePath.startsWith("local:")) {
      const safeName = path.basename(storagePath.slice("local:".length));
      await fs.unlink(path.join(LOCAL_UPLOAD_DIR, safeName));
      return;
    }

    if (getBackendMode() === "supabase" && storagePath.includes(":")) {
      const [bucket, fileName] = storagePath.split(":");
      if (bucket && fileName) {
        const supabase = getSupabaseServiceClient();
        await supabase.storage.from(bucket).remove([fileName]);
      }
    }
  } catch {
    // Non-fatal cleanup failure
  }
}

export async function readLocalUpload(fileName: string): Promise<{ buffer: Buffer; mime: string } | null> {
  const safeName = path.basename(fileName);
  if (!/^[a-z0-9._-]+$/i.test(safeName) || safeName !== fileName) {
    return null;
  }

  try {
    const buffer = await fs.readFile(path.join(LOCAL_UPLOAD_DIR, safeName));
    const ext = path.extname(safeName).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".webp": "image/webp",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".svg": "image/svg+xml",
    };
    return { buffer, mime: mimeMap[ext] || "application/octet-stream" };
  } catch {
    return null;
  }
}
