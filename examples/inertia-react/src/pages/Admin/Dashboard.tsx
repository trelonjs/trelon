import { Head, Link } from "@inertiajs/react";
import { href } from "@trelon/inertia";
import { definePage } from "@trelon/inertia/react";

export default definePage("Admin/Dashboard", (props) => {
  return (
    <>
      <Head title="Admin Dashboard" />
      <nav>
        <Link href={href("/")}>Home</Link>
        <Link href={href("/users")}>Users</Link>
      </nav>
      <h1>Admin Dashboard</h1>
      <p>Section (shared by nested layout): {props.section}</p>
      <p>Total users: {props.totalUsers}</p>
    </>
  );
});
