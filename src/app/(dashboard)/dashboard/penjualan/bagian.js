import Modal from "@/shared/components/Modal";
import { Loading, LoadError, panel } from "@/app/(store)/ui";
import { cn } from "@/shared/utils/cn";

/** Shows the loader or the error until the data exists. */
export function Ready({ source, what, children }) {
  if (source.data) return children(source.data);
  return source.error ? <LoadError error={source.error} reload={source.reload} /> : <Loading what={what} />;
}

/** One titled block of the page; `action` sits beside the title. */
export function Section({ title, note, action, className, children }) {
  return (
    <section className={cn(panel, "p-4 sm:p-6", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0"><h2 className="text-lg font-semibold">{title}</h2>{note && <p className="mt-1 max-w-prose text-sm text-text-muted">{note}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Settings most people never need. */
export function More({ label, open, className, children }) {
  return (
    <details open={open} className={cn("group", className)}>
      <summary className="flex min-h-11 cursor-pointer items-center gap-1 text-sm font-semibold"><span aria-hidden="true" className="material-symbols-outlined text-[20px] transition-transform group-open:rotate-180">expand_more</span>{label}</summary>
      <div className="pt-2">{children}</div>
    </details>
  );
}

/** A form over the page. Solid, not glass: people compare prices in here. */
export function Dialog({ title, onClose, children }) {
  return <Modal isOpen onClose={onClose} title={title} size="xl" showTrafficLights={false} closeOnOverlay={false} className="[background:var(--color-surface)]!">{children}</Modal>;
}
