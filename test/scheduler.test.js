import test from "node:test";
import assert from "node:assert/strict";
import { nextReview } from "../src/scheduler.js";

const today = new Date("2026-09-13T12:00:00Z");

test("good advances one stage", () => {
  assert.deepEqual(nextReview(0, "good", today), {
    stage: 1,
    intervalDays: 3,
    nextReview: "2026-09-16",
    repeatInSession: false
  });
});

test("easy advances two stages", () => {
  assert.equal(nextReview(2, "easy", today).stage, 4);
  assert.equal(nextReview(2, "easy", today).intervalDays, 30);
});

test("again resets and repeats in current session", () => {
  const result = nextReview(5, "again", today);
  assert.equal(result.stage, 0);
  assert.equal(result.nextReview, "2026-09-14");
  assert.equal(result.repeatInSession, true);
});

test("hard never goes below zero", () => {
  assert.equal(nextReview(0, "hard", today).stage, 0);
});

test("stage is capped at the longest interval", () => {
  const result = nextReview(6, "easy", today);
  assert.equal(result.stage, 6);
  assert.equal(result.intervalDays, 90);
});

test("review dates use the China calendar day around UTC midnight", () => {
  const chinaMonday = new Date("2026-09-13T17:00:00Z");
  assert.equal(nextReview(0, "again", chinaMonday).nextReview, "2026-09-15");
});
