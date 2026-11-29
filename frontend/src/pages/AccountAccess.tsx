import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, KeyRound, LockKeyhole, Mail, ShieldCheck } from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";
import { go } from "../components/Layout";
import { errorMessage, requestPasswordReset, resetPassword, verifyEmailAddress } from "../lib/api";

const fieldBox = "access-field flex min-h-50 items-center gap-11 rounded-11 border border-line bg-surface px-14 transition-[border-color,box-shadow] duration-150 focus-within:border-brand focus-within:shadow-focus";
const fieldInput = "min-w-0 w-full border-0 bg-transparent py-12 text-13 font-inter font-normal text-ink outline-none placeholder:text-muted";
const fieldLabel = "grid gap-8 text-12 font-semibold text-ink";
const primaryCta = "access-primary primary-button inline-flex min-h-48 w-full items-center justify-center gap-9 rounded-11 bg-brand px-16 text-13 font-bold text-white shadow-card transition-[transform,background,box-shadow] duration-200 hover:-translate-y-1 hover:bg-brand-deep hover:shadow-[0_12px_25px_color-mix(in_srgb,var(--theme-brand)_22%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand disabled:translate-y-0 disabled:cursor-wait disabled:opacity-65";
const secondaryLink = "rounded-6 font-semibold text-brand underline-offset-3 hover:underline focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand";

function AccessShell({ eyebrow, title, subtitle, children }: { eyebrow: string; title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <main className="account-access-page relative isolate grid min-h-screen place-items-center overflow-hidden bg-pale px-20 py-32 sm:px-28 sm:py-40">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_18%_12%,color-mix(in_srgb,var(--theme-brand)_10%,transparent),transparent_35%),radial-gradient(ellipse_at_85%_90%,color-mix(in_srgb,var(--theme-brand)_7%,transparent),transparent_32%)]" />
      <div className="w-[min(100%,440px)]">
        <div className="mb-20 flex items-center justify-between gap-12 sm:mb-24">
          <button className="wordmark flex items-center gap-10 rounded-8 font-grotesk text-17 font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand" onClick={() => go("home")} aria-label="RecappEdu home">
            <BrandLogo />
          </button>
          <span className="inline-flex items-center gap-6 rounded-full border border-line bg-surface/80 px-10 py-7 text-10 font-semibold text-muted">
            <LockKeyhole size={12} aria-hidden="true" /> Secure account
          </span>
        </div>
        <section className="access-card rounded-18 border border-line bg-white p-[clamp(24px,5vw,38px)] shadow-[0_24px_70px_color-mix(in_srgb,var(--theme-brand)_10%,transparent)]" aria-labelledby="access-title">
          <div className="mb-22 grid size-48 place-items-center rounded-14 bg-brand/10 text-brand">
            <KeyRound size={21} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <p className="eyebrow mb-9 text-10 font-bold uppercase tracking-[.14em] text-brand">{eyebrow}</p>
          <h1 id="access-title" className="mb-10 font-grotesk text-[clamp(27px,7vw,34px)] font-bold leading-[1.12] tracking-[-.045em] text-ink">{title}</h1>
          <p className="mb-25 text-13 leading-160 text-muted">{subtitle}</p>
          {children}
        </section>
        <p className="mt-18 flex flex-wrap items-center justify-center gap-x-4 gap-y-7 text-center text-11 leading-150 text-muted sm:mt-20">
          Need another way in? <button className={secondaryLink} onClick={() => go("login")}>Back to sign in</button>
        </p>
        <p className="mt-12 flex items-center justify-center gap-6 text-10 text-muted/80">
          <ShieldCheck size={13} aria-hidden="true" /> Your account details stay private.
        </p>
      </div>
    </main>
  );
}

function SuccessPanel({ title, body, action }: { title: string; body: string; action: ReactNode }) {
  return (
    <div className="grid gap-12 rounded-13 border border-success-border bg-success-surface p-18 text-success-text" role="status" aria-live="polite">
      <span className="grid size-38 place-items-center rounded-full bg-white/70 text-success-text"><Check size={19} strokeWidth={2.5} /></span>
      <strong className="font-grotesk text-16 font-bold">{title}</strong>
      <span className="text-12 leading-160 text-success-alt">{body}</span>
      {action}
    </div>
  );
}

function FormError({ children }: { children: ReactNode }) {
  return <p className="m-0 rounded-9 border border-danger/20 bg-danger/5 px-12 py-10 text-11 leading-150 text-danger" role="alert">{children}</p>;
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await requestPasswordReset(email.trim());
      setSent(true);
    } catch (reason) {
      setError(errorMessage(reason, "We could not send that reset link. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccessShell
      eyebrow="Account recovery"
      title={sent ? "Check your inbox" : "Forgot your password?"}
      subtitle={sent ? <>If there’s an account for <strong className="break-all font-semibold text-ink">{email.trim()}</strong>, you’ll receive a one-time reset link. Check spam too.</> : "Enter the email address linked to your account and we’ll send you a secure reset link."}
    >
      {sent ? (
        <div className="grid gap-16">
          <SuccessPanel
            title="Reset link requested"
            body="For your security, we can’t confirm whether an address has an account. If it does, the link will expire in 30 minutes."
            action={<button className={primaryCta} onClick={() => go("login")}>Return to sign in <ArrowRight size={16} /></button>}
          />
          <button className="mx-auto inline-flex min-h-38 items-center gap-7 rounded-8 px-10 text-11 font-semibold text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand" onClick={() => { setSent(false); setError(""); }}>
            <ArrowLeft size={14} /> Try another email
          </button>
        </div>
      ) : (
        <form className="grid gap-17" onSubmit={submit}>
          <label className={fieldLabel} htmlFor="recovery-email">
            Email address
            <span className={fieldBox}>
              <Mail size={17} className="shrink-0 text-muted" aria-hidden="true" />
              <input id="recovery-email" className={fieldInput} name="email" type="email" required autoComplete="email" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@university.edu" />
            </span>
          </label>
          {error && <FormError>{error}</FormError>}
          <button className={primaryCta} type="submit" disabled={busy || email.trim().length === 0}>
            {busy ? "Sending link…" : "Send reset link"} <ArrowRight size={16} />
          </button>
          <p className="m-0 text-center text-10 leading-150 text-muted">The link expires after 30 minutes and can only be used once.</p>
        </form>
      )}
    </AccessShell>
  );
}

export function ResetPasswordPage({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 8) { setError("Choose a password of at least 8 characters."); return; }
    if (password !== confirm) { setError("Passwords do not match."); return; }
    setBusy(true);
    try {
      await resetPassword({ token, password });
      setDone(true);
    } catch (reason) {
      setError(errorMessage(reason, "We could not update your password. Request a new link and try again."));
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AccessShell eyebrow="Account recovery" title="This link is incomplete" subtitle="Open the link from your reset email again, or request a fresh one.">
        <button className={primaryCta} onClick={() => go("forgot")}>Request a new link <ArrowRight size={16} /></button>
      </AccessShell>
    );
  }

  return (
    <AccessShell
      eyebrow="Account recovery"
      title={done ? "Password updated" : "Create a new password"}
      subtitle={done ? "Your password has been changed. You can now sign in with your new details." : "Choose a strong password you haven’t used for this account before."}
    >
      {done ? (
        <SuccessPanel
          title="You’re all set"
          body="Your password is updated and other sessions have been signed out."
          action={<button className={primaryCta} onClick={() => go("login")}>Continue to sign in <ArrowRight size={16} /></button>}
        />
      ) : (
        <form className="grid gap-16" onSubmit={submit}>
          <label className={fieldLabel} htmlFor="new-password">
            New password
            <span className={fieldBox}>
              <KeyRound size={17} className="shrink-0 text-muted" aria-hidden="true" />
              <input id="new-password" className={fieldInput} type={showPassword ? "text" : "password"} required minLength={8} maxLength={200} autoComplete="new-password" aria-describedby="password-requirement" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" />
              <button type="button" className="grid size-34 shrink-0 place-items-center rounded-7 text-muted hover:bg-brand/8 hover:text-brand focus-visible:outline-2 focus-visible:outline-brand" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </label>
          <p id="password-requirement" className="-mt-10 mb-0 text-10 text-muted">Use at least 8 characters.</p>
          <label className={fieldLabel} htmlFor="confirm-password">
            Confirm new password
            <span className={fieldBox}>
              <KeyRound size={17} className="shrink-0 text-muted" aria-hidden="true" />
              <input id="confirm-password" className={fieldInput} type={showConfirmPassword ? "text" : "password"} required minLength={8} maxLength={200} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="Enter it again" />
              <button type="button" className="grid size-34 shrink-0 place-items-center rounded-7 text-muted hover:bg-brand/8 hover:text-brand focus-visible:outline-2 focus-visible:outline-brand" aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"} aria-pressed={showConfirmPassword} onClick={() => setShowConfirmPassword((visible) => !visible)}>
                {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </label>
          {error && <FormError>{error}</FormError>}
          <button className={primaryCta} type="submit" disabled={busy || !password || !confirm}>
            {busy ? "Updating password…" : "Save new password"} <ArrowRight size={16} />
          </button>
          <p className="m-0 text-center text-10 leading-150 text-muted">This reset link is private and can only be used once.</p>
        </form>
      )}
    </AccessShell>
  );
}

export function VerifyEmailPage({ token, onVerified }: { token: string; onVerified?: () => void }) {
  const [state, setState] = useState<"checking" | "verified" | "error">(token ? "checking" : "error");
  const [message, setMessage] = useState(token ? "" : "This verification link is incomplete. Open the link from your email again.");
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    verifyEmailAddress(token)
      .then(() => {
        setState("verified");
        onVerified?.();
      })
      .catch((reason: unknown) => {
        setState("error");
        setMessage(errorMessage(reason, "This verification link is invalid or has expired."));
      });
  }, [token, onVerified]);

  return (
    <AccessShell
      eyebrow="Email verification"
      title={state === "verified" ? "Email confirmed" : state === "error" ? "We couldn’t verify that link" : "Confirming your email"}
      subtitle={state === "verified" ? "Your account is ready for AI practice, uploads and your study tutor." : state === "error" ? "Request a fresh verification email from your study desk and try again." : "We’re checking your secure verification link."}
    >
      {state === "checking" && (
        <div className="grid min-h-130 place-items-center gap-10 rounded-13 border border-line bg-surface p-20 text-center text-12 text-muted" role="status" aria-live="polite">
          <span className="size-24 animate-spin rounded-full border-2 border-brand/20 border-t-brand" />
          <strong className="text-14 text-ink">Verifying your email…</strong>
          <span>This should only take a moment.</span>
        </div>
      )}
      {state === "verified" && (
        <SuccessPanel
          title="You’re verified"
          body="Your account can now use AI practice, Learn with AI and document uploads."
          action={<button className={primaryCta} onClick={() => go("dashboard")}>Go to my study desk <ArrowRight size={16} /></button>}
        />
      )}
      {state === "error" && (
        <div className="grid gap-14">
          <div className="flex items-start gap-9 rounded-10 border border-warning-surface bg-warning-surface px-13 py-12 text-11 leading-150 text-warning" role="alert">
            <ShieldCheck size={17} className="mt-1 shrink-0" />
            <span>{message}</span>
          </div>
          <button className={primaryCta} onClick={() => go("login")}>Back to sign in <ArrowRight size={16} /></button>
        </div>
      )}
    </AccessShell>
  );
}
