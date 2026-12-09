import { button, el } from "./grid-dom";
import { joinDateTimeLocal, splitDateTimeLocal } from "./grid-format";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// Below 1000 Date.UTC reads the year as 19xx, so the typed year is limited to four digits from 1000.
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

// The 42 cells of a month view (six weeks, starting on Sunday) as YYYY-MM-DD dates. Pure calendar arithmetic in UTC, so no
// timezone can shift a day.
export function calendarDays(year: number, month: number): { date: string; inMonth: boolean }[] {
  const start = new Date(Date.UTC(year, month, 1));
  start.setUTCDate(1 - start.getUTCDay());
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + index);
    return {
      date: `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`,
      inMonth: day.getUTCMonth() === month,
    };
  });
}

// The calendar popup for a datetime cell. Picking a day or editing the time only changes the draft; Apply commits it, and a
// draft with no date commits NULL. Set to NULL commits NULL at once.
export function buildDateTimePicker(
  current: string | null,
  callbacks: { onApply: (value: string | null) => void; onClear: () => void },
): HTMLElement[] {
  const initial = splitDateTimeLocal(current);
  let selected = initial.date;
  const shown = selected !== "" ? new Date(`${selected}T00:00:00`) : new Date();
  let viewYear = shown.getFullYear();
  let viewMonth = shown.getMonth();

  const nav = el("div", "query-oquery-inline-calendar-nav");
  const monthSelect = el("select", "query-oquery-inline-calendar-month");
  monthSelect.setAttribute("aria-label", "Month");
  monthSelect.append(...MONTHS.map((name, index) => new Option(name, String(index))));
  monthSelect.value = String(viewMonth);
  monthSelect.addEventListener("change", () => {
    viewMonth = Number(monthSelect.value);
    renderCalendar();
  });
  const yearInput = el("input", "query-oquery-inline-calendar-year");
  yearInput.type = "number";
  yearInput.min = String(MIN_YEAR);
  yearInput.max = String(MAX_YEAR);
  yearInput.step = "1";
  yearInput.value = String(viewYear);
  yearInput.setAttribute("aria-label", "Year");
  // Only a complete, in-range year moves the calendar; anything else is restored when the field loses focus.
  yearInput.addEventListener("input", () => {
    const year = Number(yearInput.value);
    if (Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR) {
      viewYear = year;
      renderCalendar();
    }
  });
  yearInput.addEventListener("blur", () => {
    yearInput.value = String(viewYear);
  });
  const days = el("div", "query-oquery-inline-calendar-days");
  days.setAttribute("role", "grid");

  const renderCalendar = () => {
    days.replaceChildren(
      ...WEEKDAYS.map((name) => el("span", "query-oquery-inline-calendar-weekday", name)),
      ...calendarDays(viewYear, viewMonth).map((day) => {
        const cell = button({
          className: "query-oquery-inline-calendar-day",
          label: day.date,
          text: String(Number(day.date.slice(8))),
          pressed: day.date === selected,
          onClick: () => {
            selected = day.date;
            renderCalendar();
          },
        });
        cell.classList.toggle("is-outside", !day.inMonth);
        cell.classList.toggle("is-selected", day.date === selected);
        return cell;
      }),
    );
  };

  nav.append(monthSelect, yearInput);

  const timeInput = el("input", "query-oquery-inline-time-input");
  // A typed 24-hour field. A native time input would show AM/PM in 12-hour locales.
  timeInput.type = "text";
  timeInput.inputMode = "numeric";
  timeInput.placeholder = "HH:mm:ss";
  // size and maxLength let the field fit its content instead of stretching across the popup.
  timeInput.size = 8;
  timeInput.maxLength = 8;
  timeInput.value = initial.time;
  timeInput.setAttribute("aria-label", "Time");
  // Only digits and colons can be typed or pasted; anything else is dropped.
  timeInput.addEventListener("keydown", (event) => {
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !/[0-9:]/.test(event.key)) {
      event.preventDefault();
    }
  });
  timeInput.addEventListener("input", () => {
    timeInput.value = timeInput.value.replace(/[^0-9:]/g, "");
  });

  const applyButton = button({
    className: "button primary",
    label: "Apply",
    text: "Apply",
    onClick: () => callbacks.onApply(joinDateTimeLocal(selected, timeInput.value)),
  });
  // An empty time means midnight, as in joinDateTimeLocal; anything else must be a 24-hour HH:mm or HH:mm:ss.
  const syncApply = () => {
    const value = timeInput.value.trim();
    applyButton.disabled = value !== "" && !TIME_PATTERN.test(value);
  };
  timeInput.addEventListener("input", syncApply);
  syncApply();

  const footer = el("div", "query-oquery-inline-calendar-actions");
  footer.append(
    timeInput,
    button({ className: "button ghost", label: "Set to NULL", text: "Set to NULL", onClick: () => callbacks.onClear() }),
    applyButton,
  );

  renderCalendar();
  return [nav, days, footer];
}
