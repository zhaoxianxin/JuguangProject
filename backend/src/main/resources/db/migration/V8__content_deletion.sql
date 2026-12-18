ALTER TABLE drama
  ADD COLUMN deleted_at DATETIME(3) NULL,
  ADD KEY ix_drama_admin_alive (deleted_at,id);
