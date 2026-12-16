import { getVaultActivity } from "@/lib/vault-activity";

/** The latest deposits into and withdrawals from the vaults, cached server-side for 30 seconds. */
export async function GET() {
  try {
    return Response.json(
      { items: await getVaultActivity() },
      { headers: { "Cache-Control": "public, max-age=15, stale-while-revalidate=30" } },
    );
  } catch {
    return Response.json({ error: "Vault activity is unavailable right now" }, { status: 502 });
  }
}
