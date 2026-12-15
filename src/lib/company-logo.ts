import { readFile } from "node:fs/promises";
import path from "node:path";
import { internalBaseUrl } from "@/src/lib/internal-url";

/**
 * The letterhead logo for one company, resolved the same way reservation-web resolves the
 * invoice logo: the outlet's own logo first, then its brand's, and the Bandar Djakarta
 * Group logo shipped with this app when neither exists.
 *
 * The logos themselves live in CRM (collection `branches` / `brands`, files on S3), keyed
 * by `branch_code` — which IS the HRIS `company_code`. Office companies (PBB, TDR, …) have
 * no branch record at all, so they land on the bundled default.
 *
 * Nothing here is allowed to throw: a letter with the group logo beats no letter, and the
 * employee is downloading a leave form, not a brand asset.
 */

export type CompanyLogo = { bytes: Uint8Array; format: "png" | "jpg" };

/** S3 logos are small, but AN's is a 1.7 MB banner — fetched once, then served from here. */
const CACHE_TTL_MS = 30 * 60 * 1000;
const FETCH_TIMEOUT_MS = 6000;
const MAX_BYTES = 4_000_000;

const cache = new Map<string, { logo: CompanyLogo | null; at: number }>();
let bundled: CompanyLogo | null | undefined;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];
const JPG_MAGIC = [0xff, 0xd8, 0xff];

/** pdf-lib embeds PNG and JPEG only; anything else (SVG, WebP) is treated as no logo. */
function format(bytes: Buffer): "png" | "jpg" | null {
  if (PNG_MAGIC.every((b, i) => bytes[i] === b)) return "png";
  if (JPG_MAGIC.every((b, i) => bytes[i] === b)) return "jpg";
  return null;
}

async function download(url: string): Promise<CompanyLogo | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) return null;
  const size = Number(res.headers.get("content-length") ?? 0);
  if (size > MAX_BYTES) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;
  const fmt = format(bytes);
  return fmt ? { bytes: new Uint8Array(bytes), format: fmt } : null;
}

/**
 * CRM already answers this one unauthenticated (the customer apps read a branch before
 * anyone signs in) and resolves the brand logo itself, so one call settles both levels.
 */
async function branchLogoUrl(companyCode: string): Promise<string | null> {
  const base = internalBaseUrl(process.env.CRM_INTERNAL_URL);
  if (!base) return null;

  const res = await fetch(`${base}/branches/${encodeURIComponent(companyCode)}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return null;

  const body = (await res.json()) as { data?: { logo_url?: string | null; branch_logo?: string | null; brand_logo?: string | null } };
  const branch = body?.data;
  const url = branch?.logo_url ?? branch?.branch_logo ?? branch?.brand_logo ?? null;
  return typeof url === "string" && /^https?:\/\//.test(url) ? url : null;
}

/** The group logo that ships with the app — also the answer when CRM is unreachable. */
async function bundledLogo(): Promise<CompanyLogo | null> {
  if (bundled !== undefined) return bundled;
  try {
    const bytes = await readFile(path.join(process.cwd(), "public", "logo_bandar.png"));
    const fmt = format(bytes);
    bundled = fmt ? { bytes: new Uint8Array(bytes), format: fmt } : null;
  } catch {
    bundled = null;
  }
  return bundled;
}

export async function companyLogo(companyCode: string | null): Promise<CompanyLogo | null> {
  const code = companyCode?.trim().toUpperCase() ?? "";
  const hit = code ? cache.get(code) : undefined;
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.logo ?? bundledLogo();

  let logo: CompanyLogo | null = null;
  if (code) {
    try {
      const url = await branchLogoUrl(code);
      if (url) logo = await download(url);
    } catch {
      logo = null;
    }
    cache.set(code, { logo, at: Date.now() });
  }

  return logo ?? bundledLogo();
}
