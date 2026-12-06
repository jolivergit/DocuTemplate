import { useState } from "react";
import { CalendarDays, X } from "lucide-react";
import { projectStartDateSchema } from "@shared/project-start-date";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";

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

const dateInputId = (id: string) => `${id}-calendar`;
const dateCalendarId = (id: string) => `${id}-calendar-panel`;

export function ProjectStartDateInput({ id, value, onChange, disabled = false }: ProjectStartDateInputProps) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => parseProjectStartDate(value) ?? new Date());
  const selectedDate = parseProjectStartDate(value);

  function toggleCalendar() {
    if (disabled) return;
    if (!calendarOpen) setVisibleMonth(selectedDate ?? new Date());
    setCalendarOpen(open => !open);
  }

  function chooseDate(date: Date | undefined) {
    if (!date || disabled) return;
    const serialized = serializeProjectStartDate(date);
    if (!serialized) return;
    onChange(serialized);
    setVisibleMonth(date);
  }

  return (
    <div className="space-y-1.5 text-xs font-medium">
      <label htmlFor={dateInputId(id)} className="block">
        Anticipated start date <span className="font-normal text-muted-foreground">Optional</span>
      </label>
      <input
        id={dateInputId(id)}
        data-testid="project-start-date-input"
        type="text"
        autoComplete="off"
        placeholder="YYYY-MM-DD"
        value={value}
        onChange={event => onChange(event.target.value)}
        disabled={disabled}
        aria-describedby={`${dateInputId(id)}-help`}
        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
      />
      <p id={`${dateInputId(id)}-help`} className="text-xs font-normal text-muted-foreground">
        Enter a date as YYYY-MM-DD, or choose one from the calendar.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-expanded={calendarOpen}
          aria-controls={dateCalendarId(id)}
          data-testid="project-start-date-calendar-toggle"
          onClick={toggleCalendar}
        >
          <CalendarDays className="mr-2 h-4 w-4" />
          {calendarOpen ? "Hide calendar" : "Choose date"}
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label="Clear anticipated start date"
            onClick={() => onChange("")}
          >
            <X className="mr-1 h-4 w-4" />
            Clear date
          </Button>
        )}
      </div>
      <div
        id={dateCalendarId(id)}
        data-testid="project-start-date-calendar"
        hidden={!calendarOpen}
        className="w-fit rounded-md border bg-card"
      >
        <Calendar
          mode="single"
          selected={selectedDate}
          month={visibleMonth}
          onMonthChange={setVisibleMonth}
          onSelect={chooseDate}
          disabled={disabled}
          fromDate={parseProjectStartDate("0001-01-01")}
          toDate={parseProjectStartDate("9999-12-31")}
        />
      </div>
    </div>
  );
}
