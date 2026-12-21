"use client";

import { useFormStatus } from "react-dom";
import { BookloopButton } from "@/app/components/bookloop-action";

function DeleteButton() {
  const { pending } = useFormStatus();
  return <BookloopButton type="submit" variant="secondary" disabled={pending}>
    {pending ? "Deleting…" : "Delete bookstore"}
  </BookloopButton>;
}

export default function DeleteBookstoreForm({ name, action }: { name: string; action: () => Promise<void> }) {
  return <form action={action} onSubmit={event => {
    if (!window.confirm(`Permanently delete “${name}” and its photos? This cannot be undone.`)) {
      event.preventDefault();
    }
  }}>
    <DeleteButton />
  </form>;
}
