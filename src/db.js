import pg from "pg";

const { Pool } = pg;

export function createDatabase(connectionString) {
  const pool = new Pool({ connectionString, max: 8 });

  async function migrate() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS learning_items (
        id BIGSERIAL PRIMARY KEY,
        item_type VARCHAR(16) NOT NULL CHECK (item_type IN ('word', 'sentence')),
        content TEXT NOT NULL,
        translation TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        unit_name TEXT NOT NULL DEFAULT '',
        stage SMALLINT NOT NULL DEFAULT 0,
        next_review DATE NOT NULL DEFAULT (CURRENT_DATE + 1),
        streak INTEGER NOT NULL DEFAULT 0,
        lapse_count INTEGER NOT NULL DEFAULT 0,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS review_logs (
        id BIGSERIAL PRIMARY KEY,
        item_id BIGINT NOT NULL REFERENCES learning_items(id) ON DELETE CASCADE,
        rating VARCHAR(16) NOT NULL CHECK (rating IN ('again', 'hard', 'good', 'easy')),
        old_stage SMALLINT NOT NULL,
        new_stage SMALLINT NOT NULL,
        session_type VARCHAR(16) NOT NULL DEFAULT 'daily',
        reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE review_logs
        ADD COLUMN IF NOT EXISTS batch_id UUID,
        ADD COLUMN IF NOT EXISTS audio_used BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS original_rating VARCHAR(16),
        ADD COLUMN IF NOT EXISTS adjusted_at TIMESTAMPTZ;

      CREATE INDEX IF NOT EXISTS idx_learning_items_due
        ON learning_items (active, next_review);
      CREATE INDEX IF NOT EXISTS idx_review_logs_time
        ON review_logs (reviewed_at DESC);
      CREATE INDEX IF NOT EXISTS idx_review_logs_batch
        ON review_logs (batch_id, reviewed_at DESC);
    `);
  }

  async function seedDemo() {
    const { rows } = await pool.query("SELECT COUNT(*)::int AS count FROM learning_items");
    if (rows[0].count > 0) return;
    await pool.query(`
      INSERT INTO learning_items (item_type, content, translation, notes, unit_name, next_review)
      VALUES
        ('word', 'apple', '苹果', 'an apple', '示例内容', CURRENT_DATE),
        ('word', 'friend', '朋友', 'my friend', '示例内容', CURRENT_DATE),
        ('word', 'happy', '开心的', 'I am happy.', '示例内容', CURRENT_DATE),
        ('sentence', 'How are you?', '你好吗？', 'I am fine, thank you.', '示例内容', CURRENT_DATE),
        ('sentence', 'This is my friend.', '这是我的朋友。', '', '示例内容', CURRENT_DATE),
        ('sentence', 'I like apples.', '我喜欢苹果。', '', '示例内容', CURRENT_DATE)
    `);
  }

  return { pool, migrate, seedDemo };
}
