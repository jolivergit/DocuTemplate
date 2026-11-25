import { CalendarDays, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WorkEntry } from "@shared/project-work";
import { ProjectSectionHeader } from "@/components/project-section-header";

type Summary = { open: number; blocked: number; overdue: number; done: number; nextMeeting: WorkEntry | null };
type Props = {
  summary: Summary;
  addDisabled: boolean;
  onAddUpdate: () => void;
  expanded: boolean;
  controlsId: string;
  onToggle: () => void;
};

function dateLabel(value: string | null) {
  if (!value) return "";
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function WorkMotionHeader({ summary, addDisabled, onAddUpdate, expanded, controlsId, onToggle }: Props) {
  const meeting = summary.nextMeeting;
  const meetingWhen = meeting
    ? `${dateLabel(meeting.meetingDate)}${meeting.meetingTime ? ` · ${meeting.meetingTime}` : " · Time not set"}`
    : "";

  return <>
    <ProjectSectionHeader
      title="Work in motion"
      summary={<p>Active work: <span className="font-medium text-foreground">{summary.open} open</span> <span className="mx-1.5" aria-hidden="true">·</span><span className={summary.overdue ? "font-semibold text-foreground" : ""}>{summary.overdue} overdue</span> <span className="mx-1.5" aria-hidden="true">·</span>{summary.blocked} blocked <span className="mx-1.5" aria-hidden="true">·</span>{summary.done} done</p>}
      expanded={expanded}
      controlsId={controlsId}
      onToggle={onToggle}
      action={<Button size="sm" className="h-8 px-3" disabled={addDisabled} onClick={onAddUpdate}><Plus className="mr-1.5 h-4 w-4" />Add update</Button>}
      className={expanded ? "border-b" : ""}
      below={expanded && meeting ? <div className="mt-2 flex min-w-0 items-start gap-2 border-t pt-2 text-sm">
        <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-xs font-medium text-muted-foreground">Next meeting</span>
            {meeting.title.trim() && <span className="line-clamp-1 min-w-0 break-words font-medium">{meeting.title}</span>}
            <span className="text-xs text-muted-foreground">{meetingWhen}</span>
          </div>
        </div>
      </div> : null}
    />
  </>;
}
