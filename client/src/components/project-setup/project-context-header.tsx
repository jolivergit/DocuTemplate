import { Badge } from "@/components/ui/badge";
import { ProjectSectionHeader } from "@/components/project-section-header";

type Props = {
  projectName: string;
  status: string;
  setupComplete: boolean;
  timeline: string;
  activePhaseCount?: number;
  phaseLoading?: boolean;
  phaseError?: boolean;
  setupExpanded: boolean;
  detailsId: string;
  setupDisabled: boolean;
  onToggleSetup: () => void;
};

export function ProjectContextHeader({
  projectName, status, setupComplete, timeline, activePhaseCount, phaseLoading, phaseError,
  setupExpanded, detailsId, setupDisabled, onToggleSetup,
}: Props) {
  const summary = setupComplete ? (
    <p className="flex flex-wrap gap-x-3 gap-y-1">
      <span className="line-clamp-1 max-w-full break-words sm:max-w-[32rem]">{timeline}</span>
      <span aria-hidden="true">·</span>
      <span>{phaseError ? "Phase scope unavailable" : phaseLoading ? "Loading phase scope…" : `${activePhaseCount ?? 0} active ${(activePhaseCount ?? 0) === 1 ? "phase" : "phases"}`}</span>
    </p>
  ) : null;

  return (
    <ProjectSectionHeader
      title={<span className="line-clamp-2 max-w-full break-words">{projectName}</span>}
      titleAdornment={<Badge variant="outline" className="text-[10px]">{status}</Badge>}
      summary={summary}
      expanded={setupExpanded || !setupComplete}
      controlsId={detailsId}
      onToggle={onToggleSetup}
      disabled={setupDisabled}
      collapsible={setupComplete}
      toggleLabel={`Project details: ${projectName}`}
      className={setupExpanded || !setupComplete ? "border-b" : ""}
    />
  );
}
