import { projectStartDateSchema } from "@shared/project-start-date";
import { Input } from "@/components/ui/input";

type ProjectStartDateInputProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
};

export function parseProjectStartDate(value: string): Date | undefined {
  const parsed = projectStartDateSchema.safeParse(value);
  if (!parsed.success || !parsed.data) return undefined;

  const [year, month, day] = parsed.data.split("-").map(Number);
  const date = new Date(0);
  date.setHours(12, 0, 0, 0);
  date.setFullYear(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined;
  return date;
}

export function serializeProjectStartDate(date: Date): string | undefined {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (year < 1 || year > 9999) return undefined;

  const value = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return projectStartDateSchema.safeParse(value).success ? value : undefined;
}

export function ProjectStartDateInput({ id, value, onChange, disabled = false }: ProjectStartDateInputProps) {
  return (
    <label htmlFor={id} className="space-y-1.5 text-xs font-medium">
      Anticipated start date <span className="font-normal text-muted-foreground">Optional</span>
      <Input
        id={id}
        data-testid="project-start-date-input"
        type="date"
        value={value}
        onChange={event => onChange(event.target.value)}
        disabled={disabled}
      />
    </label>
  );
}
