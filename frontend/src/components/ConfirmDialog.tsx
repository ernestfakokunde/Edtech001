import { useId, type MouseEvent } from "react";
import { AlertTriangle } from "lucide-react";

type ConfirmDialogProps = {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  busyLabel?: string;
  tone?: "danger" | "neutral";
};

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
  busyLabel,
  tone = "danger",
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();

  function handleBackdropClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget && !busy) onCancel();
  }

  return (
    <div
      className="fixed inset-0 z-[120] grid place-items-center bg-[#17152580] p-16 backdrop-blur-[3px]"
      onMouseDown={handleBackdropClick}
    >
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="w-full max-w-430 rounded-18 border border-line bg-surface p-22 text-ink shadow-[0_24px_70px_rgba(20,18,38,.3)]"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !busy) onCancel();
        }}
      >
        <div className="mb-14 flex items-start gap-12">
          <span className={`grid size-38 shrink-0 place-items-center rounded-11 ${tone === "danger" ? "bg-danger-surface text-danger" : "bg-pale text-brand"}`}>
            <AlertTriangle size={18} />
          </span>
          <div className="min-w-0">
            <h2 id={titleId} className="m-0 text-17 font-bold tracking-[-.02em]">{title}</h2>
            <p id={descriptionId} className="mb-0 mt-6 text-13 leading-160 text-muted">{description}</p>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-8">
          <button type="button" autoFocus className="min-h-38 rounded-9 border border-line bg-surface px-13 text-12 font-semibold text-ink hover:bg-pale disabled:opacity-50" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={`min-h-38 rounded-9 px-13 text-12 font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 ${tone === "danger" ? "bg-[#c43d4d] hover:bg-[#a92f3d]" : "bg-brand hover:opacity-90"}`} onClick={onConfirm} disabled={busy}>
            {busy ? busyLabel ?? "Working…" : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
