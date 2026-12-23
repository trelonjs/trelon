import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { api } from "../lib/api";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  const { data } = useQuery({
    queryKey: ["greeting"],
    queryFn: () => api.get("/greeting").then((res) => res.json()),
  });

  return (
    <div style={{ padding: "1rem", fontFamily: "sans-serif" }}>
      <h3>TanStack Start + Trelon</h3>
      <ul>
        <li>This page is SSR'd by TanStack Start.</li>
        {data && <li>Data from Trelon: {data.greeting}</li>}
      </ul>
    </div>
  );
}
