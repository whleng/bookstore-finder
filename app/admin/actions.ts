"use server";

import { redirect } from "next/navigation";
import { draftBucket, photoBucket, type PublicationStatus } from "@/lib/models";
import { editorDb, requireAdmin } from "@/lib/supabase";
import { isId, shopFields } from "@/lib/admin-fields";

import { resolveMapsLink } from "@/lib/google-maps";

export async function importGoogleMapsLink(input: string) {
  await requireAdmin();
  if (typeof input !== "string") return { error: "Enter a valid HTTPS Google Maps link." };
  return resolveMapsLink(input);
}

const editPath = (id: string) => `/admin/bookstores/${id}`;
function withError(path: string, error: string): never {
  redirect(`${path}?error=${encodeURIComponent(error)}`);
}

export async function signIn(form: FormData) {
  const email = form.get("email");
  const password = form.get("password");
  if (typeof email !== "string" || typeof password !== "string") redirect("/admin/login?error=credentials");
  const db = await editorDb();
  const result = await db.auth.signInWithPassword({ email: email.trim(), password });
  if (result.error) redirect("/admin/login?error=credentials");
  const access = await db.rpc("is_admin");
  if (access.data !== true || access.error) {
    await db.auth.signOut({ scope: "local" });
    redirect("/admin/login?error=permission");
  }
  redirect("/admin");
}

export async function signOut() {
  const db = await editorDb();
  await db.auth.signOut({ scope: "local" });
  redirect("/admin/login");
}

export async function saveBookstore(id: string, form: FormData) {
  const db = await requireAdmin();
  const path = editPath(id);
  if (id !== "new" && !isId(id)) redirect("/admin");
  const existing = id === "new" ? null
    : await db.from("bookstores").select("slug,city_id,published_at").eq("id", id).maybeSingle();
  if (existing && (existing.error || !existing.data)) withError(path, "Could not load this bookstore.");
  const current = existing?.data;
  let fields: ReturnType<typeof shopFields>;
  try {
    fields = shopFields(form, current?.published_at ? current.slug : "");
  } catch (error) {
    return withError(path, error instanceof Error ? error.message : "Check the listing details.");
  }
  if (current?.published_at) fields.city_id = current.city_id;
  const result = id === "new"
    ? await db.from("bookstores").insert(fields).select("id").single()
    : await db.from("bookstores").update(fields).eq("id", id).select("id").single();
  if (result.error || !result.data) {
    return withError(path, result.error?.code === "23505"
      ? "That slug is already in use for this city." : "Could not save the listing. Check the fields and try again.");
  }

  const shopId = result.data.id as string;
  const desired = [...new Set(form.getAll("tags").filter((v): v is string => typeof v === "string" && isId(v)))];
  const assigned = await db.from("bookstore_tags").select("tag_id").eq("bookstore_id", shopId);
  if (assigned.error) return withError(editPath(shopId), "Listing saved, but the tags could not be updated.");
  const existingTags = (assigned.data ?? []).map(row => row.tag_id as string);
  const additions = desired.filter(tag => !existingTags.includes(tag))
    .map(tag_id => ({ bookstore_id: shopId, tag_id }));
  const removals = existingTags.filter(tag => !desired.includes(tag));
  if (additions.length) {
    const { error } = await db.from("bookstore_tags").upsert(additions, { onConflict: "bookstore_id,tag_id", ignoreDuplicates: true });
    if (error) return withError(editPath(shopId), "Listing saved, but some tags could not be updated.");
  }
  if (removals.length) {
    const { error } = await db.from("bookstore_tags").delete().eq("bookstore_id", shopId).in("tag_id", removals);
    if (error) return withError(editPath(shopId), "Listing saved, but some tags could not be removed.");
  }
  redirect(`${editPath(shopId)}?saved=1`);
}

export async function changePublication(id: string, status: PublicationStatus) {
  const db = await requireAdmin();
  if (!isId(id)) redirect("/admin");
  const path = editPath(id);
  if (status !== "published" && status !== "archived") return withError(path, "Invalid publication status.");
  // Hide the shop first. Then withdraw public objects, which do not inherit
  // database RLS. This order closes a race with concurrent photo approvals.
  const result = await db.from("bookstores").update({ publication_status: status })
    .eq("id", id).select("id").single();
  if (result.error) return withError(path, status === "published"
    ? "Publishing requires a name, city, address, and valid coordinates."
    : "Could not archive this bookstore.");
  if (status === "archived") {
    const photos = await db.from("bookstore_photos").select("id").eq("bookstore_id", id)
      .eq("publication_status", "published");
    if (photos.error) return withError(path, "Shop archived, but public photos could not be checked. Retry photo withdrawal.");
    const ids = photos.data.map(photo => photo.id as string);
    if (ids.length) {
      const result = await db.storage.from(photoBucket).remove(ids);
      if (result.error) return withError(path, "Shop archived, but some photo links may still work. Retry photo withdrawal.");
      const metadata = await db.from("bookstore_photos").update({ publication_status: "draft" }).in("id", ids);
      if (metadata.error) return withError(path, "Public photos were withdrawn, but their status needs updating. Retry photo withdrawal.");
    }
  }
  redirect(`${path}?saved=1`);
}

export async function deleteBookstore(id: string) {
  const db = await requireAdmin();
  if (!isId(id)) redirect("/admin");
  const path = editPath(id);

  // Stop serving the listing and block new photo approvals before removing its files.
  const archived = await db.from("bookstores").update({ publication_status: "archived" })
    .eq("id", id).select("id").single();
  if (archived.error) return withError(path, "Could not prepare this bookstore for deletion.");

  const photos = await db.from("bookstore_photos").select("id").eq("bookstore_id", id);
  if (photos.error) return withError(path, "Bookstore archived, but its photos could not be checked. Retry deletion.");
  const ids = photos.data.map(photo => photo.id as string);
  if (ids.length) {
    for (const bucket of [photoBucket, draftBucket]) {
      const removed = await db.storage.from(bucket).remove(ids);
      if (removed.error) return withError(path, "Bookstore archived, but photo cleanup failed. Retry deletion.");
    }
  }

  const deleted = await db.from("bookstores").delete().eq("id", id).select("id").single();
  if (deleted.error) return withError(path, "Bookstore archived, but deletion failed. Please retry.");
  redirect("/admin?deleted=1");
}

export async function uploadPhoto(bookstoreId: string, form: FormData) {
  const db = await requireAdmin();
  if (!isId(bookstoreId)) redirect("/admin");
  const path = editPath(bookstoreId);
  const file = form.get("image");
  const alt = String(form.get("alt_text") ?? "").trim().slice(0, 250);
  const credit = String(form.get("credit") ?? "").trim().slice(0, 250);
  if (!(file instanceof File) || !file.size || file.size > 4_000_000 || !alt) {
    return withError(path, "Choose an image under 4 MB and enter descriptive alt text.");
  }
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const contentType = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "image/jpeg"
    : [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n) ? "image/png"
    : [82, 73, 70, 70].every((n, i) => bytes[i] === n) && [87, 69, 66, 80].every((n, i) => bytes[i + 8] === n)
      ? "image/webp" : null;
  if (!contentType || contentType !== file.type) return withError(path, "Use a JPEG, PNG or WebP image.");
  const id = crypto.randomUUID();
  const record = await db.from("bookstore_photos").insert({
    id, bookstore_id: bookstoreId, alt_text: alt, credit: credit || null,
  });
  if (record.error) return withError(path, "Could not save photo details.");
  const result = await db.storage.from(draftBucket).upload(id, file, { contentType, upsert: false });
  if (result.error) {
    await db.from("bookstore_photos").delete().eq("id", id);
    return withError(path, "Could not upload the draft photo.");
  }
  redirect(`${path}?saved=1`);
}

export async function changePhotoStatus(bookstoreId: string, id: string, makePublic: boolean) {
  const db = await requireAdmin();
  if (!isId(bookstoreId) || !isId(id)) redirect("/admin");
  const path = editPath(bookstoreId);
  const [shop, photo] = await Promise.all([
    db.from("bookstores").select("publication_status").eq("id", bookstoreId).maybeSingle(),
    db.from("bookstore_photos").select("publication_status").eq("id", id).eq("bookstore_id", bookstoreId).maybeSingle(),
  ]);
  if (shop.error || photo.error || !shop.data || !photo.data) return withError(path, "Could not load the photo.");
  if (makePublic && shop.data.publication_status !== "published") return withError(path, "Publish the bookstore first.");
  if (!makePublic) {
    const removed = await db.storage.from(photoBucket).remove([id]);
    if (removed.error) return withError(path, "Could not withdraw the public photo.");
  } else {
    const draft = await db.storage.from(draftBucket).download(id);
    if (draft.error || !draft.data) return withError(path, "Could not read the draft photo.");
    const published = await db.storage.from(photoBucket).upload(id, draft.data, {
      contentType: draft.data.type, cacheControl: "0", upsert: true,
    });
    if (published.error) return withError(path, "Could not publish the photo.");
  }
  const update = await db.from("bookstore_photos")
    .update({ publication_status: makePublic ? "published" : "draft" }).eq("id", id).eq("bookstore_id", bookstoreId);
  if (update.error) {
    if (makePublic) await db.storage.from(photoBucket).remove([id]);
    return withError(path, "Could not update photo status. Please retry.");
  }
  if (makePublic) {
    const latest = await db.from("bookstores").select("publication_status").eq("id", bookstoreId).maybeSingle();
    if (latest.error || latest.data?.publication_status !== "published") {
      const withdrawn = await db.storage.from(photoBucket).remove([id]);
      if (!withdrawn.error) await db.from("bookstore_photos").update({ publication_status: "draft" }).eq("id", id);
      return withError(path, withdrawn.error
        ? "Could not verify the shop is public. Withdraw this photo and retry."
        : "Photo withdrawn because the shop is no longer confirmed public.");
    }
  }
  redirect(`${path}?saved=1`);
}
