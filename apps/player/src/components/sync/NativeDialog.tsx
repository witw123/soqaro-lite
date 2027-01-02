import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function NativeDialog({
  open,
  title,
  onClose,
  widthClass = "w-[min(23rem,calc(100vw-2rem))]",
  children
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  widthClass?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleNativeClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleNativeClose);
    return () => dialog.removeEventListener("close", handleNativeClose);
  }, [onClose]);

  const isOutside = (clientX: number, clientY: number) => {
    const dialog = ref.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    );
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onPointerDown={(e) => {
        if ("closedBy" in HTMLDialogElement.prototype) return;
        pressedOutsideRef.current = isOutside(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if ("closedBy" in HTMLDialogElement.prototype) return;
        if (pressedOutsideRef.current && isOutside(e.clientX, e.clientY)) {
          ref.current?.close();
        }
        pressedOutsideRef.current = false;
      }}
      className={`native-sync-dialog m-auto ${widthClass} rounded-xl border border-surface-border bg-background-secondary p-0 text-foreground`}
    >
      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <h1 id={titleId} className="text-sm font-semibold text-foreground">
            {title}
          </h1>
          <button
            type="button"
            aria-label="关闭"
            onClick={() => ref.current?.close()}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
