import type { NextRequest } from "next/server";

/**
 * Resolve the public origin for Discord OAuth redirect URIs.
 *
 * Discord requires the redirect_uri to exactly match a pre-registered URL.
 * Vercel preview deployments have unique per-deploy hostnames, which would
 * never match a single registered redirect. For preview *.vercel.app hosts we
 * fall back to the stable VERCEL_PROJECT_PRODUCTION_URL so sign-in works from
 * preview deploys too (the callback lands on the production domain).
 */
export function getDiscordOAuthOrigin(request: NextRequest): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL || "")
    .trim()
    .replace(/\/$/, "");
  if (configured) return configured;

  const proto = (request.headers.get("x-forwarded-proto") || "https").split(",")[0].trim() || "https";
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || request.nextUrl.host)
    .split(",")[0]
    .trim();
  const vercelProd = (process.env.VERCEL_PROJECT_PRODUCTION_URL || "").trim();

  if (host) {
    const isVercelApp = host.endsWith(".vercel.app");
    const isProductionHost = vercelProd ? host === vercelProd : false;
    // Preview/branch vercel.app deployment: use the stable production domain
    // so the OAuth redirect_uri matches a single registered Discord URL.
    if (isVercelApp && vercelProd && !isProductionHost) {
      return `https://${vercelProd}`;
    }
    return `${proto}://${host}`;
  }

  if (vercelProd) return `https://${vercelProd}`;
  return request.nextUrl.origin;
}

export function getDiscordRedirectUri(request: NextRequest): string {
  return `${getDiscordOAuthOrigin(request)}/api/auth/callback/discord`;
}
