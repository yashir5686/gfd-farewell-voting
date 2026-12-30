import { z } from "zod";

// Accepts both UUIDs and Firestore auto-generated alphanumeric document IDs
export const entityIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{4,128}$/, "Invalid identifier format.");

// Alias kept for clarity across routes
export const uuidSchema = entityIdSchema;

export const voteSubmissionSchema = z.object({
  contestantIds: z
    .array(entityIdSchema)
    .min(1, "Please select contestants before submitting.")
    .max(10, "Too many contestants selected."),
  deviceToken: z.string().max(300).optional().nullable(),
  fingerprint: z.string().max(256).optional().nullable(),
});

export const identifyVoterSchema = z.object({
  deviceToken: z.string().max(300).optional().nullable(),
  fingerprint: z.string().max(256).optional().nullable(),
});

export const loginSchema = z.object({
  idToken: z.string().min(20, "Valid Firebase authentication token is required.").max(8192),
});

export const contestantCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Contestant name is required.")
    .max(120, "Name must be 120 characters or fewer."),
  subtitle: z.string().trim().max(180).optional().nullable(),
  bio: z.string().trim().max(600).optional().nullable(),
  photo_url: z.string().trim().max(1000).optional().nullable(),
  photo_storage_path: z.string().trim().max(500).optional().nullable(),
  display_order: z.number().int().min(0).max(9999).optional(),
  is_active: z.boolean().optional(),
});

export const contestantUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  subtitle: z.string().trim().max(180).optional().nullable(),
  bio: z.string().trim().max(600).optional().nullable(),
  photo_url: z.string().trim().max(1000).optional().nullable(),
  photo_storage_path: z.string().trim().max(500).optional().nullable(),
  display_order: z.number().int().min(0).max(9999).optional(),
  is_active: z.boolean().optional(),
});

export const reorderContestantsSchema = z.object({
  orderedIds: z.array(uuidSchema).min(1).max(500),
});

export const sessionStartSchema = z.object({
  durationSeconds: z.number().int().min(30).max(86400).optional(),
  title: z.string().trim().min(1).max(160).optional(),
});

export const sessionRestartSchema = z.object({
  durationSeconds: z.number().int().min(30).max(86400).optional(),
  reason: z.string().trim().max(300).optional(),
});

export const sessionResetSchema = z.object({
  confirm: z.literal("RESET", {
    error: "Type RESET to confirm clearing all ballots and votes.",
  }),
  reason: z.string().trim().max(300).optional(),
});

export const sessionSettingsSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  duration_seconds: z.number().int().min(30).max(86400).optional(),
  min_votes: z.number().int().min(1).max(5).optional(),
  max_votes: z.number().int().min(1).max(10).optional(),
  show_vote_counts_public: z.boolean().optional(),
  strict_fingerprint_mode: z.boolean().optional(),
});

export const officialResultItemSchema = z.object({
  contestant_id: uuidSchema,
  official_rank: z.number().int().min(1).max(999).nullable(),
  award_label: z.string().trim().max(80).nullable().optional(),
  is_excluded: z.boolean(),
  is_visible_public: z.boolean(),
  override_reason: z.string().trim().max(500).nullable().optional(),
});

export const updateOfficialResultsSchema = z.object({
  results: z.array(officialResultItemSchema).min(0).max(500),
  show_vote_counts_public: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

export const eventSettingsUpdateSchema = z.object({
  brand_name: z.string().trim().min(1).max(120).optional(),
  event_title: z.string().trim().min(1).max(160).optional(),
  welcome_message: z.string().trim().min(1).max(1000).optional(),
  logo_url: z.string().trim().max(1000).optional().nullable(),
  logo_storage_path: z.string().trim().max(500).optional().nullable(),
  public_base_url: z
    .string()
    .trim()
    .max(500)
    .refine(
      (val) => {
        if (!val) return true;
        try {
          const u = new URL(val);
          return u.protocol === "http:" || u.protocol === "https:";
        } catch {
          return false;
        }
      },
      { message: "Public URL must start with http:// or https://" }
    )
    .optional()
    .nullable(),
});

export function isSafeAssetUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  if (url.startsWith("/")) return !url.startsWith("//");
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Validates binary image magic bytes to defeat spoofed Content-Type uploads.
 */
export function detectImageMime(
  buffer: Buffer,
  allowSvg = false
): { ext: string; mime: string } | null {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: "png", mime: "image/png" };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", mime: "image/webp" };
  }

  // Optional SVG (only for admin-uploaded brand logo, sanitized to reject scripts/handlers)
  if (allowSvg) {
    const text = buffer.toString("utf8").trimStart();
    if (
      (text.startsWith("<svg") || text.startsWith("<?xml")) &&
      text.includes("<svg") &&
      !/<script|on\w+\s*=|javascript:/i.test(text)
    ) {
      return { ext: "svg", mime: "image/svg+xml" };
    }
  }

  return null;
}

/**
 * Escapes CSV cell values and neutralizes Excel formula-injection characters.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
