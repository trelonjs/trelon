import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";

import { api } from "../api";

export const Route = createFileRoute("/")({
  loader: async () => {
    const response = await api.get("/items");

    if (!response.ok) {
      throw new Error(`Failed to load items (${response.status})`);
    }

    return response.json();
  },
  component: Home,
});

function Home() {
  const { items, requestId } = Route.useLoaderData();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    setSubmitting(true);
    setError(null);

    try {
      const response = await api.post("/items", { body: { title: trimmed } });

      if (!response.ok) {
        setError(`Could not create item (${response.status})`);
        return;
      }

      setTitle("");
      await router.invalidate();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main>
      <h1>TanStack Router + Trelon</h1>
      <p>Request ID: {requestId}</p>

      <form onSubmit={handleSubmit} style={{ display: "flex", gap: "0.5rem", margin: "1rem 0" }}>
        <input
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="New item title"
          aria-label="New item title"
        />
        <button type="submit" disabled={submitting || !title.trim()}>
          Add item
        </button>
      </form>

      {error && <p role="alert">{error}</p>}

      <ul>
        {items.map((item) => (
          <li key={item.id}>{item.title}</li>
        ))}
      </ul>
    </main>
  );
}
