import { Head, Link } from "@inertiajs/react";
import { href } from "@trelon/inertia";
import { definePage } from "@trelon/inertia/react";

export default definePage("Users/Index", (props) => {
  return (
    <>
      <Head title="Users" />
      <nav>
        <Link href={href("/")}>Home</Link>
        <Link href={href("/users/new")}>New User</Link>
        <Link href={href("/admin/dashboard")}>Admin</Link>
      </nav>
      <h1>Users</h1>
      {props.$flash.toast && <p role="status">{props.$flash.toast}</p>}
      <ul>
        {props.users.map((user) => (
          <li key={user.id}>
            {user.name} ({user.email}){" "}
            <Link href={href("/users/:id/edit", { param: { id: user.id } })}>Edit</Link>
          </li>
        ))}
      </ul>
    </>
  );
});
