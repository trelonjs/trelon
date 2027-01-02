import { Deferred, Head, Link } from "@inertiajs/react";
import { href } from "@trelon/inertia";
import { definePage } from "@trelon/inertia/react";

import "./Home.css";

export default definePage("Home", (props) => {
  return (
    <>
      <Head title="Home" />
      <nav>
        <Link href={href("/")}>Home</Link>
        <Link href={href("/users")}>Users</Link>
        <Link href={href("/admin/dashboard")}>Admin</Link>
      </nav>
      <h1 className="home-heading">{props.heading}</h1>
      <p>Signed in as: {props.auth.user?.name ?? "Guest"}</p>
      <Deferred data="stats" fallback={<p>Loading stats…</p>}>
        <p>
          Users: {props.stats?.usersCount} · Uptime: {props.stats?.uptime}
        </p>
      </Deferred>
      {props.regions && <p>Regions: {props.regions.join(", ")}</p>}
    </>
  );
});
