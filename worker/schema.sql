-- JoTrip D1 資料表
CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,          -- 12 碼旅行代號（網址 ?trip=）
  title TEXT NOT NULL,
  data TEXT NOT NULL,           -- 7 個分頁的格子 JSON
  salt TEXT NOT NULL,
  pw TEXT NOT NULL,             -- SHA-256(salt + 編輯密碼)
  cc TEXT NOT NULL DEFAULT '',  -- 目的地國家（查地址用的語言）
  version INTEGER NOT NULL DEFAULT 1,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  fails INTEGER NOT NULL DEFAULT 0,
  fail_ts INTEGER NOT NULL DEFAULT 0,
  end_date TEXT NOT NULL DEFAULT '',  -- 行程最後一天（yyyy-mm-dd），過後 30 天自動刪除
  seen TEXT NOT NULL DEFAULT '',      -- 最後被打開的日期（台灣時間，統計每天打開幾趟用）
  last_batch TEXT NOT NULL DEFAULT '' -- 最近幾次存檔的批次代號，新的在前、空白分開（網路斷掉重送時不會重複套用）
);
CREATE INDEX IF NOT EXISTS trips_end ON trips (end_date);
CREATE TABLE IF NOT EXISTS geo (
  k TEXT PRIMARY KEY,           -- 語言|地名
  json TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS limits (
  k TEXT PRIMARY KEY,           -- ip:… 或 all
  day TEXT NOT NULL,
  n INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stats (
  day TEXT NOT NULL,            -- 台灣日期 yyyy-mm-dd
  k TEXT NOT NULL,              -- create / active / save / expense / trips / deleted
  n INTEGER NOT NULL,
  PRIMARY KEY (day, k)
);
