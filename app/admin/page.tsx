import { BookloopButton, BookloopLink } from "@/app/components/bookloop-action";
import Link from "next/link";
import { requireAdmin } from "@/lib/supabase";
import { signOut } from "./actions";

export const dynamic = "force-dynamic";

export default async function Admin({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const db = await requireAdmin();
  const query = await searchParams;
  const result = await db.from("bookstores").select("id,name,publication_status,city:cities(name)")
    .order("updated_at", { ascending: false });
  if (result.error) throw result.error;
  return <>
    <section className="bl-hero">
      <p className="eyebrow"><span className="eyebrow-dot" aria-hidden="true" />Bookloop team</p>
      <h1>Bookstore admin</h1>
      {query.deleted === "1" && <p className="status-message" role="status">Bookstore deleted.</p>}
      <div className="bl-actions">
        <BookloopLink href="/admin/bookstores/new" arrow>New bookstore</BookloopLink>
        <BookloopLink href="/admin/events" variant="secondary">Event submissions</BookloopLink>
        <BookloopLink href="/admin/contact" variant="secondary">Contact inbox</BookloopLink>
        <form action={signOut}><BookloopButton type="submit" variant="secondary">Sign out</BookloopButton></form>
      </div>
    </section>
    {result.data.length ? <ul className="bl-list">{result.data.map(shop => <li className="bl-card" key={shop.id}>
      <h2><Link href={`/admin/bookstores/${shop.id}`}>{shop.name}</Link></h2>
      <p><span className="store-tag">{shop.publication_status}</span></p>
    </li>)}</ul> : <p>No bookstores have been added yet.</p>}
  </>;
}
