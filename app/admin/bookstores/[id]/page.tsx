import { BookloopButton, BookloopLink } from "@/app/components/bookloop-action";
import Link from "next/link";
import { notFound } from "next/navigation";
import { changePhotoStatus, changePublication, deleteBookstore, saveBookstore, uploadPhoto } from "../../actions";
import { isId } from "@/lib/admin-fields";
import { listCities, listTags } from "@/lib/catalog";
import { requireAdmin } from "@/lib/supabase";
import { profilePath, shopSelect, type Shop, type ShopPhoto } from "@/lib/models";
import DeleteBookstoreForm from "./delete-bookstore-form";
import ShopForm from "./shop-form";

export const dynamic = "force-dynamic";

export default async function EditShop({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { id } = await params;
  const db = await requireAdmin();
  const create = id === "new";
  if (!create && !isId(id)) notFound();
  const [cities, tags, query, shopResult, photos] = await Promise.all([
    listCities(db), listTags(db), searchParams,
    create ? null : db.from("bookstores").select(`${shopSelect},published_at`)
      .eq("id", id).returns<(Shop & { published_at: string | null })[]>().maybeSingle(),
    create ? null : db.from("bookstore_photos").select("id,alt_text,credit,sort_order,public_path,publication_status")
      .eq("bookstore_id", id).order("sort_order").returns<ShopPhoto[]>(),
  ]);
  if (shopResult?.error) throw shopResult.error;
  if (photos?.error) throw photos.error;
  if (!create && !shopResult?.data) notFound();
  const shop = shopResult?.data ?? undefined;
  return <>
    <section className="bl-hero">
      <Link href="/admin">Back to bookstore admin</Link>
      <h1>{shop ? shop.name : "New bookstore"}</h1>
      {shop && <p>Publication status <strong>{shop.publication_status}</strong></p>}
      {query.saved && <p className="status-message" role="status">Changes saved.</p>}
      {query.error && <p role="alert">{query.error}</p>}
      {shop && <div className="bl-actions">
        <BookloopLink variant="secondary" href={`/admin/bookstores/${id}/preview`}>Preview profile</BookloopLink>
        {shop.publication_status === "published"
          ? <BookloopLink variant="secondary" href={profilePath(shop.city.slug, shop.slug)}>View public profile</BookloopLink>
          : <form action={changePublication.bind(null, id, "published")}><BookloopButton type="submit" arrow>Publish</BookloopButton></form>}
        {(shop.publication_status !== "archived" || photos?.data?.some(photo => photo.publication_status === "published"))
          && <form action={changePublication.bind(null, id, "archived")}>
          <BookloopButton type="submit" variant="secondary">{shop.publication_status === "archived" ? "Retry photo withdrawal" : "Archive"}</BookloopButton>
        </form>}
        <DeleteBookstoreForm name={shop.name} action={deleteBookstore.bind(null, id)} />
      </div>}
    </section>
    <ShopForm key={shop ? `${id}:${shop.updated_at}` : id} action={saveBookstore.bind(null, id)} {...{ cities, tags, shop }} />
    {shop && <section className="bl-panel">
      <h2>Photos</h2>
      <p>Uploads are private by default. Publish each approved image after publishing the bookstore.</p>
      {!!photos?.data?.length && <ul className="bl-list">{photos.data.map(photo =>
        <li key={photo.id} className="bl-card">
          <p>{photo.alt_text} · {photo.publication_status}</p>
          {photo.publication_status === "published"
            ? <form action={changePhotoStatus.bind(null, id, photo.id, false)}>
              <BookloopButton type="submit" variant="secondary">Withdraw photo</BookloopButton>
            </form>
            : shop.publication_status === "published" && <form action={changePhotoStatus.bind(null, id, photo.id, true)}>
              <BookloopButton type="submit">Publish photo</BookloopButton>
            </form>}
        </li>)}</ul>}
      <form className="bl-form" action={uploadPhoto.bind(null, id)}>
        <label className="bl-field">Choose photo
          <input type="file" name="image" accept="image/jpeg,image/png,image/webp" required />
        </label>
        <label className="bl-field">Alt text<input name="alt_text" maxLength={250} required /></label>
        <label className="bl-field">Photo credit<input name="credit" maxLength={250} /></label>
        <BookloopButton type="submit">Upload draft photo</BookloopButton>
      </form>
    </section>}
  </>;
}
