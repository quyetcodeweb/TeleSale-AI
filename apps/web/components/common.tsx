import { useRef, type ReactNode } from "react";
import { X } from "lucide-react";
export function Brand() {
  return (
    <div className="brand">
      <span className="mark" aria-hidden="true" />
      TeleSales<span>AI</span>
    </div>
  );
}
export function Dialog({
  children,
  title,
  close,
}: {
  children: ReactNode;
  title: string;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <dialog
      ref={(element) => {
        ref.current = element;
        if (element && !element.open) element.showModal();
      }}
      onClose={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) ref.current?.close();
      }}
      aria-labelledby="sheet-title"
    >
      <div className="sheet">
        <div className="flex items-center justify-between gap-2">
          <h2 id="sheet-title">{title}</h2>
          <button
            className="icon-button"
            aria-label="Đóng"
            onClick={() => ref.current?.close()}
          >
            <X size={22} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
