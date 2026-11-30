import { MainNav } from "@/components/shell/MainNav";
import { isAdmin } from "@/lib/auth";

/** Adds the Admin link for admins. Hiding the link is convenience only; admin pages check the role themselves. */
export async function RoleNav() {
  return <MainNav showAdmin={await isAdmin()} />;
}
