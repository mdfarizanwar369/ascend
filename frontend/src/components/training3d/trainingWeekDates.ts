export function shiftTrainingDay(day: string, count: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

const dateFormatter = new Intl.DateTimeFormat("en", { timeZone: "UTC", day: "numeric", month: "short" });

export function trainingDayLabel(day: string) {
  return dateFormatter.format(new Date(`${day}T00:00:00Z`));
}
