import { Fragment, useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, BookOpen, Calculator, Check, ChevronDown, ClipboardCheck, Clock3, Copy, FileText, Lightbulb, Paperclip, PanelLeftClose, PanelLeftOpen, PenLine, RotateCcw, Search } from "lucide-react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import "highlight.js/styles/github-dark.css";
import "katex/dist/katex.min.css";
import { askLearnTutor, errorMessage, generateStudySetFromText, getLearnChat, LearnStreamIncompleteError, listLearnChats, uploadFileProblem, uploadLearnDocument, type AiCreditQuota, type GeneratedSet, type LearnChatMessage, type LearnMode, type LearnSource, type LearnTutorInput, type SavedLearnChat } from "../lib/api";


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

function tutorHistory(messages: LearnChatMessage[]) {
  return messages.slice(-20).map((message) => {
    const entry = { ...message, content: message.content.slice(0, 2000) };
    delete entry.quizSet;
    return entry;
  });
}

function renderTutorProse(content: string, trustedSources?: LearnSource[]): ReactNode {
  const trustedUrls = trustedSources ? new Set(trustedSources.map((source) => source.url)) : null;
  return <div className="learn-answer-content">
    <ReactMarkdown
      remarkPlugins={[remarkMath]}
      rehypePlugins={[rehypeKatex, rehypeHighlight]}
      components={{ a: ({ href, children }) => {
        if (!href || (trustedUrls && !trustedUrls.has(href))) return <>{children}</>;
        return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
      } }}
    >{displayTutorText(content)}</ReactMarkdown>
  </div>;
}

const LEARN_MODES: Array<{ id: Exclude<LearnMode, "theory">; label: string; Icon: typeof BookOpen; description: string }> = [
  { id: "tutor", label: "Tutor", Icon: BookOpen, description: "Understand topics and course material step by step." },
  { id: "math", label: "Math editor", Icon: Calculator, description: "Solve problems and write rendered LaTeX equations." },
  { id: "research", label: "Research", Icon: Search, description: "Search the web for real sources and separate verified findings from uncertainty." },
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

function renderTutorText(content: string, trustedSources?: LearnSource[]): ReactNode {
  const fencePattern = /```([^\n]*)\n([\s\S]*?)(?:```|$)/g;
  const output: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = fencePattern.exec(content))) {
    if (match.index > cursor) output.push(<Fragment key={key++}>{renderTutorProse(content.slice(cursor, match.index), trustedSources)}</Fragment>);
    const language = match[1].trim().split(/\s+/)[0] ?? "";
    output.push(<TutorCodeBlock key={key++} language={language} code={match[2].replace(/\n$/, "")} />);
    cursor = fencePattern.lastIndex;
  }
  if (cursor < content.length) output.push(<Fragment key={key++}>{renderTutorProse(content.slice(cursor), trustedSources)}</Fragment>);
  return output.length ? <div className="learn-answer-content">{output}</div> : renderTutorProse(content, trustedSources);
}

function QuizQuestion({ item, index, total, seconds, onChoose, onNext }: {
  item: GeneratedSet["items"][number]["question"];
  index: number;
  total: number;
  seconds: number;
  onChoose: (option: string) => void;
  onNext: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState(seconds);
  const options = Array.isArray(item.metadata?.options) ? item.metadata.options : [];
  const revealed = selected !== null || timeLeft === 0;

  useEffect(() => {
    if (revealed) return;
    const timer = window.setInterval(() => setTimeLeft((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [revealed]);

  function choose(option: string) {
    if (revealed) return;
    setSelected(option);
    onChoose(option);
  }

  return <>
    <div className="mb-8 mt-14 flex items-center justify-between gap-8 text-11 font-semibold text-muted">
      <span>Question {index + 1} of {total}</span>
      <span className="inline-flex items-center gap-5" role="timer"><Clock3 size={13} />{timeLeft}s</span>
    </div>
    <h3 className="mb-10 mt-0 text-14 font-bold leading-150 text-ink">{item.prompt}</h3>
    <div className="grid gap-7">
      {options.map((answer: string, optionIndex: number) => {
        const state = !revealed
          ? selected === answer ? "selected" : ""
          : answer === item.answer ? "correct" : selected === answer ? "wrong" : "";
        return <button
          type="button"
          key={`${optionIndex}-${answer}`}
          className={`quiz-answer flex min-h-40 w-full items-center gap-9 rounded-10 border border-line bg-white px-10 py-8 text-left text-12 text-ink transition-colors hover:border-outline disabled:cursor-default ${state === "selected" ? "quiz-answer-selected" : state === "correct" ? "quiz-answer-correct" : state === "wrong" ? "quiz-answer-wrong" : ""} [&>span]:grid [&>span]:size-24 [&>span]:shrink-0 [&>span]:place-items-center [&>span]:rounded-7 [&>span]:bg-pale [&>span]:text-10 [&>span]:font-bold [&>span]:text-brand`}
          onClick={() => choose(answer)}
          disabled={revealed}
        ><span>{String.fromCharCode(65 + optionIndex)}</span>{answer}</button>;
      })}
    </div>
    {revealed && item.explanation && <div className="quiz-explanation mt-9 rounded-10 border px-10 py-8 text-12 leading-150 text-ink"><strong>Why this is correct</strong><p>{item.explanation}</p></div>}
    <div className="mt-10 flex items-center justify-between gap-8">
      <button type="button" className="border-0 bg-transparent text-11 font-semibold text-muted hover:text-brand" onClick={onNext}>Skip question</button>
      <button type="button" className="inline-flex min-h-34 items-center gap-6 rounded-8 bg-brand px-11 text-11 font-semibold text-white hover:opacity-90" onClick={onNext} disabled={!revealed}>
        {index === total - 1 ? "Finish quiz" : "Next question"}
      </button>
    </div>
  </>;
}

function QuizArtifact({ set, onComplete }: { set: GeneratedSet; onComplete: (set: GeneratedSet, score: number, total: number) => void }) {
  const [started, setStarted] = useState(false);
  const [finished, setFinished] = useState(false);
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, string | null>>({});
  const completionCalled = useRef(false);
  const total = set.items.length;
  const seconds = set.timePerQuestion ?? 30;
  const item = set.items[index]?.question;

  function next() {
    if (index < total - 1) {
      setIndex((current) => current + 1);
      return;
    }
    if (completionCalled.current) return;
    completionCalled.current = true;
    const score = set.items.filter((entry, itemIndex) => selectedAnswers[itemIndex] === entry.question.answer).length;
    setFinished(true);
    onComplete(set, score, total);
  }

  function retake() {
    completionCalled.current = false;
    setAttempt((current) => current + 1);
    setIndex(0);
    setSelectedAnswers({});
    setFinished(false);
    setStarted(true);
  }

  return <section className="learn-quiz-artifact" aria-label="Interactive quiz">
    <div className="flex items-start gap-10">
      <span className="grid size-34 shrink-0 place-items-center rounded-10 bg-pale text-brand"><ClipboardCheck size={17} /></span>
      <div className="min-w-0 flex-1">
        <strong className="block break-words text-13 text-ink">{set.title}</strong>
        <p className="mb-12 mt-5 text-12 text-muted">{set.items.length} questions · {set.timePerQuestion ?? 30} seconds per question</p>
        {!started && <button type="button" className="inline-flex min-h-36 items-center gap-7 rounded-9 bg-brand px-12 text-12 font-semibold text-white hover:opacity-90" onClick={() => setStarted(true)} disabled={!total}>
          <ClipboardCheck size={14} /> Start quiz here
        </button>}
        {started && !finished && item && <QuizQuestion
          key={`${attempt}-${index}`}
          item={item}
          index={index}
          total={total}
          seconds={seconds}
          onChoose={(option) => setSelectedAnswers((current) => ({ ...current, [index]: option }))}
          onNext={next}
        />}
        {finished && <div className="mt-10 rounded-10 bg-pale px-12 py-10" role="status">
          <strong className="block text-13 text-ink">Quiz complete</strong>
          <p className="mb-9 mt-4 text-12 text-muted">You scored {set.items.filter((entry, itemIndex) => selectedAnswers[itemIndex] === entry.question.answer).length} out of {total}.</p>
          <button type="button" className="text-12 font-semibold text-brand hover:underline" onClick={retake}>Retake quiz</button>
        </div>}
      </div>
    </div>
  </section>;
}

export function LearnWithAI({ theoryMode = false, onQuizComplete }: { theoryMode?: boolean; onQuizComplete: (set: GeneratedSet, score: number, total: number) => void }) {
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
  const [quizSetupOpen, setQuizSetupOpen] = useState(false);
  const [quizLength, setQuizLength] = useState("10");
  const [quizTime, setQuizTime] = useState<30 | 60>(30);
  const [quizBusy, setQuizBusy] = useState(false);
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
      const result = await askLearnTutor(
        requestInput,
        (chunk) => setMessages((current) => current.map((message, index) =>
          index === assistantIndex ? { ...message, content: message.content + chunk, mode: requestInput.mode ?? activeMode, incomplete: false } : message
        )),
        (sources) => setMessages((current) => current.map((message, index) =>
          index === assistantIndex ? { ...message, sources } : message
        )),
      );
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
      index === retry.assistantIndex ? { ...message, content: "", sources: [], incomplete: false } : message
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
      setQuizSetupOpen(false);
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
    setQuizSetupOpen(false);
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
          initialMessage: "Show me what this document covers.",
          chatTitle: result.title,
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
        { role: "user", content: topic, mode: activeMode },
        { role: "assistant", content: "" },
      ]);
      setTopicInput("");
      setBusy(true);
      try {
        await runTutorRequest({
          documentText: topic,
          documentName: "Pasted study material",
          question: "Orient me to this material: explain what it is about, map its main topics, give me the central takeaway, and suggest useful ways to study it. Keep this introduction short; we will work through the sections after that.",
          initialMessage: topic,
          chatTitle: topic,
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
        initialMessage: topic,
        chatTitle: topic,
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
    const history = tutorHistory(messages);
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

  async function createQuiz() {
    const length = Number(quizLength);
    if (busy || uploading || retryTurn) return;
    if (!Number.isInteger(length) || length < 1 || length > 60) {
      setError("Choose between 1 and 60 questions.");
      return;
    }

    const pendingText = sessionTitle ? question : topicInput;
    const sourceText = [
      documentText,
      activeTopic ? `Study topic: ${activeTopic}` : "",
      ...messages.map((message) => `${message.role === "user" ? "STUDENT" : "TUTOR"}: ${message.content}`),
      pendingText ? `STUDENT: ${pendingText}` : "",
    ].filter(Boolean).join("\n\n");
    if (!chatId && sourceText.trim().length < 80) {
      setError("Discuss the topic with your tutor or add more study notes before creating a quiz.");
      return;
    }

    const requestText = `Create a ${length}-question multiple-choice quiz from this chat, with ${quizTime} seconds per question.`;
    const history = tutorHistory(messages);
    setError("");
    setQuizSetupOpen(false);
    setBusy(true);
    setQuizBusy(true);
    try {
      let set: GeneratedSet;
      try {
        set = await generateStudySetFromText({
          ...(chatId ? { chatId } : { documentText: sourceText.slice(0, 60_000) }),
          title: sessionTitle || undefined,
          type: "QUIZ",
          length,
          timePerQuestion: quizTime,
        });
      } catch (reason) {
        setError(errorMessage(reason, "We could not create that quiz. Please try again."));
        return;
      }
      if (!sessionTitle) {
        const title = looksLikePastedStudyMaterial(pendingText) ? "Pasted study material" : pendingText.slice(0, 120) || set.title;
        if (looksLikePastedStudyMaterial(pendingText)) setFileTitle(title);
        else setActiveTopic(title);
      }
      const assistantIndex = messages.length + 1;
      setMessages((current) => [...current,
        { role: "user", content: requestText, mode: activeMode },
        { role: "assistant", content: "", quizSet: set },
      ]);
      setQuizBusy(false);
      try {
        await runTutorRequest({
          ...(!chatId && sourceText ? { documentText: sourceText.slice(0, 60_000) } : {}),
          documentName: fileTitle || undefined,
          topic: activeTopic || (!chatId && !fileTitle ? pendingText.slice(0, 200) : undefined),
          question: requestText,
          history,
          chatId,
          quizSetId: set.id,
          mode: activeMode,
        }, assistantIndex);
      } catch (reason) {
        setError(errorMessage(reason, "Quiz created, but it could not be attached to this chat. It is still available in My quizzes."));
      }
    } finally {
      setQuizBusy(false);
      setBusy(false);
    }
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
            <div className="min-w-0 flex-1">
              <div className="learn-session-title-row">
                <strong className="block min-w-0 flex-1 truncate text-13 text-ink">{sessionTitle}</strong>
                {activeMode === "research" && <span className="learn-research-badge" title="Search-grounded research with verified source links"><Search size={11} /> Research · sourced</span>}
              </div>
              <small className="block truncate text-11 text-muted">Private study session</small>
            </div>
          </div>
          <div className="learn-session-actions flex shrink-0 items-center gap-8">{quota && <span className="rounded-full bg-pale px-10 py-7 text-12 font-semibold text-brand">{quota.remaining} credits</span>}<button className="learn-session-new-chat inline-flex min-h-40 shrink-0 items-center gap-6 rounded-9 border border-line bg-white px-10 py-8 text-12 font-semibold text-muted hover:border-brand hover:text-brand" aria-label="Start a new chat" title="Start a new chat" onClick={resetSession}><RotateCcw size={14} /><span>New chat</span></button></div>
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
            <div className="learn-chat-start">
              <span className="learn-chat-start-icon"><Lightbulb size={22} /></span>
              <h1>{theoryMode ? "Start a theory quiz" : activeMode === "math" ? "Work through a maths problem" : activeMode === "research" ? "Research a question" : activeMode === "writing" ? "Get help with your writing" : "What would you like to learn?"}</h1>
              <p>{theoryMode ? "Choose a topic or add notes. Your AI examiner will ask one question at a time and help you refine your answers." : activeMode === "math" ? "Ask a question or enter an expression. Your tutor will show a clear, worked solution." : activeMode === "research" ? "Get a structured research brief grounded in live search. Only source links returned by search are shown." : activeMode === "writing" ? "Plan, draft, or improve your academic writing." : "Ask anything or add notes, a PDF, or a DOCX. Your tutor will guide you through it step by step."}</p>
            </div>
          ) : (
            <div className="w-full space-y-14">
              {messages.map((message, index) => ({ message, index })).filter(({ message }) => !(busy && message.role === "assistant" && !message.content && !message.quizSet)).map(({ message, index }) => (
                <article key={`${index}-${message.role}`} className={`flex items-start gap-10 ${message.role === "user" ? "justify-end" : ""}`}>
                  {message.role === "assistant" && <span className="grid size-30 shrink-0 place-items-center rounded-10 bg-pale text-brand"><BookOpen size={14} /></span>}
                  <div className={`flex max-w-[min(680px,94%)] max-760:max-w-[96%] flex-col gap-7 ${message.role === "user" ? "items-end" : "items-start"}`}>
                    {message.role === "user" && message.attachmentName && <div className="flex w-[min(220px,78vw)] items-start gap-9 rounded-12 border border-line bg-white px-12 py-10 text-left text-12 text-ink shadow-sm"><FileText size={16} className="mt-1 shrink-0 text-brand" /><span className="min-w-0 flex-1"><strong className="block break-words font-semibold">{message.attachmentName}</strong><small className="mt-2 block text-11 text-muted">{message.attachmentName.split(".").pop()?.toUpperCase() ?? "FILE"}</small></span></div>}
                    <div className={`learn-chat-message whitespace-pre-line break-words ${message.role === "user" ? "rounded-14 bg-brand px-14 py-10 text-white" : "pt-5 text-ink"}`}>
                      {message.role === "assistant" || message.mode === "math" ? renderTutorText(message.content, message.mode === "research" ? message.sources ?? [] : undefined) : message.content}
                    </div>
                    {message.role === "assistant" && message.mode === "research" && <section className="learn-research-sources" aria-label="Verified research sources">
                      <strong>Verified sources</strong>
                      {message.sources?.length ? <ul>{message.sources.map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a></li>)}</ul> : <p>No verified source links were returned for this answer.</p>}
                    </section>}
                    {message.role === "assistant" && message.quizSet && <QuizArtifact set={message.quizSet} onComplete={onQuizComplete} />}
                    {message.role === "assistant" && message.incomplete && retryTurn?.assistantIndex === index && <button
                      type="button"
                      onClick={() => void retryIncompleteAnswer()}
                      disabled={busy}
                      className="inline-flex min-h-34 items-center gap-6 rounded-9 border border-line bg-white px-10 py-6 text-12 font-semibold text-brand hover:border-brand disabled:opacity-50"
                    ><RotateCcw size={14} /> Retry answer</button>}
                  </div>
                </article>
              ))}
              {busy && <p className="learn-thinking m-0 flex items-center gap-9 pt-5 text-16 text-muted" role="status" aria-live="polite"><span className="learn-thinking-dots" aria-hidden="true"><i /><i /><i /></span><span>{quizBusy ? "Building your quiz" : "Thinking"}</span></p>}
              <div ref={bottom} />
            </div>
          )}
        </div>

        {error && <p className="m-0 pb-9 text-14 text-danger">{error}</p>}

        {!theoryMode && <div className="learn-mode-switcher mb-12 flex flex-wrap items-center gap-8" role="group" aria-label="Choose assistant mode">
          {LEARN_MODES.map(({ id, label, Icon, description }) => <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            title={description}
            onClick={() => setMode(id)}
            disabled={Boolean(retryTurn)}
            className={`inline-flex min-h-38 items-center gap-8 rounded-10 border px-14 py-8 text-13 font-semibold transition-colors ${mode === id ? "border-brand bg-pale text-brand" : "border-line bg-white text-muted hover:border-brand hover:text-brand"} disabled:opacity-50`}
          ><Icon size={14} />{label}</button>)}
          <button type="button" aria-expanded={quizSetupOpen} onClick={() => setQuizSetupOpen((open) => !open)} disabled={busy || Boolean(retryTurn)} className={`inline-flex min-h-38 items-center gap-8 rounded-10 border px-14 py-8 text-13 font-semibold transition-colors ${quizSetupOpen ? "border-brand bg-pale text-brand" : "border-line bg-white text-muted hover:border-brand hover:text-brand"} disabled:opacity-50`}><ClipboardCheck size={14} />Create quiz</button>
        </div>}
        {!theoryMode && quizSetupOpen && <section className="learn-quiz-builder mb-10" aria-label="Quiz settings">
          <div className="flex flex-wrap items-end justify-between gap-12">
            <div className="grid gap-5">
              <label htmlFor="learn-quiz-length" className="text-12 font-semibold text-ink">Number of questions</label>
              <input id="learn-quiz-length" className="h-36 w-100 rounded-8 border border-line bg-white px-9 text-13 text-ink outline-none focus:border-brand" type="number" min={1} max={60} step={1} value={quizLength} onChange={(event) => setQuizLength(event.target.value)} />
              <span className="text-11 text-muted">Choose from 1 to 60 questions.</span>
            </div>
            <div className="grid gap-5">
              <span className="text-12 font-semibold text-ink">Time per question</span>
              <div className="flex gap-6" role="group" aria-label="Choose time per question">
                {([30, 60] as const).map((seconds) => <button key={seconds} type="button" aria-pressed={quizTime === seconds} onClick={() => setQuizTime(seconds)} className={`min-h-34 rounded-8 border px-10 text-12 font-semibold ${quizTime === seconds ? "border-brand bg-pale text-brand" : "border-line bg-white text-muted hover:border-brand"}`}>{seconds}s</button>)}
              </div>
              <span className="text-11 text-muted">Multiple-choice questions from this chat and its notes.</span>
            </div>
            <button type="button" onClick={() => void createQuiz()} disabled={busy || uploading || Boolean(retryTurn)} className="inline-flex min-h-38 items-center gap-7 rounded-9 bg-brand px-13 text-12 font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
              <ClipboardCheck size={14} />{busy ? "Creating…" : "Build quiz"}
            </button>
          </div>
        </section>}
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
        <p className="learn-chat-disclaimer mb-14 text-center text-12 text-muted">AI can make mistakes. Verify important details.</p>
        <input ref={fileInput} className="hidden" type="file" accept="application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx" onChange={(event) => void chooseFile(event.target.files?.[0])} />
      </section>
    </main>
  );
}
