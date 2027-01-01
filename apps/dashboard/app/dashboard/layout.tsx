import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "../lib/auth";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await currentUser();
  if (!user) redirect("/login?next=/dashboard");
  return <><div className="session-bar"><Link href="/dashboard" className="session-brand">OarQA <span>CONTROL PLANE</span></Link><span className="session-user">{user.email}</span><form action="/api/auth/logout" method="post"><button className="session-logout">Log out</button></form></div>{children}</>;
}
