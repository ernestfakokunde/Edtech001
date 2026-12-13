import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, ClipboardList, Gift, History, LayoutDashboard, Library, LogOut, Mail, Menu, MessageCircle, PanelLeftClose, PanelLeftOpen, Settings2, ShieldCheck, Trophy, X, Zap } from "lucide-react";
import { BrandLogo } from "./BrandLogo";
import type { Route } from "../types";
import { resendVerificationEmail, type AuthProfile } from "../lib/api";

export function go(route: Route | string) {
  window.location.hash = route;
}

export type ProfileIdentity = Pick<AuthProfile, "displayName" | "username" | "email" | "tier" | "subscriptionPlan" | "premiumUntil" | "emailVerifiedAt" | "xp"> | null | undefined;

function scrollToHomeSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** Two-letter monogram for a profile ("Ernest Fakokunde" → "EF", "ada@x.com" → "AD"). */
export function initialsOf(profile: ProfileIdentity) {
  const source = (profile?.displayName || profile?.username || profile?.email || "").trim();
  if (!source) return "ST";
  const parts = source.replace(/@.*$/, "").split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** The name a student should see about themselves — never a hard-coded placeholder. */
export function displayNameOf(profile: ProfileIdentity) {
  return (profile?.displayName || profile?.username || profile?.email?.split("@")[0] || "Student").trim();
}

function planLabel(profile: ProfileIdentity) {
  const planNames = { FREE: "Free", BASIC: "Basic", STUDENT_PLUS: "Student Plus", PREMIUM: "Premium" } as const;
  if (profile?.subscriptionPlan && profile.subscriptionPlan !== "FREE" && profile.premiumUntil && new Date(profile.premiumUntil) > new Date()) {
    return `${planNames[profile.subscriptionPlan]} until ${new Date(profile.premiumUntil).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  }
  if (profile?.tier === "PREMIUM") {
    const until = profile.premiumUntil ? new Date(profile.premiumUntil) : null;
    if (!until || until > new Date()) {
      return until ? `Pro until ${until.toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "Pro";
    }
  }
  return "Free";
}

function pageTitle(route: Route) {
  const titles: Partial<Record<Route, string>> = {
    dashboard: "Your study desk",
    hierarchy: "Browse courses",
    material: "Study material",
    learn: "Learn with AI",
    "theory-ai": "Theory mode",
    personal: "Practise from my PDF",
    generate: "Practice sets",
    paper: "Practice set",
    flashcards: "Flashcards",
    quiz: "Quiz",
    results: "Results",
    history: "My quizzes",
    rewards: "Rewards",
    leaderboard: "Leaderboard",
    profile: "Settings",
    privacy: "Privacy policy",
    terms: "Terms of use",
  };
  return titles[route] ?? "RecappEdu";
}

/* Phase 4 conversion — the `.topbar`, `.topbar nav`, `.topbar nav button`,
   `.menu-button`, `.page-heading`, `.page-subtitle`, `.screen-wrap h1` and
   `footer` rules (plus their 1160/860/680 overrides) were Layout.tsx-exclusive,
   so they are utilities here and have been deleted from App.css. Classes still
   shared with unconverted pages deliberately stay as CSS: `.wordmark` and
   `.back-link` (Auth.tsx), `.avatar` (Admin/Dashboard), `.eyebrow` (most
   pages) and `.screen-wrap` (Generate.tsx). See docs/phase-4-layout.md. */
const navButton = "py-30 px-0 text-muted text-13 border-b-2 border-transparent hover:text-ink hover:border-brand max-860:py-20";
const navButtonActive = "text-ink border-brand";

export function Header({ route, isAdmin = false, profile }: { route: Route; isAdmin?: boolean; profile?: ProfileIdentity }) {
  const [homeMenuOpen, setHomeMenuOpen] = useState(false);

  if (route === "home") {
    const jump = (id: string) => { setHomeMenuOpen(false); scrollToHomeSection(id); };
    const navigate = (next: Route) => { setHomeMenuOpen(false); go(next); };
    return (
      <header className="site-header home-header sticky top-0 z-40 w-full border-b border-white/10 bg-[#08090fe8] backdrop-blur-xl">
        <div className="mx-auto grid h-76 max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center gap-20 px-[clamp(20px,6vw,88px)] max-1160:px-[clamp(14px,3vw,28px)] max-680:grid-cols-[1fr_auto_auto] max-680:gap-10">
          <button className="wordmark flex w-fit items-center" onClick={() => navigate("home")} aria-label="RecappEdu home">
            <BrandLogo className="h-36 max-[480px]:h-30" />
          </button>
          <nav className="flex items-center gap-[clamp(20px,3vw,42px)] max-680:hidden [&>button]:relative [&>button]:py-12 [&>button]:text-12 [&>button]:font-medium [&>button]:text-[#b5b0c3] [&>button]:transition-colors [&>button:hover]:text-white" aria-label="Main navigation">
            <button onClick={() => jump("how-it-works")}>How it works</button>
            <button onClick={() => jump("pricing")}>Pricing</button>
          </nav>
          <div className="flex items-center justify-self-end gap-14 max-680:gap-9">
            <button className="text-12 font-semibold text-[#c2bdce] transition-colors hover:text-white max-[480px]:hidden" onClick={() => navigate("login")}>Sign in</button>
            <button className="primary-button inline-flex min-h-40 items-center justify-center gap-7 rounded-9 bg-[#a855f7] px-16 text-12 font-bold text-white shadow-[0_8px_24px_#a855f733] transition hover:-translate-y-1 max-680:hidden max-[380px]:px-11" onClick={() => navigate("signup")}><span className="max-[380px]:hidden">Get started</span><span className="hidden max-[380px]:inline">Start</span><ArrowUpRight size={15} /></button>
          </div>
          <button
            className="home-menu-button hidden size-38 place-items-center rounded-9 border transition-colors max-680:grid"
            aria-label={homeMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={homeMenuOpen}
            onClick={() => setHomeMenuOpen((value) => !value)}
          >
            {homeMenuOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
        {homeMenuOpen && (
          <div className="home-menu-panel border-t border-line px-[clamp(20px,6vw,88px)] py-14 shadow-card max-680:block">
            <nav className="mx-auto grid max-w-[1440px] gap-4" aria-label="Mobile navigation">
              <button className="flex min-h-44 items-center justify-between rounded-10 px-12 text-left text-13 font-semibold text-ink hover:bg-pale" onClick={() => jump("how-it-works")}>How it works <ArrowUpRight size={15} className="text-muted" /></button>
              <button className="flex min-h-44 items-center justify-between rounded-10 px-12 text-left text-13 font-semibold text-ink hover:bg-pale" onClick={() => jump("pricing")}>Pricing <ArrowUpRight size={15} className="text-muted" /></button>
              <button className="flex min-h-44 items-center justify-between rounded-10 px-12 text-left text-13 font-semibold text-ink hover:bg-pale" onClick={() => navigate("login")}>Sign in <ArrowUpRight size={15} className="text-muted" /></button>
              <button className="primary-button mt-6 inline-flex min-h-44 items-center justify-center gap-7 rounded-10 px-14 text-13 font-bold text-white" onClick={() => navigate("signup")}>Get started <ArrowUpRight size={16} /></button>
            </nav>
          </div>
        )}
      </header>
    );
  }
  const isApplicationRoute = route !== "login" && route !== "signup";
  const myCoursesActive = route === "hierarchy" || route === "material";
  const adminActive = route === "admin";
  const isAuthenticated = Boolean(profile);

  return (
    <header className="site-header sticky top-0 z-30 w-full h-64 px-[clamp(16px,4vw,44px)] max-1160:px-[clamp(14px,3vw,28px)] flex items-center justify-between border-b border-[#e2e8f0bf] bg-wash">
      <button className="wordmark flex items-center gap-10 font-grotesk text-18 font-bold" onClick={() => go(isApplicationRoute ? "dashboard" : "home")}>
        {/* The brand lock-up (mark + wordmark) ships as one image so the site
            always shows the artwork exactly as it was drawn. */}
        <BrandLogo />
      </button>
      {isAuthenticated ? (
        <>
          <nav className="flex gap-30 ml-auto mr-34 max-1160:gap-18 max-680:gap-8 max-680:overflow-x-auto">
            <button
              className={`${navButton} ${myCoursesActive ? navButtonActive : ""}`}
              onClick={() => go("hierarchy")}
            >
              My courses
            </button>
            <button className={navButton} onClick={() => go("hierarchy")}>Repository</button>
            <button className={navButton} onClick={() => go("history")}>My sets</button>
            {isAdmin && (
              <button
                className={`${navButton} ${adminActive ? navButtonActive : ""}`}
                onClick={() => go("admin")}
              >
                Admin
              </button>
            )}
          </nav>
      <div className="flex items-center gap-10"><button className="avatar size-35 rounded-full bg-pale text-12 font-bold text-brand" aria-label="Open profile" onClick={() => go("profile")}>
            {initialsOf(profile)}
      </button></div>
        </>
      ) : (
        <nav className="ml-auto flex items-center gap-12">
          <button className={navButton} onClick={() => go("login")}>Log in</button>
          <button className="primary-button inline-flex min-h-40 max-w-full items-center justify-center gap-7 whitespace-normal rounded-9 bg-[#2563eb] px-14 text-12 font-bold leading-[1.25] text-white shadow-[0_7px_18px_rgba(37,99,235,.14)] transition-[transform,background,box-shadow] duration-200 hover:-translate-y-2 hover:bg-[#1d4ed8] hover:shadow-[0_10px_22px_rgba(37,99,235,.19)] disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none py-10 px-16 text-12" onClick={() => go("signup")}>Sign up</button>
        </nav>
      )}
      <button className="hidden" aria-label="Open menu">
        <Menu size={20} />
      </button>
    </header>
  );
}

export function PageFrame({
  children,
  eyebrow,
  title,
  subtitle,
  back,
}: {
  children: ReactNode;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  back?: Route;
}) {
  // Labels that are themselves upload dropzones opt out of the plain
  // field-label styling below, which would otherwise override their flex layout.
  return (
    <main className="mx-auto w-full max-w-[1020px] px-[clamp(20px,4vw,40px)] pt-44 pb-64 max-860:px-[clamp(16px,4vw,24px)] max-860:pt-32 max-860:pb-56 max-680:min-w-0 max-680:px-18 [&_h1]:[overflow-wrap:anywhere] [&_h2]:[overflow-wrap:anywhere] [&>label:not(.upload-target)]:mb-8 [&>label:not(.upload-target)]:block [&>label:not(.upload-target)]:text-12 [&>label:not(.upload-target)]:font-semibold [&>label:not(.upload-target)]:text-muted">
      {back && (
        <button className="mb-35 inline-flex items-center gap-7 text-12 font-semibold text-muted hover:text-brand" onClick={() => go(back)}>
          Back
        </button>
      )}
      <div className="mb-29 max-680:mb-18">
        {eyebrow && <p className="eyebrow mb-17 flex items-center gap-8 text-10 font-bold uppercase tracking-[.13em] text-brand">{eyebrow}</p>}
        <h1 className="m-0 mb-8 text-[clamp(26px,3.4vw,34px)] font-extrabold leading-[1.12]">{title}</h1>
        {subtitle && <p className="max-w-640 text-muted text-14 leading-160">{subtitle}</p>}
      </div>
      {children}
    </main>
  );
}

/* ───────────────────────────────────────────────────────────────────────────
   Student navigation (Phase 6). A fixed left rail on desktop that becomes a
   slide-over drawer at ≤1020px (same breakpoint and mechanics as the admin
   board's sidebar), so the same nav works on a phone. All Tailwind utilities —
   no new rules were added to App.css. Items either switch hash route or land on
   the dedicated Rewards page.

   Missions and Promo codes are deliberately part of the student nav: they are
   student surfaces (claim XP / redeem a code), not admin ones.
   ─────────────────────────────────────────────────────────────────────────── */

type UserNavItem = { key: string; hash: string; label: string; icon: ReactNode; group: "Study" | "Account"; adminOnly?: boolean };

const USER_NAV: UserNavItem[] = [
  { key: "dashboard", hash: "dashboard", label: "Study desk", icon: <LayoutDashboard size={16} />, group: "Study" },
  { key: "hierarchy", hash: "hierarchy", label: "Course repository", icon: <Library size={16} />, group: "Study" },
  { key: "learn", hash: "learn", label: "Learn with AI", icon: <MessageCircle size={16} />, group: "Study" },
  { key: "generate", hash: "generate", label: "Practice sets", icon: <ClipboardList size={16} />, group: "Study" },
  { key: "history", hash: "history", label: "My quizzes", icon: <History size={16} />, group: "Study" },
  { key: "rewards", hash: "rewards", label: "Rewards", icon: <Gift size={16} />, group: "Account" },
  { key: "leaderboard", hash: "leaderboard", label: "Leaderboard", icon: <Trophy size={16} />, group: "Account" },
  { key: "profile", hash: "profile", label: "Settings", icon: <Settings2 size={16} />, group: "Account" },
  { key: "admin", hash: "admin", label: "Admin board", icon: <ShieldCheck size={16} />, group: "Account", adminOnly: true },
];

const userNavBase = "flex w-full shrink-0 items-center gap-11 rounded-9 px-12 py-10 text-left text-13 font-medium transition-colors";
const userNavActive = "bg-brand font-semibold text-white shadow-brand-sm";
const userNavIdle = "text-muted hover:bg-pale hover:text-ink";

function navActive(item: UserNavItem, route: Route, sub: string) {
  const [itemRoute, itemSub] = item.hash.split("/");
  // Material details are a child view of the course repository.
  const currentRoute = route === "material" ? "hierarchy" : route;
  if (itemRoute !== currentRoute) return false;
  if (itemSub) return itemSub === sub;
  // A plain "profile" item must not look active while a profile section is open.
  if (item.key === "profile" && sub) return false;
  return true;
}

function UserSidebar({ route, sub, profile, isAdmin, open, collapsed, onToggleCollapsed, onClose, onLogout }: {
  route: Route;
  sub: string;
  profile: ProfileIdentity;
  isAdmin: boolean;
  open: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onClose: () => void;
  onLogout: () => void;
}) {
  const items = USER_NAV.filter((item) => item.key !== "profile" && (!item.adminOnly || isAdmin));
  return (
    <aside
      id="user-sidebar"
      aria-label="Student navigation"
      className={`user-sidebar font-inter antialiased fixed inset-y-0 left-0 z-40 flex w-[216px] flex-col border-r border-line bg-white transition-transform duration-200 max-1020:w-[min(288px,calc(100vw-24px))] ${open ? "translate-x-0" : "max-1020:-translate-x-full"}`}
    >
      <div className="user-sidebar-brand flex h-56 items-center gap-11 border-b border-line px-15">
        <BrandLogo className="h-27" />
        <span className="flex-1" />
        <button className="user-sidebar-desktop-toggle h-30 w-30 shrink-0 place-items-center rounded-8 text-muted hover:bg-pale hover:text-brand" type="button" aria-controls="user-sidebar" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} onClick={onToggleCollapsed}>
          {collapsed ? <PanelLeftOpen size={18} strokeWidth={2.1} /> : <PanelLeftClose size={18} strokeWidth={2.1} />}
        </button>
        <button className="hidden h-40 w-40 shrink-0 place-items-center rounded-10 text-muted hover:bg-pale hover:text-ink max-1020:grid" aria-label="Close navigation" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <nav className="flex flex-1 flex-col gap-15 overflow-y-auto px-11 py-14 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(["Study", "Account"] as const).map((group) => (
          <div key={group} className="grid gap-3">
            <p className="px-10 pb-2 text-[9px] font-extrabold uppercase tracking-[.14em] text-muted">{group}</p>
            {items.filter((item) => item.group === group).map((item) => {
              const active = navActive(item, route, sub);
              return (
                <button
                  key={item.key}
                  aria-current={active ? "page" : undefined}
                  aria-label={item.label}
                  title={item.label}
                  className={`${userNavBase} min-h-44 touch-manipulation ${active ? userNavActive : userNavIdle}`}
                  onClick={() => { go(item.hash); onClose(); }}
                >
                  <span className={`grid size-30 shrink-0 place-items-center rounded-8 ${active ? "bg-white/15" : "bg-pale"}`}>{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="user-sidebar-footer grid gap-5 border-t border-line p-10">
        <button className="user-sidebar-profile" aria-label="Settings" title="Settings" onClick={() => { go("profile"); onClose(); }}>
          <span className="user-sidebar-avatar">{initialsOf(profile)}</span>
          <span className="min-w-0 flex-1"><strong>{displayNameOf(profile)}</strong><small>{planLabel(profile)}</small></span>
          <Settings2 size={14} />
        </button>
        <button className="user-sidebar-signout min-h-44" aria-label="Sign out" title="Sign out" onClick={onLogout}>
          <LogOut size={15} /><span>Sign out</span>
        </button>
      </div>
    </aside>
  );
}

/**
 * Shown across the student shell until the address is confirmed. AI practice
 * and uploads are gated server-side, so this is the one place a student needs
 * to act; resending is rate-limited on the API.
 */
function EmailVerificationBanner({ email }: { email?: string | null }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function resend() {
    setState("sending");
    try {
      await resendVerificationEmail();
      setState("sent");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-10 border-b border-warning-surface bg-warning-surface px-18 py-9 text-11 leading-145 text-warning" role="status">
      <Mail size={15} className="shrink-0" />
      <span className="min-w-0 flex-1">
        {state === "sent"
          ? "Verification email sent. Check your inbox and spam folder."
          : state === "error"
            ? "We could not send that email just now. Please try again shortly."
            : <>Verify <strong className="font-semibold">{email ?? "your email"}</strong> to unlock AI practice and uploads.</>}
      </span>
      {state !== "sent" && (
        <button
          type="button"
          className="shrink-0 rounded-8 border border-warning px-10 py-5 text-10 font-bold transition-colors hover:bg-white/40 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={state === "sending"}
          onClick={() => void resend()}
        >
          {state === "sending" ? "Sending…" : state === "error" ? "Try again" : "Resend email"}
        </button>
      )}
    </div>
  );
}

/**
 * Pins the page while a drawer is open. iOS ignores overflow:hidden on body,
 * which let the page scroll behind the drawer and made the fixed rail feel
 * loose, so the body is pinned in place and the exact scroll offset is
 * restored when the drawer closes. Shared by the student shell and admin board.
 */
export function useDrawerScrollLock(open: boolean) {
  useEffect(() => {
    if (!open) return;
    const scrollY = window.scrollY;
    const previous = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      left: document.body.style.left,
      right: document.body.style.right,
    };
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.left = "0";
    document.body.style.right = "0";
    return () => {
      document.body.style.overflow = previous.overflow;
      document.body.style.position = previous.position;
      document.body.style.top = previous.top;
      document.body.style.left = previous.left;
      document.body.style.right = previous.right;
      window.scrollTo(0, scrollY);
    };
  }, [open]);
}

/**
 * Page frame for signed-in students: fixed rail + a compact top bar that only
 * appears below 1020px (menu button, brand, avatar). Children keep their own
 * layouts; the shell only handles the offset and the drawer.
 */
export function UserShell({ route, sub, profile, isAdmin, onLogout, children }: {
  route: Route;
  sub: string;
  profile: ProfileIdentity;
  isAdmin: boolean;
  onLogout: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  // Any navigation closes the drawer so a tap on a nav item reveals the page.
  useEffect(() => { setOpen(false); }, [route, sub]);
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", closeOnEscape);
    return () => { document.removeEventListener("keydown", closeOnEscape); };
  }, [open]);
  useDrawerScrollLock(open);
  useEffect(() => {
    function closeMenus(event: MouseEvent) {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) setProfileMenuOpen(false);
    }
    document.addEventListener("mousedown", closeMenus);
    return () => document.removeEventListener("mousedown", closeMenus);
  }, []);

  return (
    <div className={`user-app-shell min-h-screen ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      {open && <button className="fixed inset-0 z-30 hidden bg-backdrop max-1020:block" aria-label="Close navigation" onClick={() => setOpen(false)} />}
      <UserSidebar
        route={route}
        sub={sub}
        profile={profile}
        isAdmin={isAdmin}
        open={open}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((value) => !value)}
        onClose={() => setOpen(false)}
        onLogout={onLogout}
      />
      <div className={`user-shell-content min-h-screen max-1020:ml-0 ${sidebarCollapsed ? "ml-[88px]" : "ml-[216px]"}`}>
        <header className={`user-topbar sticky top-0 z-20 flex h-64 items-center gap-10 border-b border-line bg-white px-18 max-480:h-60 max-480:px-12 ${route === "learn" ? "learn-route-topbar" : ""}`}>
          <button className="hidden h-44 w-44 shrink-0 place-items-center rounded-10 border border-line bg-white text-muted max-1020:grid" aria-controls="user-sidebar" aria-expanded={open} aria-label={open ? "Close navigation" : "Open navigation"} onClick={() => setOpen((value) => !value)}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
          <div className="ml-12 flex min-w-0 items-center gap-9 max-680:ml-0 max-680:flex-1 max-680:gap-8">
            {route === "dashboard" && <span className="grid size-32 shrink-0 place-items-center rounded-9 bg-pale text-brand"><LayoutDashboard size={16} /></span>}
            <div className="min-w-0">
              <strong className="block truncate text-13 font-semibold text-ink">{pageTitle(route)}</strong>
              {route === "dashboard" && <small className="hidden text-10 text-muted max-680:block">Welcome back,</small>}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-10">
            {route === "dashboard" && profile?.xp !== undefined && <span className="hidden min-h-32 items-center gap-5 rounded-full bg-pale px-10 text-10 font-bold text-brand max-680:inline-flex" role="img" aria-label={`${profile.xp} experience points`}>
              <Zap size={13} aria-hidden="true" />
              {profile.xp.toLocaleString()}
            </span>}
            <div className="relative" ref={profileMenuRef}>
              <button className="flex min-h-44 items-center gap-8 rounded-10 px-4 py-4 hover:bg-pale" aria-label="Open profile menu" aria-expanded={profileMenuOpen} onClick={() => setProfileMenuOpen((value) => !value)}>
                <span className="grid h-32 w-32 shrink-0 place-items-center rounded-half bg-pale text-11 font-bold text-brand">{initialsOf(profile)}</span>
                <span className="user-topbar-profile-copy hidden max-w-130 text-left max-860:block"><strong className="block truncate text-11 font-semibold text-ink">{displayNameOf(profile)}</strong><small className="block truncate text-10 text-muted">{planLabel(profile)}</small></span>
              </button>
              {profileMenuOpen && <div className="absolute right-0 top-42 z-50 w-220 rounded-12 border border-line bg-white p-8 shadow-card">
                <div className="border-b border-line px-8 pb-8"><strong className="block truncate text-12 text-ink">{displayNameOf(profile)}</strong><small className="block truncate text-10 text-muted">{profile?.email ?? "Signed in"}</small><span className={`mt-5 inline-flex shrink-0 items-center gap-6 whitespace-nowrap rounded-full border border-ghost-border bg-pale px-12 py-5 text-11 font-bold tracking-[.02em] text-brand ${planLabel(profile) === "Free" ? "" : "border-amber-300 bg-gradient-to-br from-amber-100 to-amber-200 text-amber-800 shadow-[0_2px_6px_rgba(180,83,9,.15)]"}`}>{planLabel(profile)}</span></div>
                <button className="flex w-full items-center gap-8 rounded-8 px-8 py-9 text-left text-11 text-muted hover:bg-pale hover:text-ink" onClick={() => { setProfileMenuOpen(false); go("profile"); }}><Settings2 size={14} /> Settings</button>
                <button className="flex w-full items-center gap-8 rounded-8 px-8 py-9 text-left text-11 text-muted hover:bg-pale hover:text-ink" onClick={onLogout}><LogOut size={14} /> Log out</button>
              </div>}
            </div>
          </div>
        </header>
        {profile && profile.emailVerifiedAt === null && <EmailVerificationBanner email={profile.email} />}
        {children}
      </div>
    </div>
  );
}
