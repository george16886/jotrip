-- 已經上線的資料庫：加「行程最後一天」欄位（自動刪除用）
ALTER TABLE trips ADD COLUMN end_date TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS trips_end ON trips (end_date);
