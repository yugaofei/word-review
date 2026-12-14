export const INTERVAL_DAYS = [1, 3, 7, 14, 30, 60, 90];

function dateInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), 12));
}

export function nextReview(currentStage, rating, today = new Date(), timeZone = "Asia/Shanghai") {
  const stage = Math.max(0, Math.min(Number(currentStage) || 0, INTERVAL_DAYS.length - 1));
  let nextStage = stage;

  switch (rating) {
    case "again":
      nextStage = 0;
      break;
    case "hard":
      nextStage = Math.max(0, stage - 1);
      break;
    case "good":
      nextStage = Math.min(INTERVAL_DAYS.length - 1, stage + 1);
      break;
    case "easy":
      nextStage = Math.min(INTERVAL_DAYS.length - 1, stage + 2);
      break;
    default:
      throw new Error("Unsupported review rating");
  }

  const days = rating === "again" || rating === "hard" ? 1 : INTERVAL_DAYS[nextStage];
  const due = dateInTimeZone(today, timeZone);
  due.setUTCDate(due.getUTCDate() + days);

  return {
    stage: nextStage,
    intervalDays: days,
    nextReview: due.toISOString().slice(0, 10),
    repeatInSession: rating === "again"
  };
}
