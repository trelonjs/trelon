import { Head, Link, useForm } from "@inertiajs/react";
import { href } from "@trelon/inertia";
import { definePage } from "@trelon/inertia/react";

export default definePage("Users/Form", (props) => {
  const isEdit = props.$page === "/users/:id/edit";
  const initialValues = isEdit
    ? { name: props.user.name, email: props.user.email }
    : props.defaults;

  const form = useForm(initialValues);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isEdit) {
      form.put(`/users/${props.user.id}`);
    } else {
      form.post("/users");
    }
  };

  return (
    <>
      <Head title={isEdit ? `Edit ${props.user.name}` : "New User"} />
      <nav>
        <Link href={href("/users")}>Back to Users</Link>
      </nav>
      <h1>{isEdit ? `Edit ${props.user.name}` : "Create User"}</h1>
      <form onSubmit={handleSubmit}>
        <div>
          <label>
            Name
            <input
              value={form.data.name}
              onChange={(event) => form.setData("name", event.target.value)}
            />
          </label>
          {form.errors.name && <p className="error">{form.errors.name}</p>}
        </div>
        <div>
          <label>
            Email
            <input
              type="email"
              value={form.data.email}
              onChange={(event) => form.setData("email", event.target.value)}
            />
          </label>
          {form.errors.email && <p className="error">{form.errors.email}</p>}
        </div>
        <button type="submit" disabled={form.processing}>
          {isEdit ? "Save Changes" : "Create User"}
        </button>
      </form>
    </>
  );
});
