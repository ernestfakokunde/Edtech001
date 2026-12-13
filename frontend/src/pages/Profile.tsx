import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, ChevronRight, Crown, GraduationCap, LogOut, MessageSquareText, Plus, Save, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { PageFrame, displayNameOf, go, initialsOf } from "../components/Layout";
import { ConfirmDialog } from "../components/ConfirmDialog";
import {
  addMyCourse, clearLearnChats, deleteAccount, errorMessage, getCurrentProfile, getMyCourses, removeMyCourse, saveMySchool, updateProfile, type AuthProfile, getPaymentStatus, startPlanCheckout,
} from "../lib/api";
import type { MySchool, SavedCourse } from "../lib/api";

const MAX_SAVED_COURSES = 10;
type ProfileTab = "personal" | "school" | "plans" | "account";

const inputClass = "min-h-44 w-full rounded-10 border border-line bg-surface px-12 text-12 text-ink outline-none transition focus:border-outline focus:shadow-focus disabled:bg-pale disabled:text-slate-icon";
const buttonClass = "inline-flex min-h-40 items-center justify-center gap-7 rounded-9 bg-brand px-14 text-12 font-bold text-white transition hover:-translate-y-1 disabled:cursor-not-allowed disabled:opacity-50";

function SectionCard({ icon, eyebrow, title, description, children, className = "" }: { icon: ReactNode; eyebrow?: string; title: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`profile-card ${className}`}>
      <header className="profile-card-heading">
        <span className="profile-card-icon">{icon}</span>
        <div className="min-w-0">
          {eyebrow && <p className="profile-eyebrow">{eyebrow}</p>}
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

export function ProfilePage({ profile: initialProfile = null, onLogout }: { profile?: AuthProfile | null; onLogout: () => void }) {
  const [profile, setProfile] = useState(() => ({
    displayName: initialProfile?.displayName ?? "",
    username: initialProfile?.username ?? "",
    email: initialProfile?.email ?? "",
    tier: (initialProfile?.tier ?? "FREE") as "FREE" | "PREMIUM",
    subscriptionPlan: (initialProfile?.subscriptionPlan ?? "FREE") as PlanName,
    premiumUntil: initialProfile?.premiumUntil ?? null,
  }));
  const [school, setSchool] = useState<MySchool>(null);
  const [schoolForm, setSchoolForm] = useState({ universityName: "", facultyName: "" });
  const [courses, setCourses] = useState<SavedCourse[]>([]);
  const [courseForm, setCourseForm] = useState({ code: "", title: "" });
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [courseToRemove, setCourseToRemove] = useState<SavedCourse | null>(null);
  const [removingCourse, setRemovingCourse] = useState(false);
  const [clearHistoryOpen, setClearHistoryOpen] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [proBusy, setProBusy] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<"BASIC" | "STUDENT_PLUS" | "PREMIUM">("BASIC");
  const [tab, setTab] = useState<ProfileTab>("personal");
  const [profileLoading, setProfileLoading] = useState(!initialProfile);
  const [schoolLoading, setSchoolLoading] = useState(true);

  useEffect(() => {
    getCurrentProfile().then((result) => setProfile({
      displayName: result.profile.displayName ?? "",
      username: result.profile.username ?? "",
      email: result.profile.email ?? "",
      tier: result.profile.tier ?? "FREE",
      subscriptionPlan: result.profile.subscriptionPlan ?? "FREE",
      premiumUntil: result.profile.premiumUntil ?? null,
    })).catch(() => setError("Could not load your profile.")).finally(() => setProfileLoading(false));
    getMyCourses().then((result) => {
      setSchool(result.school);
      setSchoolForm(result.school ? { universityName: result.school.universityName, facultyName: result.school.facultyName } : { universityName: "", facultyName: "" });
      setCourses(result.courses);
    }).catch(() => setError("Could not load your school details.")).finally(() => setSchoolLoading(false));
    const match = `${window.location.search}&${window.location.hash}`.match(/[?&]reference=([^&]+)/);
    if (match) {
      getPaymentStatus(decodeURIComponent(match[1])).then((result) => {
        if (result.status === "SUCCESS") {
          setProfile((current) => ({ ...current, tier: result.tier ?? "FREE", subscriptionPlan: selectedPlan, premiumUntil: result.premiumUntil ?? null }));
          setMessage("Your monthly plan is active.");
        } else if (result.status === "PENDING") setMessage("Payment received. Your plan access will appear as soon as confirmation completes.");
        else setError("That payment was not completed. You can try again.");
      }).catch(() => setMessage("We’re checking your payment. Refresh this page shortly."));
    }
  }, []);

  function reportSuccess(text: string) { setError(""); setMessage(text); }

  async function upgradeToPro() {
    setError(""); setProBusy(true);
    try { const result = await startPlanCheckout(selectedPlan); window.location.assign(result.authorizationUrl); }
    catch (reason) { setError(errorMessage(reason, "Could not start checkout. Please try again.")); setProBusy(false); }
  }

  async function saveProfile() {
    try {
      const result = await updateProfile({ displayName: profile.displayName, username: profile.username });
      setProfile((current) => ({ ...current, displayName: result.profile.displayName ?? "", username: result.profile.username ?? "" }));
      reportSuccess("Profile saved.");
    } catch (reason) { setError(errorMessage(reason, "Could not save your profile.")); }
  }

  async function saveSchool() {
    if (!schoolForm.universityName.trim()) { setError("Enter your university name."); return; }
    try {
      const result = await saveMySchool({ universityName: schoolForm.universityName.trim(), facultyName: schoolForm.facultyName.trim() });
      setSchool(result.school);
      setSchoolForm({ universityName: result.school.universityName, facultyName: result.school.facultyName });
      reportSuccess("School details saved.");
    } catch (reason) { setError(errorMessage(reason, "Could not save your school.")); }
  }

  async function addCourse() {
    if (!courseForm.code.trim() || !courseForm.title.trim()) { setError("Enter the course code and title."); return; }
    try {
      const result = await addMyCourse({ code: courseForm.code.trim(), title: courseForm.title.trim() });
      setCourses((current) => current.some((item) => item.id === result.course.id) ? current : [...current, result.course]);
      setCourseForm({ code: "", title: "" });
      reportSuccess(`${result.course.code} added to your courses.`);
    } catch (reason) { setError(errorMessage(reason, "Could not save the course.")); }
  }

  async function removeCourse(courseId: string) {
    setRemovingCourse(true);
    setError("");
    try {
      await removeMyCourse(courseId);
      setCourses((current) => current.filter((item) => item.id !== courseId));
      reportSuccess("Course removed from your list.");
    } catch (reason) { setError(errorMessage(reason, "Could not remove the course.")); }
    finally { setRemovingCourse(false); setCourseToRemove(null); }
  }

  function confirmDeletion() {
    if (deleteConfirm.trim().toLowerCase() !== "delete") { setError("Type the word “delete” to confirm."); return; }
    setError("");
    setDeleteAccountOpen(true);
  }

  async function performAccountDeletion() {
    setDeleting(true);
    try { await deleteAccount(deleteConfirm); window.location.hash = "home"; }
    catch (reason) { setError(errorMessage(reason, "Could not delete your account.")); setDeleteAccountOpen(false); }
    finally { setDeleting(false); }
  }

  async function clearChatHistory() {
    setClearingHistory(true);
    setError("");
    try {
      const { deletedCount } = await clearLearnChats();
      setClearHistoryOpen(false);
      reportSuccess(deletedCount
        ? `Cleared ${deletedCount} ${deletedCount === 1 ? "chat" : "chats"} and their attached study content.`
        : "There was no saved chat history to clear.");
    } catch (reason) {
      setClearHistoryOpen(false);
      setError(errorMessage(reason, "Could not clear chat history."));
    } finally { setClearingHistory(false); }
  }

  const activePlan = isPaidActive(profile.subscriptionPlan, profile.tier, profile.premiumUntil);
  const name = displayNameOf(profile);

  return (
    <>
    <PageFrame eyebrow="Account" title="Settings" subtitle="Manage your profile, study workspace, plan, and privacy in one place." back="dashboard">
      <div className="profile-page settings-page w-full max-w-[1020px]">
        <section className="profile-identity" aria-busy={profileLoading}>
          {profileLoading ? <>
            <span className="app-loading-skeleton shrink-0" style={{ width: 52, height: 52, borderRadius: 18 }} />
            <div className="app-loading-stack min-w-0 flex-1" role="status" aria-label="Loading your profile"><span className="app-loading-skeleton h-18 w-2/5" /><span className="app-loading-skeleton h-11 w-3/5" /><span className="app-loading-skeleton h-9 w-1/3" /></div>
          </> : <>
            <div className="profile-monogram">{initialsOf(profile)}</div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-9">
                <h2 className="truncate">{name}</h2>
                <span className={`profile-tier-chip ${activePlan ? "pro" : ""}`}>{planLabel(profile.subscriptionPlan, profile.tier, profile.premiumUntil)}</span>
              </div>
              <p>{profile.email}</p>
              <small>{profile.username ? `@${profile.username}` : "Add a username to make your profile easier to find."}</small>
            </div>
          </>}
          <button className={`${buttonClass} max-560:w-full`} disabled={profileLoading} onClick={() => setTab("personal")}><UserRound size={15} /> Edit profile</button>
        </section>

        <nav className="profile-tabs" aria-label="Profile sections">
          {([
            ["personal", "Personal"],
            ["school", "School & courses"],
            ["plans", "Plans & billing"],
            ["account", "Privacy & data"],
          ] as [ProfileTab, string][]).map(([key, label]) => (
            <button key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{label}</button>
          ))}
        </nav>

        {(message || error) && <p className={`profile-notice ${error ? "error" : "success"}`}>{error || message}</p>}

        {tab === "personal" && (
          <div className="profile-content-grid">
            <SectionCard icon={<UserRound size={18} />} eyebrow="Personal" title="Personal information" description="The details used across your RecappEdu account.">
              <div className="profile-form-grid">
                <label><span>Display name</span>{profileLoading ? <span className="app-loading-skeleton h-44 w-full rounded-10" role="status" aria-label="Loading profile details" /> : <input className={inputClass} value={profile.displayName} onChange={(event) => setProfile({ ...profile, displayName: event.target.value })} placeholder="How should we call you?" />}</label>
                <label><span>Username</span>{profileLoading ? <span className="app-loading-skeleton h-44 w-full rounded-10" aria-hidden="true" /> : <><input className={inputClass} value={profile.username} onChange={(event) => setProfile({ ...profile, username: event.target.value })} placeholder="e.g. ernest_ade" /><small>3–24 lowercase letters, numbers, or underscores.</small></>}</label>
                <label className="wide"><span>Email</span>{profileLoading ? <span className="app-loading-skeleton h-44 w-full rounded-10" aria-hidden="true" /> : <input className={inputClass} value={profile.email} disabled />}</label>
              </div>
              <div className="profile-card-actions"><button className={buttonClass} disabled={profileLoading} onClick={() => void saveProfile()}><Save size={15} /> Save changes</button></div>
            </SectionCard>
            <SectionCard icon={<GraduationCap size={18} />} eyebrow="Study context" title="Your learning setup" description={school ? `${school.universityName}${school.facultyName ? ` · ${school.facultyName}` : ""}` : "Add your school and courses to personalise your study space."}>
              <button className="profile-link-row" onClick={() => setTab("school")}><span>{school ? "Manage school and courses" : "Add school details"}</span><ChevronRight size={16} /></button>
              <button className="profile-link-row" onClick={() => setTab("plans")}><span>{activePlan ? "View your active plan" : "See monthly AI credit plans"}</span><ChevronRight size={16} /></button>
            </SectionCard>
          </div>
        )}

        {tab === "school" && (
          <div className="profile-content-grid">
            <SectionCard icon={<GraduationCap size={18} />} eyebrow="Optional" title="School details" description={schoolLoading ? "Loading your school details…" : "Used to organise your course repository and study materials."}>
              <div className="profile-form-grid">
                <label><span>University</span>{schoolLoading ? <span className="app-loading-skeleton h-44 w-full rounded-10" role="status" aria-label="Loading school details" /> : <input className={inputClass} value={schoolForm.universityName} onChange={(event) => setSchoolForm({ ...schoolForm, universityName: event.target.value })} placeholder="e.g. University of Lagos" />}</label>
                <label><span>Faculty</span>{schoolLoading ? <span className="app-loading-skeleton h-44 w-full rounded-10" aria-hidden="true" /> : <input className={inputClass} value={schoolForm.facultyName} onChange={(event) => setSchoolForm({ ...schoolForm, facultyName: event.target.value })} placeholder="e.g. Faculty of Science" />}</label>
              </div>
              <div className="profile-card-actions"><button className={buttonClass} disabled={schoolLoading} onClick={() => void saveSchool()}><Save size={15} /> {school ? "Update details" : "Save details"}</button></div>
            </SectionCard>
            <SectionCard icon={<BookOpen size={18} />} eyebrow={schoolLoading ? "Loading courses…" : `${courses.length} of ${MAX_SAVED_COURSES}`} title="Saved courses" description="Quick access to the courses you study most.">
              {schoolLoading ? <div className="app-loading-stack" aria-busy="true"><span className="sr-only" role="status">Loading your saved courses</span><span className="app-loading-skeleton h-44 w-full rounded-10" /><span className="app-loading-skeleton h-44 w-full rounded-10" /></div> : <>
                <div className="profile-add-course"><input className={inputClass} value={courseForm.code} onChange={(event) => setCourseForm({ ...courseForm, code: event.target.value })} placeholder="Course code" /><input className={inputClass} value={courseForm.title} onChange={(event) => setCourseForm({ ...courseForm, title: event.target.value })} placeholder="Course title" /><button className={buttonClass} onClick={() => void addCourse()} disabled={courses.length >= MAX_SAVED_COURSES}><Plus size={15} /> Add</button></div>
                {courses.length > 0 ? <ul className="profile-course-list">{courses.map((course) => <li key={course.id}><span><strong>{course.code}</strong><small>{course.title}</small></span><button aria-label={`Remove ${course.code}`} onClick={() => setCourseToRemove(course)}><Trash2 size={15} /></button></li>)}</ul> : <p className="profile-empty">No saved courses yet.</p>}
              </>}
            </SectionCard>
          </div>
        )}

        {tab === "plans" && (
          <SectionCard icon={<Crown size={18} />} eyebrow="Monthly access" title="Plans & AI credits" description="One shared monthly allowance covers Learn with AI, quizzes, and flashcards.">
            <div className="profile-plan-summary" aria-busy={profileLoading}>{profileLoading ? <><span className="app-loading-skeleton h-12 w-1/3" role="status" aria-label="Loading your plan" /><span className="app-loading-skeleton h-10 w-3/4" aria-hidden="true" /></> : <><strong>{activePlan ? planLabel(profile.subscriptionPlan, profile.tier, profile.premiumUntil) : "Free plan"}</strong><span>{activePlan ? "Your paid access is active." : "You currently have 20 monthly AI credits."}</span></>}</div>
            <div className="profile-plan-list">
              <div><strong>Basic</strong><span>100 credits · ₦499 launch / ₦999 monthly</span></div>
              <div><strong>Student Plus</strong><span>300 credits · ₦999 launch / ₦1,999 monthly</span></div>
              <div><strong>Premium</strong><span>600 credits · ₦1,499 launch / ₦2,999 monthly</span></div>
            </div>
            <div className="profile-plan-controls"><label>Choose a monthly plan<select value={selectedPlan} onChange={(event) => setSelectedPlan(event.target.value as typeof selectedPlan)}><option value="BASIC">Basic</option><option value="STUDENT_PLUS">Student Plus</option><option value="PREMIUM">Premium</option></select></label><button className={buttonClass} disabled={proBusy} onClick={() => void upgradeToPro()}><Crown size={15} /> {proBusy ? "Opening checkout…" : "Continue to Paystack"}</button></div>
          </SectionCard>
        )}

        {tab === "account" && (
          <div className="profile-content-grid">
            <SectionCard icon={<MessageSquareText size={18} />} eyebrow="Study data" title="Clear chat history" description="Remove every saved Learn with AI chat and its attached notes, messages, and lesson content.">
              <p className="settings-data-note">Saved practice sets in My quizzes are kept.</p>
              <div className="profile-card-actions"><button type="button" className="settings-action-button settings-action-danger" disabled={clearingHistory} onClick={() => setClearHistoryOpen(true)}><Trash2 size={15} /> Clear all chat history</button></div>
            </SectionCard>
            <SectionCard icon={<LogOut size={18} />} eyebrow="This device" title="Sign out" description="End your RecappEdu session on this device. Your saved study data stays on your account.">
              <div className="profile-card-actions"><button type="button" className="settings-action-button" onClick={onLogout}><LogOut size={15} /> Sign out</button></div>
            </SectionCard>
            <SectionCard icon={<ShieldCheck size={18} />} eyebrow="Your information" title="Privacy and terms" description="Read how your account and study materials are handled.">
              <div className="profile-card-actions">
                <button type="button" className="settings-action-button settings-action-quiet" onClick={() => go("privacy")}>Privacy policy <ChevronRight size={15} /></button>
                <button type="button" className="settings-action-button settings-action-quiet" onClick={() => go("terms")}>Terms of use <ChevronRight size={15} /></button>
              </div>
            </SectionCard>
            <SectionCard icon={<Trash2 size={18} />} eyebrow="Irreversible" title="Delete account" description="This removes your profile and associated personal data.">
              <div className="profile-delete-row"><input className={inputClass} value={deleteConfirm} onChange={(event) => setDeleteConfirm(event.target.value)} placeholder='Type "delete" to confirm' aria-label='Type "delete" to enable account deletion' /><button type="button" className="settings-action-button settings-action-danger" disabled={deleting || deleteConfirm.trim().toLowerCase() !== "delete"} onClick={confirmDeletion}><Trash2 size={15} /> {deleting ? "Deleting…" : "Delete account"}</button></div>
            </SectionCard>
          </div>
        )}
      </div>
    </PageFrame>
    {courseToRemove && <ConfirmDialog
      title={`Remove ${courseToRemove.code}?`}
      description="This removes the course from your saved list. It does not delete shared course materials."
      confirmLabel="Remove course"
      busy={removingCourse}
      busyLabel="Removing…"
      onCancel={() => setCourseToRemove(null)}
      onConfirm={() => void removeCourse(courseToRemove.id)}
    />}
    {clearHistoryOpen && <ConfirmDialog
      title="Clear all chat history?"
      description="This permanently deletes all saved Learn with AI conversations, their messages, attached study material, and lesson content. You cannot undo this."
      confirmLabel="Clear chat history"
      busy={clearingHistory}
      busyLabel="Clearing…"
      onCancel={() => setClearHistoryOpen(false)}
      onConfirm={() => void clearChatHistory()}
    />}
    {deleteAccountOpen && <ConfirmDialog
      title="Delete your account?"
      description="Your RecappEdu account and associated personal data will be permanently deleted. This cannot be undone."
      confirmLabel="Delete account"
      busy={deleting}
      busyLabel="Deleting…"
      onCancel={() => setDeleteAccountOpen(false)}
      onConfirm={() => void performAccountDeletion()}
    />}
    </>
  );
}

type PlanName = "FREE" | "BASIC" | "STUDENT_PLUS" | "PREMIUM";

const PLAN_NAMES: Record<PlanName, string> = { FREE: "Free", BASIC: "Basic", STUDENT_PLUS: "Student Plus", PREMIUM: "Pro" };

/** Label a subscription by the plan the student actually bought, not just tier PREMIUM. */
function planLabel(plan: PlanName, tier: "FREE" | "PREMIUM", premiumUntil: string | null) {
  const until = premiumUntil ? new Date(premiumUntil) : null;
  if (!isPaidActive(plan, tier, premiumUntil)) return "Free";
  const name = plan === "FREE" ? "Pro" : PLAN_NAMES[plan];
  return until ? `${name} until ${until.toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : name;
}

function isPaidActive(plan: PlanName, tier: "FREE" | "PREMIUM", premiumUntil: string | null) {
  const until = premiumUntil ? new Date(premiumUntil).getTime() : null;
  if (plan !== "FREE" && until && until > Date.now()) return true;
  return tier === "PREMIUM" && (!until || until > Date.now());
}
