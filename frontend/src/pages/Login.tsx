import { useState, type FormEvent } from "react";
import { post } from "../lib/offline";
import { useNavigate } from "react-router-dom";
import { useSession } from "../lib/session";
import { Alert, Button, Field, inputClass } from "../components/ui";

const DEMO = [
  ["staff@fieldlens.dev", "Policy staff"],
  ["admin@fieldlens.dev", "Administrator (sees analytics)"],
];

export default function Login() {
  const { signIn } = useSession();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({ email: "", password: "", full_name: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = mode === "login" ? { email: form.email, password: form.password } : form;
      const { access_token } = await post<{ access_token: string }>(`/api/auth/${mode}`, body);
      await signIn(access_token);
      navigate("/");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-sky-900 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-lg">
        
        <div className="mb-5 flex items-center gap-2">
          <img src="/favicon.svg" alt="" className="h-9 w-9" />
          <div>
            <h1 className="text-xl font-bold text-sky-900">FieldLens</h1>
            <p className="text-sm text-slate-600">Political &amp; climate intelligence in your pocket</p>
          </div>
        </div>
        <div role="tablist" className="mb-4 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm">
          {(["login", "register"] as const).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
              className={`rounded-md py-2 font-medium ${mode === m ? "bg-white shadow" : "text-slate-600"}`}>
              {m === "login" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="space-y-3">
          {mode === "register" && (
            <>
              <Field label="Full name"><input required className={inputClass} value={form.full_name} onChange={set("full_name")} /></Field>
            </>
          )}
          <Field label="Email"><input required type="email" inputMode="email" autoComplete="email" className={inputClass} value={form.email} onChange={set("email")} /></Field>
          <Field label="Password" hint={mode === "register" ? "At least 8 characters" : undefined}>
            <input required type="password" minLength={mode === "register" ? 8 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"}
              className={inputClass} value={form.password} onChange={set("password")} />
          </Field>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" disabled={busy} className="w-full">{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</Button>
        </form>
        <details className="mt-5 text-sm text-slate-600">
          <summary className="cursor-pointer font-medium">Demo accounts (password: Password123!)</summary>
          <ul className="mt-2 space-y-1">
            {DEMO.map(([email, role]) => (
              <li key={email}>
                <button type="button" className="text-sky-700 underline" onClick={() => setForm({ ...form, email, password: "Password123!" })}>
                  {email}
                </button>{" "}
                — {role}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </main>
  );
}
