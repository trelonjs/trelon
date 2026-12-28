import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/about")({
  component: About,
});

function About() {
  return (
    <main>
      <h1>About</h1>
      <p>
        This route is handled client-side by TanStack Router. In production,{" "}
        <code>src/server/server.ts</code> serves <code>dist/client/index.html</code> for deep links
        while keeping JSON 404 responses under <code>/api/*</code>.
      </p>
    </main>
  );
}
