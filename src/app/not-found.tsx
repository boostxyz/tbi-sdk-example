import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex flex-col items-start gap-3 py-16">
      <p className="label">404</p>
      <h1 className="font-display text-[24px] font-bold">No such vault</h1>
      <Link href="/" className="text-lime underline underline-offset-2">
        Back to all vaults
      </Link>
    </div>
  );
}
