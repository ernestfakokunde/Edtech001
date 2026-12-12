import {
  ArrowRight,
  BookOpen,
  Check,
  FileText,
  Flame,
  History,
  Layers3,
  Plus,
  Crown,
  Search,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { go } from "../components/Layout";
import { TabOverload } from "../components/TabOverload";
import { addMyCourse, errorMessage, getGenerationQuota, getMyCourses, getMyXp, type AuthProfile, type GenerationQuota, type MySchool } from "../lib/api";
import { getQuizStats } from "../lib/results";

/* Student study desk. */
export function Dashboard({ profile }: { profile: AuthProfile | null }) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [dashboardSearch, setDashboardSearch] = useState("");
  const [stats] = useState(getQuizStats);
  const [school, setSchool] = useState<MySchool>(null);
  const [courses, setCourses] = useState<{ id: string; code: string; title: string }[]>([]);
  const [courseFormOpen, setCourseFormOpen] = useState(false);
  const [courseForm, setCourseForm] = useState({ code: "", title: "" });
  const [courseMessage, setCourseMessage] = useState("");
  const [courseError, setCourseError] = useState("");
  const [savingCourse, setSavingCourse] = useState(false);
  const [activePro, setActivePro] = useState(() => isProActive(profile?.subscriptionPlan, profile?.tier, profile?.premiumUntil));
  const [planLoading, setPlanLoading] = useState(!profile);
  const [quota, setQuota] = useState<GenerationQuota | null>(null);
  const [quotaLoading, setQuotaLoading] = useState(true);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const dashboardSearchActions = [
    { title: "Create practice", detail: "Make flashcards or a quiz from a PDF", route: "generate", terms: "practice pdf flashcards quiz create" },
    { title: "Browse course library", detail: "Find study materials by course", route: "hierarchy", terms: "browse course library materials find" },
    { title: "Continue studying", detail: "Open saved sets and results", route: "history", terms: "continue study saved sets quizzes results" },
    { title: "Rewards", detail: "View XP, invites and promo codes", route: "rewards", terms: "rewards xp invites promo" },
  ];
  const normalizedSearch = dashboardSearch.trim().toLowerCase();
  const searchResults = normalizedSearch ? [
    ...dashboardSearchActions.filter((item) => `${item.title} ${item.detail} ${item.terms}`.toLowerCase().includes(normalizedSearch)).map((item) => ({ title: item.title, detail: item.detail, goTo: () => go(item.route) })),
    ...courses.filter((course) => `${course.code} ${course.title}`.toLowerCase().includes(normalizedSearch)).map((course) => ({ title: course.code, detail: course.title, goTo: () => go(`generate/${encodeURIComponent(course.id)}`) })),
  ].slice(0, 6) : [];
  useEffect(() => {
    // Each block is independent and best-effort: a failing call leaves its card
    // in the empty state instead of blanking the whole dashboard.
    getMyCourses()
      .then((result) => { setSchool(result.school); setCourses(result.courses); })
      .catch(() => { /* the courses card falls back to its empty state */ })
      .finally(() => setCoursesLoading(false));
    getMyXp().then((account) => setActivePro(isProActive(profile?.subscriptionPlan, account.tier, account.premiumUntil))).catch(() => undefined).finally(() => setPlanLoading(false));
    getGenerationQuota().then(setQuota).catch(() => undefined).finally(() => setQuotaLoading(false));
  }, []);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  /* Nothing has been practised on this device yet, so the desk opens with the
     one thing the product is for. It retires itself after the first saved quiz
     (`stats.attempts` comes from lib/results). */
  const firstPractice = stats.attempts === 0;

  async function saveCourse() {
    setCourseError(""); setCourseMessage("");
    if (!courseForm.code.trim() || !courseForm.title.trim()) { setCourseError("Enter the course code and title."); return; }
    setSavingCourse(true);
    try {
      const result = await addMyCourse({ code: courseForm.code.trim(), title: courseForm.title.trim() });
      setCourses((current) => current.some((item) => item.id === result.course.id) ? current : [...current, result.course]);
      setCourseForm({ code: "", title: "" }); setCourseFormOpen(false); setCourseMessage(`${result.course.code} added.`);
    } catch (reason) { setCourseError(errorMessage(reason, "Could not save the course.")); }
    finally { setSavingCourse(false); }
  }

  return (
    <main className="dashboard-workspace dashboard-colorful mx-auto flex w-full max-w-[1200px] flex-col px-[clamp(20px,4vw,48px)] pt-26 pb-64 max-860:px-[clamp(16px,4vw,24px)] max-860:pt-20 max-860:pb-56 max-680:min-w-0 max-680:px-18 [&_h1]:[overflow-wrap:anywhere] [&_h2]:[overflow-wrap:anywhere]">
      <div className="dashboard-search-wrap" role="search">
        <Search size={18} aria-hidden="true" />
        <input ref={searchRef} type="search" value={dashboardSearch} onChange={(event) => setDashboardSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setDashboardSearch(""); if (event.key === "Enter" && searchResults[0]) searchResults[0].goTo(); }} placeholder="Find courses, quizzes, and study tools" aria-label="Search courses and study tools" aria-keyshortcuts="Control+F Meta+F" />
        {dashboardSearch ? <button type="button" aria-label="Clear search" onClick={() => { setDashboardSearch(""); searchRef.current?.focus(); }}><X size={16} /></button> : <kbd>Ctrl F</kbd>}
        {normalizedSearch && <div className="dashboard-search-results" role="listbox" aria-label="Search results">
          {searchResults.length ? searchResults.map((item, index) => <button type="button" role="option" aria-selected={index === 0} key={`${item.title}-${index}`} onClick={item.goTo}><span><strong>{item.title}</strong><small>{item.detail}</small></span><ArrowRight size={15} /></button>) : <p>No matches. Try a course code or a study tool.</p>}
        </div>}
      </div>
      <section className="dashboard-progress mb-20" aria-label="Your progress"><div className="mb-12 flex items-center justify-between"><h2 className="m-0 font-grotesk text-16 font-bold text-ink">Your progress</h2><span className="text-10 font-semibold text-muted">Activity at a glance</span></div><div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-10 max-760:gap-14">
        <Metric icon={<Flame size={15} />} value={String(stats.streak)} label="Day streak" tone="amber" />
        <Metric icon={<Layers3 size={15} />} value={String(stats.attempts)} label="Quizzes taken" tone="blue" />
        <Metric icon={<Check size={15} />} value={stats.attempts ? `${stats.average}%` : "—"} label="Avg. quiz score" tone="green" />
      </div></section>
      {firstPractice && (
        <section className="dashboard-first-practice mb-24 grid grid-cols-[minmax(0,1fr)_minmax(240px,.72fr)] items-center gap-24 overflow-hidden rounded-20 border border-[#e5dcf4] bg-[linear-gradient(135deg,#f8f5fcaa,#eee8fa66)] px-[clamp(22px,3vw,38px)] py-24 shadow-[0_18px_38px_#6d4cc214] max-760:grid-cols-1 max-760:rounded-20 max-760:px-20 max-760:py-22">
          <div className="max-w-[560px] text-ink [&_.eyebrow]:mb-9 [&_.eyebrow]:text-brand [&_h2]:mb-8 [&_h2]:text-[clamp(23px,3vw,30px)] [&>p:not(.eyebrow)]:m-0 [&>p:not(.eyebrow)]:max-w-[500px] [&>p:not(.eyebrow)]:text-13 [&>p:not(.eyebrow)]:leading-160 [&>p:not(.eyebrow)]:text-muted">
            <p className="eyebrow mb-17 flex items-center gap-8 text-10 font-bold uppercase tracking-[.13em] text-brand"><BookOpen size={14} /> Your study desk</p>
            <h2>Turn your notes into practice</h2>
            <p>Upload a course PDF to make flashcards or a quiz you can take right away.</p>
            <div className="mt-16 flex flex-wrap gap-9">
              <button className="primary-button inline-flex min-h-40 items-center justify-center gap-7 rounded-9 bg-brand px-14 text-12 font-bold text-white shadow-[0_8px_18px_#6d4cc226]" onClick={() => go("generate")}>Create practice <ArrowRight size={16} /></button>
              <button className="secondary-button inline-flex min-h-40 items-center justify-center rounded-9 border border-[#d5c9eb] bg-white/75 px-14 text-12 font-bold text-brand" onClick={() => go("hierarchy")}>Browse course library</button>
            </div>
          </div>
          <TabOverload className="mx-auto w-full max-w-[300px] max-760:hidden" label="Illustration of several open study tabs" />
        </section>
      )}

      {!firstPractice && <section className="dashboard-action-section mb-24" aria-label="Quick study actions">
        <h2 className="mb-10 font-grotesk text-16 font-bold tracking-[-.025em] text-ink">Pick your next step</h2>
        <div className="grid grid-cols-3 gap-12 max-760:grid-cols-1">
          <QuickAction icon={<FileText size={17} />} title="Create practice" detail="Turn a PDF into flashcards or a quiz" onClick={() => go("generate")} />
          <QuickAction icon={<FileText size={17} />} title="Browse course library" detail="Find study materials by course" onClick={() => go("hierarchy")} />
          <QuickAction icon={<History size={17} />} title="Continue studying" detail="Open your saved sets and results" onClick={() => go("history")} />
        </div>
      </section>}


      {!activePro && !planLoading && <section className="order-last mt-18 flex items-center gap-17 rounded-18 border border-[#e5dcf4] bg-[linear-gradient(110deg,#f6f1fc,#fbfaff_70%)] px-22 py-20 shadow-[0_10px_28px_#6d4cc20c] max-[640px]:flex-wrap max-[640px]:items-start [&>.primary-button]:shrink-0 max-[640px]:[&>.primary-button]:w-full">
        <div className="grid size-44 shrink-0 place-items-center rounded-14 bg-brand text-white"><Crown size={20} /></div>
        <div className="flex-1 max-[640px]:min-w-[calc(100%-65px)] [&_.eyebrow]:mb-4 [&_.eyebrow]:text-10 [&_.eyebrow]:font-extrabold [&_.eyebrow]:uppercase [&_.eyebrow]:tracking-[.08em] [&_h2]:m-0 [&_h2]:font-grotesk [&_h2]:text-18 [&_h2]:font-bold [&_h2]:text-ink [&_p]:mb-0 [&_p]:mt-4 [&_p]:text-12 [&_p]:text-ink/75"><span className="eyebrow mb-17 flex items-center gap-8 text-10 font-bold uppercase tracking-[.13em] text-brand">RecappEdu Pro</span><h2>Practice without limits</h2><p>Get 100 AI credits monthly with Basic: ₦499 for month one, then ₦999/month.</p></div>
        <button className="primary-button inline-flex min-h-40 max-w-full items-center justify-center gap-7 whitespace-normal rounded-9 bg-[#2563eb] px-14 text-12 font-bold leading-[1.25] text-white shadow-[0_7px_18px_rgba(37,99,235,.14)] transition-[transform,background,box-shadow] duration-200 hover:-translate-y-2 hover:bg-[#1d4ed8] hover:shadow-[0_10px_22px_rgba(37,99,235,.19)]" onClick={() => go("profile")}>Choose a plan <ArrowRight size={16} /></button>
      </section>}
      {planLoading && <section className="order-last mt-18 flex items-center gap-17 rounded-18 border border-line bg-white px-22 py-20" aria-busy="true"><span className="sr-only" role="status">Loading your plan status</span><span className="app-loading-skeleton size-44 rounded-14" /><span className="app-loading-skeleton h-12 w-[240px] max-w-[65%]" /></section>}
      {quotaLoading ? <section className="mb-24 flex items-center gap-10 rounded-11 border border-line bg-white px-13 py-13" aria-busy="true"><span className="sr-only" role="status">Loading AI credits</span><span className="app-loading-skeleton size-14 rounded-full" /><span className="app-loading-skeleton h-11 w-220 max-w-[70%]" /></section> : quota && quota.limit !== null && <section className={`mt-0 mb-24 flex flex-wrap items-center gap-8 rounded-11 border border-[#e5dcf4] bg-[#faf8fe] px-13 py-11 text-11 text-brand [&>span]:min-w-0 [&>span]:flex-[1_1_240px] [&>span]:leading-[1.5] [&>button]:ml-auto [&>button]:flex-none [&>button]:cursor-pointer [&>button]:rounded-8 [&>button]:border-0 [&>button]:px-12 [&>button]:py-7 [&>button]:text-11 [&>button]:font-bold [&>button]:text-white ${quota.remaining === 0 ? "border-amber-200 bg-amber-50 text-warning" : ""}`}>
        <Zap size={14} />
        <span><strong>{quotaPlanName(quota.tier)} plan:</strong> {quota.remaining} of {quota.limit} AI credits left this month{quota.resetsAt ? ` · resets ${new Date(quota.resetsAt).toLocaleDateString()}` : ""}.</span>
        <button type="button" className="bg-brand" onClick={() => go(quota.remaining === 0 ? "profile" : "generate")}>{quota.remaining === 0 ? "View plans" : "Practice now"}</button>
      </section>}




      <DashboardSection title="Your courses" action="Manage" onAction={() => go("profile")}>
        <div className="grid auto-rows-fr grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-14">
          {coursesLoading ? (
            <div className="grid min-h-[145px] content-center gap-12 rounded-16 border border-line bg-white p-18" aria-busy="true"><span className="sr-only" role="status">Loading your courses</span><span className="app-loading-skeleton h-12 w-2/5" /><span className="app-loading-skeleton h-10 w-4/5" /><span className="app-loading-skeleton h-34 w-full rounded-9" /></div>
          ) : courses.length === 0 ? (
            <div className="grid min-h-[145px] place-content-center justify-items-center gap-7 rounded-16 border border-dashed border-outline bg-[#faf8fe] p-18 text-center text-muted [&>svg]:text-brand [&>strong]:font-grotesk [&>strong]:text-14 [&>strong]:text-ink [&>span]:text-11"><BookOpen size={20} /><strong>No course added yet</strong><span>Browse course PDFs or add a course on your profile.</span></div>
          ) : (
            courses.slice(0, 4).map((course) => (
              <article className="flex min-h-[145px] flex-col items-stretch rounded-15 border border-line bg-white p-16 text-left hover:border-outline" key={course.id}>
                <div className="grid min-w-0 gap-4 [&>strong]:font-grotesk [&>strong]:text-18 [&>strong]:font-bold [&>strong]:leading-[1.25] [&>strong]:text-ink [&>small]:overflow-hidden [&>small]:text-ellipsis [&>small]:whitespace-nowrap [&>small]:text-13 [&>small]:text-muted">
                  <strong>{course.code}</strong>
                  <small>{course.title}</small>
                </div>
                <button className="mt-5 inline-flex min-h-44 w-full items-center justify-center gap-6 rounded-9 border border-line bg-white px-12 text-12 font-semibold text-muted transition-colors duration-200 hover:border-outline hover:text-brand disabled:cursor-default disabled:opacity-50" onClick={() => go(`generate/${encodeURIComponent(course.id)}`)}><FileText size={14} /> Practice</button>
              </article>
            ))
          )}
          <button className="flex min-h-[145px] flex-col items-center justify-center gap-9 rounded-16 border-[1.5px] border-dashed border-outline bg-[#faf8fe] p-16 text-12 text-brand hover:border-brand hover:bg-pale [&>span]:grid [&>span]:size-32 [&>span]:place-items-center [&>span]:rounded-9 [&>span]:bg-pale" onClick={() => { setCourseFormOpen((open) => !open); setCourseError(""); }}><span><Plus size={15} /></span><strong>Add a course</strong></button>
        </div>
        {courseFormOpen && <div className="mt-12 grid grid-cols-[1fr_1.4fr_auto] items-center gap-9 rounded-14 border border-line bg-white p-14 max-[600px]:grid-cols-1 [&>input]:h-40 [&>input]:min-w-0 [&>input]:rounded-9 [&>input]:border [&>input]:border-line [&>input]:bg-white [&>input]:px-11 [&>input]:text-12 [&>small]:col-span-full [&>small]:text-11 [&>small]:text-muted max-[600px]:[&>small]:col-auto [&>div]:flex [&>div]:justify-end [&>div]:gap-8">
          {!school && <small>Save your university and faculty on Profile first to organize courses.</small>}
          <input aria-label="Course code" placeholder="Course code e.g. CSC 201" value={courseForm.code} onChange={(event) => setCourseForm({ ...courseForm, code: event.target.value.toUpperCase() })} disabled={!school} />
          <input aria-label="Course title" placeholder="Course title e.g. Data Structures" value={courseForm.title} onChange={(event) => setCourseForm({ ...courseForm, title: event.target.value })} disabled={!school} />
          {courseError && <small className="upload-form-error">{courseError}</small>}
          <div><button className="secondary-button inline-flex min-h-40 max-w-full items-center justify-center gap-7 whitespace-normal rounded-9 border border-[#d6e3f5] bg-white px-14 text-12 font-bold leading-[1.25] text-[#4f46e5] transition-colors duration-200 hover:border-[#b7b7b3] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50" onClick={() => setCourseFormOpen(false)}>Cancel</button>{school ? <button className="primary-button inline-flex min-h-40 max-w-full items-center justify-center gap-7 whitespace-normal rounded-9 bg-[#2563eb] px-14 text-12 font-bold leading-[1.25] text-white shadow-[0_7px_18px_rgba(37,99,235,.14)] transition-[transform,background,box-shadow] duration-200 hover:-translate-y-2 hover:bg-[#1d4ed8] hover:shadow-[0_10px_22px_rgba(37,99,235,.19)] disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none" disabled={savingCourse || courses.length >= 10} onClick={() => void saveCourse()}>{savingCourse ? "Saving…" : "Save course"}</button> : <button className="primary-button inline-flex min-h-40 max-w-full items-center justify-center gap-7 whitespace-normal rounded-9 bg-[#2563eb] px-14 text-12 font-bold leading-[1.25] text-white shadow-[0_7px_18px_rgba(37,99,235,.14)] transition-[transform,background,box-shadow] duration-200 hover:-translate-y-2 hover:bg-[#1d4ed8] hover:shadow-[0_10px_22px_rgba(37,99,235,.19)] disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none" onClick={() => go("profile")}>Go to profile</button>}</div>
        </div>}
        {courseMessage && <p className="mt-9 text-12 text-green-700">{courseMessage}</p>}
        {courseError && !courseFormOpen && <p className="upload-form-error">{courseError}</p>}
      </DashboardSection>




      <details className="dashboard-fold mt-30"><summary>More ways to study</summary><section className="mt-14 grid gap-9 [&_button]:flex [&_button]:w-full [&_button]:items-center [&_button]:gap-12 [&_button]:rounded-13 [&_button]:border [&_button]:border-[#e5dcf4] [&_button]:bg-[#faf8fe] [&_button]:px-16 [&_button]:py-14 [&_button]:text-left [&_button]:text-brand [&_button_span]:flex-1 [&_button_strong]:block [&_button_strong]:text-12 [&_button_strong]:text-ink [&_button_small]:mt-3 [&_button_small]:block [&_button_small]:text-10 [&_button_small]:text-muted">
        <button onClick={() => go("generate")}><FileText size={16} /><span><strong>Create from my PDF</strong><small>Private AI practice set</small></span><ArrowRight size={16} /></button>
        <button onClick={() => go("hierarchy")}><FileText size={16} /><span><strong>Browse course library</strong><small>Find PDFs by course</small></span><ArrowRight size={16} /></button>
        <button onClick={() => go("history")}><History size={16} /><span><strong>My quizzes</strong><small>Saved quizzes and answer keys</small></span><ArrowRight size={16} /></button>
        <button onClick={() => go("rewards")}><Trophy size={16} /><span><strong>Rewards</strong><small>XP, invites and promo codes</small></span><ArrowRight size={16} /></button>
      </section></details>
    </main>
  );
}

function quotaPlanName(tier: string) {
  const names: Record<string, string> = { FREE: "Free", BASIC: "Basic", STUDENT_PLUS: "Student Plus", PREMIUM: "Premium" };
  return names[tier] ?? tier.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function isProActive(plan?: "FREE" | "BASIC" | "STUDENT_PLUS" | "PREMIUM", tier?: "FREE" | "PREMIUM", premiumUntil?: string | null) {
  const until = premiumUntil ? new Date(premiumUntil).getTime() : null;
  if (plan && plan !== "FREE" && until && until > Date.now()) return true;
  return tier === "PREMIUM" && (!until || until > Date.now());
}


function QuickAction({ icon, title, detail, onClick }: { icon: React.ReactNode; title: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[82px] items-center gap-12 rounded-14 border border-line bg-white px-16 py-13 text-left transition hover:-translate-y-1 hover:border-outline hover:shadow-card">
      <span className="grid size-36 shrink-0 place-items-center rounded-10 bg-pale text-brand">{icon}</span>
      <span className="min-w-0 flex-1"><strong className="block text-12 font-bold text-ink">{title}</strong><small className="mt-3 block text-10 leading-140 text-muted">{detail}</small></span>
      <ArrowRight size={15} className="shrink-0 text-brand" />
    </button>
  );
}

function Metric({ icon, value, label, tone }: { icon: React.ReactNode; value: string; label: string; tone: string }) {
  return (
    <div className="grid min-h-[92px] grid-cols-[30px_minmax(0,1fr)] grid-rows-[auto_auto] items-center gap-x-12 gap-y-2 rounded-16 border border-line bg-white px-18 py-14 max-760:px-12 max-760:py-13">
      <span className={`row-span-2 grid size-30 place-items-center self-center rounded-9 ${tone === "amber" ? "bg-[#fef3c7] text-[#d97706]" : tone === "green" ? "bg-[#ecfdf5] text-[#059669]" : "bg-pale text-brand"}`}>{icon}</span>
      <strong className="block self-end font-grotesk text-[20px] font-bold">{value}</strong>
      <small className="block self-start text-11 text-muted">{label}</small>
    </div>
  );
}
function DashboardSection({ title, action, onAction, children }: { title: string; action: string; onAction: () => void; children: React.ReactNode }) { return <section className="mb-29"><div className="mb-13 flex items-center justify-between [&>h2]:m-0 [&>h2]:text-16 [&>h2]:tracking-[-.02em] [&>button]:text-12 [&>button]:font-bold [&>button]:text-brand"><h2>{title}</h2><button onClick={onAction}>{action}</button></div>{children}</section>; }
