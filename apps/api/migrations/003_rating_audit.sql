-- FX-12 (20-bosqich): har bir reytingli jang uchun har o‘yinchiga bitta audit yozuvi.
-- PK (match_id, user_id) ikkinchi yakunlashni (FX-01 regressiyasi) tranzaksiya darajasida rad etadi
-- va rollback / kompensatsiya yozuvlari uchun aniq "oldin → keyin" manbasini beradi (RA-01…05).
CREATE TABLE IF NOT EXISTS rating_audit (
  match_id       text        NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id        uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season         text        NOT NULL,
  mb_before      real        NOT NULL,
  mb_after       real        NOT NULL,
  rating_before  real        NOT NULL,
  rating_after   real        NOT NULL,
  rd_before      real        NOT NULL,
  rd_after       real        NOT NULL,
  capped         boolean     NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, user_id)
);
CREATE INDEX IF NOT EXISTS rating_audit_user_idx ON rating_audit (user_id, created_at DESC);
