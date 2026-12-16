import { vaultBySlug } from "@/config";
import { getVaultHistory } from "@/lib/vault-history";

/** Daily share price, TVL, asset price and trailing APY for one vault; the on-chain samples are stored per day (see `getVaultHistory`). */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!vaultBySlug(slug)) return Response.json({ error: "Unknown vault" }, { status: 404 });
  try {
    return Response.json(await getVaultHistory(slug), {
      headers: { "Cache-Control": "public, max-age=600, stale-while-revalidate=3600" },
    });
  } catch {
    return Response.json({ error: "Vault history is unavailable right now" }, { status: 502 });
  }
}
