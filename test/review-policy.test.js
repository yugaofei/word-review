import test from "node:test";
import assert from "node:assert/strict";
import { DAILY_LIMIT, effectiveReviewRating, remainingDailyLimit, replayReviewHistory } from "../src/review-policy.js";

test("daily work is capped at fifteen reviewed items", () => {
  assert.equal(DAILY_LIMIT, 15);
  assert.equal(remainingDailyLimit(0), 15);
  assert.equal(remainingDailyLimit(9), 6);
  assert.equal(remainingDailyLimit(15), 0);
  assert.equal(remainingDailyLimit(30), 0);
});

test("audio hint prevents the easy rating from skipping a stage", () => {
  assert.equal(effectiveReviewRating("easy", true), "good");
  assert.equal(effectiveReviewRating("easy", false), "easy");
  assert.equal(effectiveReviewRating("hard", true), "hard");
});

test("editing an earlier rating replays every later stage", () => {
  const logs = [
    { id: 1, old_stage: 0, rating: "good", reviewed_at: "2026-09-01T12:00:00Z" },
    { id: 2, old_stage: 1, rating: "hard", reviewed_at: "2026-09-05T12:00:00Z" },
    { id: 3, old_stage: 0, rating: "easy", reviewed_at: "2026-09-07T12:00:00Z" }
  ];
  const result = replayReviewHistory(logs, 2);
  assert.deepEqual(result.entries.map((entry) => [entry.oldStage, entry.newStage]), [[0, 1], [1, 0], [0, 2]]);
  assert.equal(result.stage, 2);
  assert.equal(result.streak, 3);
  assert.equal(result.lapseCount, 2);
  assert.equal(result.nextReview, "2026-09-14");
});

test("correcting a rating to again resets the replayed chain", () => {
  const logs = [
    { id: 1, old_stage: 2, rating: "again", reviewed_at: "2026-09-01T12:00:00Z" },
    { id: 2, old_stage: 3, rating: "good", reviewed_at: "2026-09-02T12:00:00Z" }
  ];
  const result = replayReviewHistory(logs, 0);
  assert.deepEqual(result.entries.map((entry) => [entry.oldStage, entry.newStage]), [[2, 0], [0, 1]]);
  assert.equal(result.streak, 1);
  assert.equal(result.lapseCount, 1);
});
