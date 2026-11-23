import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  const sessionExpired = reason === "session-expired";

  return <LoginForm sessionExpired={sessionExpired} />;
}
