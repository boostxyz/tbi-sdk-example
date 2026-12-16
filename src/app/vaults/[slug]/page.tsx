import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { VaultDetail } from "@/components/vault-detail";
import { vaultBySlug } from "@/config";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const vault = vaultBySlug((await params).slug);
  return { title: vault?.name ?? "Vault not found" };
}

export default async function VaultPage({ params }: { params: Params }) {
  const vault = vaultBySlug((await params).slug);
  if (!vault) notFound();

  return (
    <div className="flex flex-col gap-6">
      <nav className="num text-[12px] text-dim">
        <Link href="/" className="hover:text-fg">
          Vaults
        </Link>
        <span className="px-2">/</span>
        <span className="text-muted">{vault.name}</span>
      </nav>
      <VaultDetail slug={vault.slug} />
    </div>
  );
}
