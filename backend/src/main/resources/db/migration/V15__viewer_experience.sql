-- Do not publish historical internal support notes as viewer replies.
ALTER TABLE feedback ADD COLUMN user_reply VARCHAR(2000) NULL,
  ADD KEY ix_feedback_owner (user_id,id);
ALTER TABLE play_session ADD COLUMN history_excluded BOOLEAN NOT NULL DEFAULT FALSE,
  ADD KEY ix_session_history (user_id,drama_id,expires_at);
ALTER TABLE favorite ADD KEY ix_favorite_week (created_at,drama_id);
ALTER TABLE search_hotword ADD COLUMN version BIGINT UNSIGNED NOT NULL DEFAULT 0;
