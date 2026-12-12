import { Fragment, useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, BookOpen, Calculator, Check, ChevronDown, Copy, FileText, Lightbulb, Paperclip, PanelLeftClose, PanelLeftOpen, PenLine, RotateCcw, Search } from "lucide-react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import "highlight.js/styles/github-dark.css";
import "katex/dist/katex.min.css";
import { askLearnTutor, errorMessage, getLearnChat, LearnStreamIncompleteError, listLearnChats, uploadFileProblem, uploadLearnDocument, type AiCreditQuota, type LearnChatMessage, type LearnMode, type LearnTutorInput, type SavedLearnChat } from "../lib/api";


function formatLearnChatTitle(title: string) {
  const cleanTitle = title
    .replace(/\.(pdf|docx)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleanTitle ? cleanTitle.charAt(0).toLocaleUpperCase() + cleanTitle.slice(1) : "Study session";
}

function looksLikePastedStudyMaterial(value: string) {
  const words = value.trim().split(/\s+/).filter(Boolean).length
  const paragraphs = value.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean).length
  return value.length > 500 || words > 80 || (words > 50 && paragraphs > 1)
}

function displayTutorText(content: string) {
  return content
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{2,}/g, "\n\n")
    .trim();
}

function renderTutorProse(content: string): ReactNode {
  return <div className="learn-answer-content">
    <ReactMarkdown
      remarkPlugins={[remarkMath]}
      rehypePlugins={[rehypeKatex, rehypeHighlight]}
      components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> }}
    >{displayTutorText(content)}</ReactMarkdown>
  </div>;
}

const LEARN_MODES: Array<{ id: Exclude<LearnMode, "theory">; label: string; Icon: typeof BookOpen; description: string }> = [
  { id: "tutor", label: "Tutor", Icon: BookOpen, description: "Understand topics and course material step by step." },
  { id: "math", label: "Math editor", Icon: Calculator, description: "Solve problems and write rendered LaTeX equations." },
  { id: "research", label: "Research", Icon: Search, description: "Search the web and include verified source links." },
  { id: "writing", label: "Writing help", Icon: PenLine, description: "Plan, draft, and improve academic writing." },
];

function TutorCodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const markdown = `\`\`\`${language}\n${code}\n\`\`\``;
  return <div className="learn-code-block">
    <div className="learn-code-header">
      <span>{language || "Code"}</span>
      <button type="button" onClick={() => void copyCode()} aria-label={copied ? "Code copied" : "Copy code"} title={copied ? "Copied" : "Copy code"}>
        {copied ? <Check size={16} /> : <Copy size={16} />}
        <span>{copied ? "Copied" : "Copy code"}</span>
      </button>
    </div>
    <ReactMarkdown
      rehypePlugins={[rehypeHighlight]}
      components={{ pre: ({ children }) => <pre>{children}</pre> }}
    >{markdown}</ReactMarkdown>
  </div>;
}

function renderTutorText(content: string): ReactNode {
  const fencePattern = /```([^\n]*)\n([\s\S]*?)(?:```|$)/g;
  const output: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = fencePattern.exec(content))) {
    if (match.index > cursor) output.push(<Fragment key={key++}>{renderTutorProse(content.slice(cursor, match.index))}</Fragment>);
    const language = match[1].trim().split(/\s+/)[0] ?? "";
    output.push(<TutorCodeBlock key={key++} language={language} code={match[2].replace(/\n$/, "")} />);
    cursor = fencePattern.lastIndex;
  }
  if (cursor < content.length) output.push(<Fragment key={key++}>{renderTutorProse(content.slice(cursor))}</Fragment>);
  return output.length ? <div className="learn-answer-content">{output}</div> : renderTutorProse(content);
}

export function LearnWithAI({ theoryMode = false }: { theoryMode?: boolean }) {
  const [mode, setMode] = useState<LearnMode>(theoryMode ? "theory" : "tutor");
  const [topicInput, setTopicInput] = useState("");
  const [activeTopic, setActiveTopic] = useState("");
  const [fileTitle, setFileTitle] = useState("");
  const [attachment, setAttachment] = useState<{ title: string; ready?: boolean } | null>(null);
  const [documentText, setDocumentText] = useState("");
  const [messages, setMessages] = useState<LearnChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [quota, setQuota] = useState<AiCreditQuota | null>(null);
  const [chatId, setChatId] = useState<string | undefined>();
  const [savedChats, setSavedChats] = useState<SavedLearnChat[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(true);
  const [retryTurn, setRetryTurn] = useState<{ input: LearnTutorInput; assistantIndex: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const composerInput = useRef<HTMLTextAreaElement>(null);
  const uploadRequestId = useRef(0);

  const activeMode = theoryMode ? "theory" : mode;
  const sessionTitle = attachment?.title || fileTitle || activeTopic;
  const isTopicSession = Boolean(activeTopic && !attachment && !fileTitle);

  async function runTutorRequest(input: LearnTutorInput, assistantIndex: number): Promise<boolean> {
    const requestInput = { ...input, turnId: input.turnId ?? crypto.randomUUID() };
    try {
      const result = await askLearnTutor(requestInput, (chunk) => setMessages((current) => current.map((message, index) =>
        index === assistantIndex ? { ...message, content: message.content + chunk, incomplete: false } : message
      )));
      setChatId(result.chatId);
      setQuota(result.quota);
      setRetryTurn(null);
      setMessages((current) => current.map((message, index) => index === assistantIndex ? { ...message, incomplete: false } : message));
      void listLearnChats().then(({ chats }) => setSavedChats(chats)).catch(() => undefined);
      return true;
    } catch (reason) {
      if (!(reason instanceof LearnStreamIncompleteError)) throw reason;
      const retryInput = { ...requestInput, chatId: reason.chatId ?? requestInput.chatId };
      setRetryTurn({ input: retryInput, assistantIndex });
      if (retryInput.chatId) setChatId(retryInput.chatId);
      setMessages((current) => current.map((message, index) => index === assistantIndex ? { ...message, incomplete: true } : message));
      setError(reason.message);
      return false;
    }
  }

  async function retryIncompleteAnswer() {
    if (!retryTurn || busy) return;
    const retry = retryTurn;
    setBusy(true);
    setError("");
    setMessages((current) => current.map((message, index) =>
      index === retry.assistantIndex ? { ...message, content: "", incomplete: false } : message
    ));
    try {
      await runTutorRequest(retry.input, retry.assistantIndex);
    } catch (reason) {
      setMessages((current) => current.map((message, index) => index === retry.assistantIndex ? { ...message, incomplete: true } : message));
      setError(errorMessage(reason, "The tutor could not retry that answer. Please try again."));
    } finally { setBusy(false); }
  }

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  useEffect(() => {
    let active = true;
    listLearnChats()
      .then(({ chats }) => {
        if (active) setSavedChats(chats);
      })
      .catch((reason) => {
        if (active) setHistoryError(errorMessage(reason, "Study history could not be loaded."));
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function openSavedChat(id: string) {
    uploadRequestId.current += 1;
    setUploading(false);
    setAttachment(null);
    setError("");
    setBusy(true);
    try {
      const { chat } = await getLearnChat(id);
      setChatId(chat.id);
      setFileTitle(chat.documentName ?? "");
      setActiveTopic(chat.topic ?? "");
      setDocumentText(chat.documentText ?? "");
      setMessages(chat.messages);
      setRetryTurn(null);
      setMode(theoryMode ? "theory" : [...chat.messages].reverse().find((message) => message.role === "user" && message.mode)?.mode ?? "tutor");
      setQuota(null);
    } catch (reason) { setError(errorMessage(reason, "We could not open that chat. Please try again.")); }
    finally { setBusy(false); }
  }

  function startNewChat() {
    uploadRequestId.current += 1;
    setUploading(false);
    setChatId(undefined);
    setFileTitle(""); setActiveTopic(""); setTopicInput(""); setDocumentText("");
    setAttachment(null);
    setMessages([]); setQuestion(""); setError("");
    setRetryTurn(null);
  }

  async function chooseFile(file?: File) {
    if (!file) return;
    setError("");
    const issue = uploadFileProblem(file);
    if (issue) { setError(issue); return; }
    if (!/\.(pdf|docx)$/i.test(file.name)) { setError("Learn with AI supports PDF and DOCX files."); return; }
    const requestId = ++uploadRequestId.current;
    setAttachment({ title: file.name });
    setUploading(true);
    try {
      const result = await uploadLearnDocument(file, chatId);
      if (requestId !== uploadRequestId.current) return;
      setAttachment({ title: result.title, ready: true });
      setChatId(result.chatId);
      setFileTitle(result.title);
      setQuestion("");
      const assistantIndex = messages.length + 1;
      setMessages((current) => [...current,
        { role: "user", content: "Show me what this document covers.", mode: activeMode, attachmentName: result.title },
        { role: "assistant", content: "" },
      ]);
      setBusy(true);
      try {
        const completed = await runTutorRequest({
          documentName: result.title,
          attachmentName: result.title,
          question: "Orient me to this document: explain what it is about, map its main topics, give me the central takeaway, and suggest useful ways to study it. Keep this introduction short; we will work through the sections after that.",
          history: [],
          chatId: result.chatId,
          mode: activeMode,
        }, assistantIndex);
        if (completed) setAttachment(null);
      } catch (reason) {
        setMessages((current) => current.slice(0, -2));
        setError(errorMessage(reason, "We read your document, but could not start the lesson. Ask a question to try again."));
      } finally {
        if (requestId === uploadRequestId.current) setBusy(false);
      }
    } catch (reason) {
      if (requestId === uploadRequestId.current) { setAttachment(null); setError(errorMessage(reason, "We could not read this document. Try another file.")); }
    } finally {
      if (requestId === uploadRequestId.current) setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function startTopicSession(event: FormEvent | KeyboardEvent<HTMLTextAreaElement>) {
    event.preventDefault();
    const topic = topicInput.trim();
    if (topic.length < 2) { setError("Enter a topic with at least two characters."); return; }
    if (looksLikePastedStudyMaterial(topic)) {
      if (topic.length > 200_000) { setError("That pasted material is too long for one study session. Split it into smaller sections and paste them one at a time."); return; }
      setError("");
      setChatId(undefined);
      setActiveTopic("");
      setFileTitle("Pasted study material");
      setDocumentText("");
      const assistantIndex = 1;
      setMessages([
        { role: "user", content: "Show me what this material covers.", mode: activeMode },
        { role: "assistant", content: "" },
      ]);
      setTopicInput("");
      setBusy(true);
      try {
        await runTutorRequest({
          documentText: topic,
          documentName: "Pasted study material",
          question: "Orient me to this material: explain what it is about, map its main topics, give me the central takeaway, and suggest useful ways to study it. Keep this introduction short; we will work through the sections after that.",
          history: [],
          mode: activeMode,
        }, assistantIndex);
      } catch (reason) {
        setMessages([]);
        setFileTitle("");
        setError(errorMessage(reason, "We could not start a lesson from that material. Please try again."));
      } finally { setBusy(false); }
      return;
    }
    setError("");
    setChatId(undefined);
    setActiveTopic(topic);
    setFileTitle("");
    setDocumentText("");
    // Keep the student's exact intent visible in the conversation. The server
    // receives the same text and decides how to respond safely.
    setMessages([{ role: "user", content: topic, mode: activeMode }]);
    setTopicInput("");
    setBusy(true);
    try {
      setMessages((current) => [...current, { role: "assistant", content: "" }]);
      await runTutorRequest({
        topic: topic.length <= 200 ? topic : undefined,
        question: theoryMode
          ? `Start a theory quiz on “${topic}”. Act as an interactive examiner: ask one open-ended question at a time and wait for my answer. Do not reveal the answer before I respond. After each response, assess it, explain any gaps briefly, then ask the next question.`
          : topic,
        history: [],
        mode: activeMode,
      }, 1);
    } catch (reason) {
      setMessages([]);
      setError(errorMessage(reason, "Your tutor could not start this lesson. Please try again."));
    } finally { setBusy(false); }
  }

  async function sendQuestion(event?: FormEvent, suggestion?: string) {
    event?.preventDefault();
    const asked = (suggestion ?? question).trim();
    if (!asked || (!attachment?.ready && !documentText && !activeTopic && !(chatId && fileTitle)) || uploading || busy) return;
    // Keep every turn within the backend's request validation limit. Tutor
    // replies can be longer than that after streaming a full explanation.
    const history = messages.slice(-20).map((message) => ({ ...message, content: message.content.slice(0, 2000) }));
    setQuestion(""); setError(""); setBusy(true);
    const assistantIndex = messages.length + 1;
    setMessages((current) => [...current, { role: "user", content: asked, mode: activeMode, ...(attachment?.ready ? { attachmentName: attachment.title } : {}) }]);
    try {
      setMessages((current) => [...current, { role: "assistant", content: "" }]);
      const tutorQuestion = theoryMode
        ? `${asked}\n\nContinue in theory examiner mode: assess my answer to the previous open-ended question, briefly explain what is correct or missing, then ask exactly one next question. If this is my first answer, ask one question based on the topic or attached material. Do not give away the answer before I respond.`
        : asked;
      const completed = await runTutorRequest({
        documentText: documentText || undefined,
        documentName: attachment?.title ?? (fileTitle || undefined),
        topic: activeTopic || undefined,
        question: tutorQuestion,
        history,
        chatId,
        mode: activeMode,
      }, assistantIndex);
      if (completed && attachment?.ready) setAttachment(null);
    } catch (reason) {
      setMessages((current) => current.filter((_, index) => index !== assistantIndex && index !== assistantIndex - 1));
      setQuestion(asked);
      setError(errorMessage(reason, "Your tutor could not answer just now. Please try again."));
    } finally { setBusy(false); }
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault(); setDragging(false); void chooseFile(event.dataTransfer.files[0]);
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (sessionTitle) void sendQuestion();
      else void startTopicSession(event);
    }
  }

  function resetSession() {
    startNewChat();
  }

  function insertMathTemplate() {
    const value = sessionTitle ? question : topicInput;
    const start = composerInput.current?.selectionStart ?? value.length;
    const template = "$$\n\n$$";
    const next = `${value.slice(0, start)}${template}${value.slice(start)}`;
    if (sessionTitle) setQuestion(next);
    else setTopicInput(next);
    requestAnimationFrame(() => {
      composerInput.current?.focus();
      composerInput.current?.setSelectionRange(start + 3, start + 3);
    });
  }

  return (
    <main
      className={`learn-chat-page flex h-[calc(100dvh-64px)] min-h-0 justify-start gap-10 overflow-hidden px-[clamp(10px,2vw,20px)] max-480:h-[calc(100dvh-60px)] ${dragging ? "bg-pale" : "bg-wash"}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <aside className={`learn-history sticky top-64 flex h-[calc(100dvh-64px)] shrink-0 self-start flex-col border-r border-line py-16 transition-[width] duration-200 max-480:top-60 max-480:h-[calc(100dvh-60px)] max-760:hidden ${historyOpen ? "w-[220px]" : "w-[42px] items-center"}`} aria-label="Study history">
        {historyOpen ? <>
        <div className="mb-18 flex items-center gap-6">
          <button className="learn-history-new flex min-h-38 min-w-0 flex-1 items-center justify-center gap-7 rounded-10 border border-line bg-white px-8 text-12 font-semibold text-ink hover:border-brand hover:text-brand" onClick={startNewChat}><RotateCcw size={14} /> New chat</button>
          <button className="learn-history-toggle" type="button" aria-label="Close study history" title="Close study history" aria-expanded="true" onClick={() => setHistoryOpen(false)}><PanelLeftClose size={18} strokeWidth={2.1} /></button>
        </div>
        <div className="learn-history-heading mb-10 flex items-center justify-between px-5">
          <div><h2 className="m-0 text-13 font-bold tracking-[-.02em] text-ink">Study history</h2><p className="mb-0 mt-3 text-10 text-muted">Pick up where you left off</p></div>
          <span className="learn-history-count">{historyLoading ? "…" : savedChats.length}</span>
        </div>
        <nav className="learn-history-list flex min-h-0 flex-col gap-5 overflow-y-auto" aria-label="Recent study chats">
          {historyLoading && <div className="learn-history-loading" role="status" aria-label="Loading study history">
            {[0, 1, 2].map((item) => <div className="learn-history-skeleton" key={item} aria-hidden="true">
              <span className="app-loading-skeleton" />
              <span className="app-loading-skeleton" />
            </div>)}
          </div>}
          {historyError && <p className="learn-history-empty" role="alert">{historyError}</p>}
          {savedChats.map((chat) => <button key={chat.id} aria-current={chat.id === chatId ? "page" : undefined} onClick={() => void openSavedChat(chat.id)} className={`learn-history-item text-left transition-colors ${chat.id === chatId ? "is-active" : ""}`}>
            <span className="learn-history-item-title block truncate">{formatLearnChatTitle(chat.title)}</span>
            <span className="learn-history-item-preview mt-4 block truncate">{chat.preview || "No messages yet"}</span>
          </button>)}
          {!historyLoading && !historyError && !savedChats.length && <p className="learn-history-empty">Your study chats will appear here.</p>}
        </nav>
        </> : <button className="learn-history-toggle" type="button" aria-label="Open study history" title="Open study history" aria-expanded="false" onClick={() => setHistoryOpen(true)}><PanelLeftOpen size={18} strokeWidth={2.1} /></button>}
      </aside>
      <section className="flex h-full w-full min-h-0 max-w-none min-w-0 flex-1 flex-col overflow-hidden px-[clamp(10px,2vw,18px)]">
        {sessionTitle && <div className="learn-session-context">
        <div className="flex min-w-0 items-center gap-9">
            <span className="grid size-30 shrink-0 place-items-center rounded-9 bg-pale text-brand">{isTopicSession ? <Lightbulb size={15} /> : <FileText size={15} />}</span>
            <div className="min-w-0"><strong className="block truncate text-13 text-ink">{sessionTitle}</strong><small className="block truncate text-11 text-muted">Private study session</small></div>
          </div>
          <div className="flex shrink-0 items-center gap-8">{quota && <span className="rounded-full bg-pale px-10 py-7 text-12 font-semibold text-brand">{quota.remaining} credits</span>}<button className="inline-flex min-h-40 shrink-0 items-center gap-6 rounded-9 border border-line bg-white px-10 py-8 text-12 font-semibold text-muted hover:border-brand hover:text-brand" onClick={resetSession}><RotateCcw size={14} /> New chat</button></div>
        </div>}
        <details className="learn-history-mobile mb-8 rounded-10 border border-line bg-white px-11 py-8 md:hidden">
          <summary className="learn-history-mobile-trigger cursor-pointer text-12 font-semibold text-ink">
            <span>Study history</span>
            <span className="learn-history-mobile-meta">{historyLoading ? "Loading" : `${savedChats.length} chats`} <ChevronDown size={15} aria-hidden="true" /></span>
          </summary>
          <div className="mt-8 flex max-h-180 flex-col gap-4 overflow-y-auto">
            <button className="rounded-8 px-8 py-7 text-left text-11 font-semibold text-brand hover:bg-pale" onClick={startNewChat}>＋ New chat</button>
            {historyLoading && <div className="learn-history-loading" role="status" aria-label="Loading study history">
              {[0, 1, 2].map((item) => <div className="learn-history-skeleton" key={item} aria-hidden="true">
                <span className="app-loading-skeleton" />
                <span className="app-loading-skeleton" />
              </div>)}
            </div>}
            {historyError && <p className="learn-history-empty" role="alert">{historyError}</p>}
            {!historyLoading && !historyError && !savedChats.length && <p className="learn-history-empty">Your study chats will appear here.</p>}
            {!historyLoading && savedChats.map((chat) => <button key={chat.id} onClick={() => void openSavedChat(chat.id)} className="rounded-8 border-2 border-line px-8 py-7 text-left hover:border-brand hover:bg-pale">
              <span className="block truncate text-11 font-semibold text-ink">{formatLearnChatTitle(chat.title)}</span>
              <span className="block truncate text-10 text-muted">{chat.preview}</span>
            </button>)}
          </div>
        </details>
        <div className={`learn-chat-transcript min-h-0 flex-1 overflow-y-auto overscroll-contain py-[clamp(28px,8vh,80px)] ${messages.length ? "content-start" : "grid place-items-center"}`} aria-live="polite">
          {!sessionTitle ? (
            <div className="w-full max-w-[610px] text-center">
              <span className="mx-auto mb-18 grid size-56 place-items-center rounded-18 border border-line bg-white text-brand shadow-card"><Lightbulb size={25} /></span>
              <h1 className="m-0 text-[clamp(26px,5vw,38px)] font-bold tracking-[-.04em] text-ink">{theoryMode ? "Start a theory quiz" : activeMode === "math" ? "Work through a maths problem" : activeMode === "research" ? "Research a question" : activeMode === "writing" ? "Get help with your writing" : "What would you like to learn?"}</h1>
              <p className="mx-auto mt-10 max-w-480 text-16 leading-170 text-muted">{theoryMode ? "Choose a topic or attach your notes. Your AI examiner will ask one open-ended question at a time, review your answers, and help you improve." : activeMode === "math" ? "Ask for a worked solution or enter an expression. Equations are rendered in readable mathematical notation." : activeMode === "research" ? "Ask a research question for a web-grounded answer with links to the sources used." : activeMode === "writing" ? "Bring an idea, outline, paragraph, or draft to plan and improve." : "Ask anything or attach a PDF or DOCX. Your tutor will start with a clear overview, then guide you through the document section by section."}</p>
              <button className="mt-14 inline-flex min-h-40 items-center gap-7 text-13 font-semibold text-brand hover:underline" type="button" disabled={uploading} onClick={() => fileInput.current?.click()}><Paperclip size={16} /> {uploading ? "Reading your document..." : "Attach a PDF or DOCX"}</button>
            </div>
          ) : (
            <div className="w-full space-y-14">
              {messages.map((message, index) => ({ message, index })).filter(({ message }) => !(busy && message.role === "assistant" && !message.content)).map(({ message, index }) => (
                <article key={`${index}-${message.role}`} className={`flex items-start gap-10 ${message.role === "user" ? "justify-end" : ""}`}>
                  {message.role === "assistant" && <span className="grid size-30 shrink-0 place-items-center rounded-10 bg-pale text-brand"><BookOpen size={14} /></span>}
                  <div className={`flex max-w-[min(680px,94%)] max-760:max-w-[96%] flex-col gap-7 ${message.role === "user" ? "items-end" : "items-start"}`}>
                    {message.role === "user" && message.attachmentName && <div className="flex w-[min(220px,78vw)] items-start gap-9 rounded-12 border border-line bg-white px-12 py-10 text-left text-12 text-ink shadow-sm"><FileText size={16} className="mt-1 shrink-0 text-brand" /><span className="min-w-0 flex-1"><strong className="block break-words font-semibold">{message.attachmentName}</strong><small className="mt-2 block text-11 text-muted">{message.attachmentName.split(".").pop()?.toUpperCase() ?? "FILE"}</small></span></div>}
                    <div className={`learn-chat-message whitespace-pre-line break-words ${message.role === "user" ? "rounded-14 bg-brand px-14 py-10 text-white" : "pt-5 text-ink"}`}>
                      {message.role === "assistant" || message.mode === "math" ? renderTutorText(message.content) : message.content}
                    </div>
                    {message.role === "assistant" && message.incomplete && retryTurn?.assistantIndex === index && <button
                      type="button"
                      onClick={() => void retryIncompleteAnswer()}
                      disabled={busy}
                      className="inline-flex min-h-34 items-center gap-6 rounded-9 border border-line bg-white px-10 py-6 text-12 font-semibold text-brand hover:border-brand disabled:opacity-50"
                    ><RotateCcw size={14} /> Retry answer</button>}
                  </div>
                </article>
              ))}
              {busy && <p className="learn-thinking m-0 flex items-center gap-9 pt-5 text-16 text-muted" role="status" aria-live="polite"><span className="learn-thinking-dots" aria-hidden="true"><i /><i /><i /></span><span>Thinking</span></p>}
              <div ref={bottom} />
            </div>
          )}
        </div>

        {error && <p className="m-0 pb-9 text-14 text-danger">{error}</p>}

        {!theoryMode && <div className="mb-8 flex flex-wrap items-center gap-6" role="group" aria-label="Choose assistant mode">
          {LEARN_MODES.map(({ id, label, Icon }) => <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            onClick={() => setMode(id)}
            disabled={Boolean(retryTurn)}
            className={`inline-flex min-h-34 items-center gap-6 rounded-full border px-11 py-6 text-12 font-semibold transition-colors ${mode === id ? "border-brand bg-pale text-brand" : "border-line bg-white text-muted hover:border-brand hover:text-brand"} disabled:opacity-50`}
          ><Icon size={14} />{label}</button>)}
          <span className="ml-3 text-11 text-muted">{LEARN_MODES.find((item) => item.id === mode)?.description}</span>
        </div>}
        {!theoryMode && activeMode === "math" && <div className="mb-6 flex items-center justify-between gap-8 text-11 text-muted">
          <span>Use $...$ inline or $$...$$ for a display equation.</span>
          <button type="button" onClick={insertMathTemplate} disabled={Boolean(retryTurn)} className="shrink-0 rounded-7 border border-line bg-white px-8 py-5 font-semibold text-brand hover:border-brand disabled:opacity-50" aria-label="Insert a display equation">Insert equation</button>
        </div>}
        <form className="learn-chat-composer sticky bottom-0 mb-8 grid grid-cols-[auto_1fr_auto] items-end gap-8 rounded-15 border border-line bg-white px-12 py-10 shadow-card focus-within:border-outline focus-within:shadow-focus" onSubmit={(event) => sessionTitle ? void sendQuestion(event) : void startTopicSession(event)}>
          {attachment && <div className="col-span-3 flex min-w-0 items-center gap-9 rounded-9 bg-pale px-12 py-10 text-13 text-ink" role="status"><FileText size={17} className="shrink-0 text-brand" /><span className="min-w-0 flex-1 truncate">{attachment.title}</span><span className="shrink-0 text-12 text-muted">{uploading ? "Uploading…" : attachment.ready ? "Ready" : "Preparing…"}</span></div>}
          <button className="grid size-40 max-760:size-44 place-items-center rounded-10 text-muted hover:bg-pale hover:text-brand" type="button" aria-label="Attach a document" disabled={uploading || Boolean(attachment)} onClick={() => fileInput.current?.click()}><Paperclip size={19} /></button>
          <textarea ref={composerInput} className="learn-chat-input max-h-140 min-h-40 resize-none border-0 bg-transparent py-8 text-16 leading-150 text-ink outline-0 placeholder:text-muted" rows={1} value={sessionTitle ? question : topicInput} onChange={(event) => sessionTitle ? setQuestion(event.target.value) : setTopicInput(event.target.value)} onKeyDown={onComposerKeyDown} placeholder={sessionTitle ? (activeMode === "math" ? "Ask about a problem or enter an expression..." : isTopicSession ? `${theoryMode ? "Answer or ask about" : "Ask about"} ${activeTopic}...` : "Ask a question about your document...") : (theoryMode ? "Enter a topic to be quizzed on..." : activeMode === "math" ? "Ask a question, enter a problem, or write an equation..." : activeMode === "research" ? "What would you like to research?" : activeMode === "writing" ? "What are you writing or working on?" : "Ask a question or enter a topic...")} disabled={busy || Boolean(retryTurn)} aria-label={sessionTitle ? "Ask your AI tutor" : theoryMode ? "Topic to quiz" : "Ask your first question"} aria-keyshortcuts="Enter" />
          <button className="grid size-40 max-760:size-44 place-items-center rounded-10 bg-brand text-white disabled:cursor-not-allowed disabled:opacity-40" type="submit" aria-label={sessionTitle ? "Send question" : "Start learning"} disabled={sessionTitle ? (!question.trim() || busy || Boolean(retryTurn) || uploading || (!attachment?.ready && !documentText && !activeTopic && !(chatId && fileTitle))) : topicInput.trim().length < 2 || Boolean(retryTurn) || busy}><ArrowUp size={19} /></button>
        </form>
        <p className="mb-14 text-center text-12 text-muted">AI can make mistakes. Check important details against your original material.</p>
        <input ref={fileInput} className="hidden" type="file" accept="application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx" onChange={(event) => void chooseFile(event.target.files?.[0])} />
      </section>
    </main>
  );
}
