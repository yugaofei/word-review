import { nextReview } from "./scheduler.js";

export const DAILY_LIMIT = 15;
export const WEEKEND_LIMIT = 25;

export function remainingDailyLimit(reviewedToday) {
  return Math.max(0, DAILY_LIMIT - Math.max(0, Number(reviewedToday) || 0));
}

export function effectiveReviewRating(rating, audioUsed) {
  return audioUsed && rating === "easy" ? "good" : rating;
}

export function replayReviewHistory(logs, initialLapses = 0) {
  if (!logs.length) throw new Error("Review history is empty");
  let stage = Math.max(0, Number(logs[0].old_stage) || 0);
  let streak = 0;
  let addedLapses = 0;
  const entries = logs.map((log) => {
    const oldStage = stage;
    const result = nextReview(stage, log.rating, new Date(log.reviewed_at));
    stage = result.stage;
    streak = log.rating === "again" ? 0 : streak + 1;
    if (log.rating === "again") addedLapses += 1;
    return { ...log, oldStage, newStage: stage, nextReview: result.nextReview };
  });
  const last = entries.at(-1);
  return {
    entries,
    stage,
    streak,
    lapseCount: Math.max(0, Number(initialLapses) || 0) + addedLapses,
    nextReview: last.nextReview
  };
}
