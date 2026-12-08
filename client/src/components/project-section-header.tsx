import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

type ProjectSectionHeaderProps = {
  title: ReactNode;
  titleAdornment?: ReactNode;
  headingId?: string;
  summary?: ReactNode;
  expanded: boolean;
  controlsId: string;
  onToggle?: () => void;
  disabled?: boolean;
  collapsible?: boolean;
  action?: ReactNode;
  below?: ReactNode;
  toggleLabel?: string;
  className?: string;
};

export function ProjectSectionHeader({
  title,
  titleAdornment,
  headingId,
  summary,
  expanded,
  controlsId,
  onToggle,
  disabled = false,
  collapsible = true,
  action,
  below,
  toggleLabel,
  className = "",
}: ProjectSectionHeaderProps) {
  const titleContent = collapsible ? (
    <button
      type="button"
      aria-label={toggleLabel}
      aria-expanded={expanded}
      aria-controls={controlsId}
      onClick={onToggle}
      disabled={disabled}
      className="flex min-w-0 max-w-full items-center gap-1 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed"
    >
      <ChevronDown
        aria-hidden="true"
        className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${expanded ? "" : "-rotate-90"}`}
      />
      <span className="min-w-0">{title}</span>
    </button>
  ) : (
    <span className="min-w-0">{title}</span>
  );

  return (
    <header className={`bg-muted/20 pl-2 pr-4 py-3 sm:pl-2 sm:pr-6 ${className}`}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 id={headingId} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold">{titleContent}{titleAdornment}</h2>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {summary != null && <div className="mt-1 pl-1 min-w-0 break-words text-xs leading-relaxed text-muted-foreground">{summary}</div>}
      {below}
    </header>
  );
}
