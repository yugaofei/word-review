import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import compression from "compression";
import helmet from "helmet";
import { createDatabase } from "./db.js";
import { createSession, parseCookies, validPin, verifySession } from "./auth.js";
import { nextReview } from "./scheduler.js";
import { DAILY_LIMIT, WEEKEND_LIMIT, effectiveReviewRating, remainingDailyLimit, replayReviewHistory } from "./review-policy.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const publicDir = path.join(rootDir, "public");
const port = Number(process.env.PORT || 3000);
const basePath = (process.env.BASE_PATH || "").replace(/\/$/, "");
const databaseUrl = process.env.DATABASE_URL;
const authDisabled = process.env.AUTH_DISABLED === "true";
const childPin = process.env.CHILD_PIN;
const adminPin = process.env.ADMIN_PIN;
const sessionSecret = process.env.SESSION_SECRET;

if (!databaseUrl || (!authDisabled && (!childPin || !adminPin || !sessionSecret))) {
  console.error("DATABASE_URL is required; authentication mode also requires CHILD_PIN, ADMIN_PIN and SESSION_SECRET");
  process.exit(1);
}

const db = createDatabase(databaseUrl);
await db.migrate();
if (process.env.SEED_DEMO === "true") await db.seedDemo();

const app = express();
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(compression());
app.use(express.json({ limit: "256kb" }));

const attempts = new Map();
function loginAllowed(ip) {
  const now = Date.now();
  const recent = (attempts.get(ip) || []).filter((time) => now - time < 10 * 60 * 1000);
  attempts.set(ip, recent);
  return recent.length < 8;
}

function recordFailure(ip) {
  attempts.set(ip, [...(attempts.get(ip) || []), Date.now()]);
}

function auth(req, res, next) {
  if (authDisabled) {
    req.session = { role: "parent" };
    return next();
  }
  const token = parseCookies(req.headers.cookie).review_session;
  const session = verifySession(token, sessionSecret);
  if (!session) return res.status(401).json({ error: "请先登录" });
  req.session = session;
  next();
}

function parentOnly(req, res, next) {
  if (req.session?.role !== "parent") return res.status(403).json({ error: "需要家长权限" });
  next();
}

function cleanText(value, max = 500) {
  return String(value || "").trim().slice(0, max);
}

async function reviewedDailyToday(client) {
  const { rows } = await client.query(`
    SELECT COUNT(DISTINCT item_id)::int AS count
    FROM review_logs
    WHERE session_type = 'daily'
      AND (reviewed_at AT TIME ZONE 'Asia/Shanghai')::date = (NOW() AT TIME ZONE 'Asia/Shanghai')::date
  `);
  return Number(rows[0].count);
}

app.get(`${basePath}/api/health`, (_req, res) => res.json({ status: "ok" }));

app.post(`${basePath}/api/auth/login`, (req, res) => {
  if (authDisabled) return res.json({ role: "parent", authDisabled: true });
  const ip = req.ip;
  if (!loginAllowed(ip)) return res.status(429).json({ error: "尝试次数过多，请稍后再试" });
  const role = req.body.role === "parent" ? "parent" : "child";
  const expected = role === "parent" ? adminPin : childPin;
  if (!validPin(req.body.pin, expected)) {
    recordFailure(ip);
    return res.status(401).json({ error: "口令不正确" });
  }
  attempts.delete(ip);
  const token = createSession(role, sessionSecret);
  const cookiePath = basePath || "/";
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `review_session=${token}; HttpOnly${secure}; SameSite=Strict; Path=${cookiePath}; Max-Age=2592000`);
  res.json({ role });
});

app.post(`${basePath}/api/auth/logout`, (_req, res) => {
  if (authDisabled) return res.json({ ok: true });
  const cookiePath = basePath || "/";
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `review_session=; HttpOnly${secure}; SameSite=Strict; Path=${cookiePath}; Max-Age=0`);
  res.json({ ok: true });
});

app.get(`${basePath}/api/me`, auth, (req, res) => res.json({ role: req.session.role, authDisabled }));

app.get(`${basePath}/api/dashboard`, auth, async (_req, res, next) => {
  try {
    const { rows } = await db.pool.query(`
      WITH today_reviews AS (
        SELECT DISTINCT item_id
        FROM review_logs
        WHERE session_type = 'daily'
          AND (reviewed_at AT TIME ZONE 'Asia/Shanghai')::date = (NOW() AT TIME ZONE 'Asia/Shanghai')::date
      )
      SELECT
        COUNT(*) FILTER (WHERE active)::int AS total,
        COUNT(*) FILTER (WHERE active AND next_review <= CURRENT_DATE)::int AS due,
        COUNT(*) FILTER (WHERE active AND next_review <= CURRENT_DATE
          AND NOT EXISTS (SELECT 1 FROM today_reviews WHERE today_reviews.item_id = learning_items.id))::int AS due_available,
        COUNT(*) FILTER (WHERE active AND stage >= 4)::int AS mastered,
        COUNT(*) FILTER (WHERE active AND EXISTS (
          SELECT 1 FROM review_logs weak_log
          WHERE weak_log.item_id = learning_items.id
            AND weak_log.rating IN ('again', 'hard')
        ))::int AS needs_practice,
        (SELECT COUNT(*)::int FROM review_logs WHERE reviewed_at >= date_trunc('week', NOW())) AS reviewed_week,
        (SELECT COUNT(*)::int FROM today_reviews) AS reviewed_today
      FROM learning_items
    `);
    const dashboard = rows[0];
    dashboard.daily_limit = DAILY_LIMIT;
    dashboard.daily_remaining = Math.min(
      Number(dashboard.due_available),
      remainingDailyLimit(dashboard.reviewed_today)
    );
    res.json(dashboard);
  } catch (error) { next(error); }
});

app.get(`${basePath}/api/progress/items`, auth, async (req, res, next) => {
  try {
    const filter = req.query.filter === "mastered" ? "mastered" : "needs_practice";
    const condition = filter === "mastered"
      ? "learning_items.stage >= 4"
      : `EXISTS (
          SELECT 1 FROM review_logs weak_log
          WHERE weak_log.item_id = learning_items.id
            AND weak_log.rating IN ('again', 'hard')
        )`;
    const { rows } = await db.pool.query(`
      SELECT learning_items.id, learning_items.item_type, learning_items.content,
             learning_items.translation, learning_items.unit_name, learning_items.stage,
             TO_CHAR(learning_items.next_review, 'YYYY-MM-DD') AS next_review, learning_items.lapse_count,
             latest.rating AS last_rating, latest.audio_used AS last_audio_used,
             latest.reviewed_at AS last_reviewed_at
      FROM learning_items
      LEFT JOIN LATERAL (
        SELECT rating, audio_used, reviewed_at
        FROM review_logs
        WHERE review_logs.item_id = learning_items.id
        ORDER BY reviewed_at DESC, id DESC
        LIMIT 1
      ) latest ON TRUE
      WHERE learning_items.active = TRUE AND ${condition}
      ORDER BY learning_items.next_review ASC, learning_items.lapse_count DESC, learning_items.content ASC
      LIMIT 300
    `);
    res.json({ filter, items: rows });
  } catch (error) { next(error); }
});

app.get(`${basePath}/api/review/history`, auth, async (_req, res, next) => {
  try {
    const { rows } = await db.pool.query(`
      SELECT review_logs.id, review_logs.batch_id, review_logs.rating,
             review_logs.old_stage, review_logs.new_stage, review_logs.session_type,
             review_logs.audio_used, review_logs.original_rating, review_logs.adjusted_at,
             review_logs.reviewed_at,
             learning_items.item_type, learning_items.content, learning_items.translation
      FROM review_logs
      JOIN learning_items ON learning_items.id = review_logs.item_id
      ORDER BY review_logs.reviewed_at DESC, review_logs.id DESC
      LIMIT 1000
    `);
    const groups = new Map();
    for (const row of rows) {
      const reviewedAt = new Date(row.reviewed_at);
      const legacyMinute = reviewedAt.toISOString().slice(0, 16);
      const key = row.batch_id || `legacy-${row.session_type}-${legacyMinute}`;
      if (!groups.has(key)) {
        groups.set(key, {
          id: key,
          mode: row.session_type,
          reviewedAt: row.reviewed_at,
          items: []
        });
      }
      groups.get(key).items.push({
        id: row.id,
        itemType: row.item_type,
        content: row.content,
        translation: row.translation,
        rating: row.rating,
        oldStage: row.old_stage,
        newStage: row.new_stage,
        audioUsed: row.audio_used,
        originalRating: row.original_rating,
        adjustedAt: row.adjusted_at
      });
    }
    res.json({ sessions: [...groups.values()].slice(0, 20) });
  } catch (error) { next(error); }
});

app.put(`${basePath}/api/review/history/:id`, auth, async (req, res, next) => {
  const requestedRating = req.body.rating;
  if (!["again", "hard", "good", "easy"].includes(requestedRating)) {
    return res.status(400).json({ error: "无效的掌握情况" });
  }

  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: targetRows } = await client.query(`
      SELECT review_logs.id, review_logs.item_id, review_logs.rating, review_logs.audio_used,
             learning_items.lapse_count
      FROM review_logs
      JOIN learning_items ON learning_items.id = review_logs.item_id
      WHERE review_logs.id = $1 AND learning_items.active = TRUE
      FOR UPDATE OF review_logs, learning_items
    `, [req.params.id]);
    if (!targetRows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "这条复习记录不存在" });
    }

    const target = targetRows[0];
    const appliedRating = effectiveReviewRating(requestedRating, target.audio_used);
    const { rows: logs } = await client.query(`
      SELECT id, rating, old_stage, new_stage, reviewed_at
      FROM review_logs
      WHERE item_id = $1
      ORDER BY reviewed_at ASC, id ASC
      FOR UPDATE
    `, [target.item_id]);
    const originalAgainCount = logs.filter((log) => log.rating === "again").length;
    const initialLapses = Math.max(0, Number(target.lapse_count) - originalAgainCount);
    const replay = replayReviewHistory(logs.map((log) => ({
      ...log,
      rating: String(log.id) === String(target.id) ? appliedRating : log.rating
    })), initialLapses);

    await client.query(`
      UPDATE review_logs
      SET rating = $1, original_rating = COALESCE(original_rating, $2), adjusted_at = NOW()
      WHERE id = $3
    `, [appliedRating, target.rating, target.id]);
    for (const entry of replay.entries) {
      await client.query(
        "UPDATE review_logs SET old_stage = $1, new_stage = $2 WHERE id = $3",
        [entry.oldStage, entry.newStage, entry.id]
      );
    }
    await client.query(`
      UPDATE learning_items
      SET stage = $1, next_review = $2, streak = $3, lapse_count = $4, updated_at = NOW()
      WHERE id = $5
    `, [replay.stage, replay.nextReview, replay.streak, replay.lapseCount, target.item_id]);
    await client.query("COMMIT");
    res.json({ id: target.id, rating: appliedRating, adjusted: true, stage: replay.stage, nextReview: replay.nextReview });
  } catch (error) {
    await client.query("ROLLBACK");
    next(error);
  } finally {
    client.release();
  }
});

app.get(`${basePath}/api/items`, auth, parentOnly, async (req, res, next) => {
  try {
    const search = cleanText(req.query.search, 100);
    const params = [];
    let where = "WHERE active = TRUE";
    if (search) {
      params.push(`%${search}%`);
      where += ` AND (content ILIKE $1 OR translation ILIKE $1 OR unit_name ILIKE $1)`;
    }
    const { rows } = await db.pool.query(`
      SELECT id, item_type, content, translation, notes, unit_name, stage, next_review,
             streak, lapse_count, created_at
      FROM learning_items ${where}
      ORDER BY created_at DESC, id DESC LIMIT 1000
    `, params);
    res.json(rows);
  } catch (error) { next(error); }
});

app.post(`${basePath}/api/items`, auth, parentOnly, async (req, res, next) => {
  try {
    const itemType = req.body.itemType === "sentence" ? "sentence" : "word";
    const content = cleanText(req.body.content);
    const translation = cleanText(req.body.translation);
    if (!content || !translation) return res.status(400).json({ error: "英文内容和中文解释不能为空" });
    const { rows } = await db.pool.query(`
      INSERT INTO learning_items (item_type, content, translation, notes, unit_name)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [itemType, content, translation, cleanText(req.body.notes), cleanText(req.body.unitName, 100)]);
    res.status(201).json(rows[0]);
  } catch (error) { next(error); }
});

app.post(`${basePath}/api/items/import`, auth, parentOnly, async (req, res, next) => {
  const items = Array.isArray(req.body.items) ? req.body.items.slice(0, 200) : [];
  const valid = items.map((item) => ({
    itemType: item.itemType === "sentence" ? "sentence" : "word",
    content: cleanText(item.content),
    translation: cleanText(item.translation),
    notes: cleanText(item.notes),
    unitName: cleanText(item.unitName, 100)
  })).filter((item) => item.content && item.translation);
  if (!valid.length) return res.status(400).json({ error: "没有可导入的有效内容" });

  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    for (const item of valid) {
      await client.query(`
        INSERT INTO learning_items (item_type, content, translation, notes, unit_name)
        VALUES ($1, $2, $3, $4, $5)
      `, [item.itemType, item.content, item.translation, item.notes, item.unitName]);
    }
    await client.query("COMMIT");
    res.status(201).json({ count: valid.length });
  } catch (error) {
    await client.query("ROLLBACK");
    next(error);
  } finally {
    client.release();
  }
});

app.put(`${basePath}/api/items/:id`, auth, parentOnly, async (req, res, next) => {
  try {
    const content = cleanText(req.body.content);
    const translation = cleanText(req.body.translation);
    if (!content || !translation) return res.status(400).json({ error: "英文内容和中文解释不能为空" });
    const { rows } = await db.pool.query(`
      UPDATE learning_items SET item_type = $1, content = $2, translation = $3,
        notes = $4, unit_name = $5, updated_at = NOW()
      WHERE id = $6 AND active = TRUE RETURNING *
    `, [req.body.itemType === "sentence" ? "sentence" : "word", content, translation,
      cleanText(req.body.notes), cleanText(req.body.unitName, 100), req.params.id]);
    if (!rows.length) return res.status(404).json({ error: "内容不存在" });
    res.json(rows[0]);
  } catch (error) { next(error); }
});

app.delete(`${basePath}/api/items/:id`, auth, parentOnly, async (req, res, next) => {
  try {
    await db.pool.query("UPDATE learning_items SET active = FALSE, updated_at = NOW() WHERE id = $1", [req.params.id]);
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get(`${basePath}/api/review/session`, auth, async (req, res, next) => {
  try {
    const mode = req.query.mode === "weekend" ? "weekend" : (req.query.mode === "extra" ? "extra" : "daily");
    let limit = mode === "weekend" ? WEEKEND_LIMIT : DAILY_LIMIT;
    if (mode === "daily") {
      limit = remainingDailyLimit(await reviewedDailyToday(db.pool));
    }
    if (limit === 0) return res.json({ mode, items: [], dailyLimit: DAILY_LIMIT, dailyRemaining: 0 });
    const { rows } = await db.pool.query(`
      SELECT id, item_type, content, translation, notes, unit_name, stage, next_review,
             lapse_count,
             CASE WHEN next_review <= CURRENT_DATE THEN TRUE ELSE FALSE END AS is_due
      FROM learning_items
      WHERE active = TRUE
        AND ($1::text = 'weekend' OR next_review <= CURRENT_DATE)
        AND ($1::text = 'weekend' OR NOT EXISTS (
          SELECT 1 FROM review_logs today_log
          WHERE today_log.item_id = learning_items.id
            AND (today_log.reviewed_at AT TIME ZONE 'Asia/Shanghai')::date = (NOW() AT TIME ZONE 'Asia/Shanghai')::date
        ))
      ORDER BY
        CASE WHEN $1::text = 'weekend' AND EXISTS (
          SELECT 1 FROM review_logs
          WHERE review_logs.item_id = learning_items.id
            AND review_logs.reviewed_at >= date_trunc('week', NOW())
            AND review_logs.rating IN ('again', 'hard')
        ) THEN 0 ELSE 1 END,
        CASE WHEN EXISTS (
          SELECT 1 FROM review_logs risk_log
          WHERE risk_log.item_id = learning_items.id
            AND risk_log.reviewed_at >= NOW() - INTERVAL '30 days'
            AND risk_log.rating IN ('again', 'hard')
        ) THEN 0 WHEN EXISTS (
          SELECT 1 FROM review_logs hint_log
          WHERE hint_log.item_id = learning_items.id
            AND hint_log.reviewed_at >= NOW() - INTERVAL '30 days'
            AND hint_log.audio_used = TRUE
        ) THEN 1 ELSE 2 END,
        CASE WHEN next_review <= CURRENT_DATE THEN 0 ELSE 1 END,
        CASE WHEN next_review <= CURRENT_DATE THEN next_review END ASC,
        lapse_count DESC,
        CASE WHEN $1::text = 'weekend' THEN RANDOM() END
      LIMIT $2
    `, [mode, limit]);

    const items = rows.map((row) => ({
      ...row,
      direction: "zh-en",
      prompt: row.translation,
      answer: row.content,
      speakText: row.content
    }));
    res.json({ mode, items, dailyLimit: DAILY_LIMIT, dailyRemaining: mode === "daily" ? items.length : null });
  } catch (error) { next(error); }
});

async function saveReview(client, id, rating, mode, batchId = null, audioUsed = false) {
  const { rows } = await client.query(
    "SELECT id, stage, streak, lapse_count FROM learning_items WHERE id = $1 AND active = TRUE FOR UPDATE",
    [id]
  );
  if (!rows.length) return null;

  const item = rows[0];
  const appliedRating = effectiveReviewRating(rating, audioUsed);
  const result = nextReview(item.stage, appliedRating);
  const streak = appliedRating === "again" ? 0 : Number(item.streak) + 1;
  const lapses = Number(item.lapse_count) + (appliedRating === "again" ? 1 : 0);
  await client.query(`
    UPDATE learning_items SET stage = $1, next_review = $2, streak = $3,
      lapse_count = $4, updated_at = NOW() WHERE id = $5
  `, [result.stage, result.nextReview, streak, lapses, item.id]);
  await client.query(`
    INSERT INTO review_logs (item_id, rating, old_stage, new_stage, session_type, batch_id, audio_used)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
  `, [item.id, appliedRating, item.stage, result.stage, mode, batchId, audioUsed]);
  return { ...result, rating: appliedRating, audioUsed };
}

app.post(`${basePath}/api/review/batch`, auth, async (req, res, next) => {
  const reviews = Array.isArray(req.body.reviews) ? req.body.reviews : [];
  const mode = req.body.mode === "weekend" ? "weekend" : (req.body.mode === "extra" ? "extra" : "daily");
  const validRatings = new Set(["again", "hard", "good", "easy"]);
  const ids = reviews.map((review) => String(review.id));
  if (!reviews.length || reviews.length > 25 || new Set(ids).size !== ids.length
      || reviews.some((review) => !/^\d+$/.test(String(review.id)) || !validRatings.has(review.rating))) {
    return res.status(400).json({ error: "请完成全部批改后再提交" });
  }

  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    if (mode === "daily") {
      await client.query("SELECT pg_advisory_xact_lock(150015)");
      if (reviews.length > remainingDailyLimit(await reviewedDailyToday(client))) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: `每天最多复习 ${DAILY_LIMIT} 题，今天的任务已经完成` });
      }
    }
    let corrections = 0;
    let audioAdjustments = 0;
    const batchId = randomUUID();
    for (const review of reviews) {
      const audioUsed = review.audioUsed === true;
      const result = await saveReview(client, review.id, review.rating, mode, batchId, audioUsed);
      if (!result) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "有学习内容已不存在，请重新开始本轮复习" });
      }
      if (["again", "hard"].includes(result.rating)) corrections += 1;
      if (audioUsed && review.rating === "easy") audioAdjustments += 1;
    }
    await client.query("COMMIT");
    res.json({ count: reviews.length, corrections, audioAdjustments, batchId });
  } catch (error) {
    await client.query("ROLLBACK");
    next(error);
  } finally {
    client.release();
  }
});

app.post(`${basePath}/api/review/:id`, auth, async (req, res, next) => {
  const rating = req.body.rating;
  if (!["again", "hard", "good", "easy"].includes(rating)) {
    return res.status(400).json({ error: "无效的复习结果" });
  }
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    if (req.body.mode !== "weekend" && req.body.mode !== "extra") {
      await client.query("SELECT pg_advisory_xact_lock(150015)");
      if (remainingDailyLimit(await reviewedDailyToday(client)) === 0) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: `每天最多复习 ${DAILY_LIMIT} 题，今天的任务已经完成` });
      }
    }
    const result = await saveReview(
      client,
      req.params.id,
      rating,
      req.body.mode === "weekend" ? "weekend" : (req.body.mode === "extra" ? "extra" : "daily"),
      randomUUID(),
      req.body.audioUsed === true
    );
    if (!result) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "内容不存在" });
    }
    await client.query("COMMIT");
    res.json(result);
  } catch (error) {
    await client.query("ROLLBACK");
    next(error);
  } finally {
    client.release();
  }
});

app.use(`${basePath}/vendor/lucide`, express.static(path.join(rootDir, "node_modules/lucide/dist/umd"), { maxAge: "30d" }));
app.use(basePath || "/", express.static(publicDir, {
  maxAge: "1h",
  setHeaders(res, filePath) {
    if (/\.(?:html|js|css|webmanifest)$/.test(filePath)) {
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
    }
  }
}));
app.get(`${basePath}/*`, (_req, res) => res.sendFile(path.join(publicDir, "index.html"), {
  headers: { "Cache-Control": "no-cache, must-revalidate" }
}));

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: "服务暂时开小差，请稍后重试" });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`Word review app listening on port ${port}${basePath}`);
});
