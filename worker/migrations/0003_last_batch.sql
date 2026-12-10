-- 已經上線的資料庫：記最後一次存檔的批次代號（網路斷掉重送時不會重複新增）
ALTER TABLE trips ADD COLUMN last_batch TEXT NOT NULL DEFAULT '';
