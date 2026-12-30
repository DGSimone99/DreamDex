-- Notifiche "Per te". I mi piace si leggono da community_like (tolto il mi piace, sparisce anche l'avviso).

-- L'ultima decisione su un team dopo le segnalazioni: una riga per team. Il nome resta anche se il team non c'è più.
CREATE TABLE community_notice (
  code        TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE, -- il proprietario del team
  kind        TEXT NOT NULL,            -- hidden | restored | removed
  name        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX community_notice_user ON community_notice(user_id, created_at DESC);

-- Fin dove ognuno ha letto (la data dell'avviso più nuovo visto).
CREATE TABLE notice_seen (
  user_id  TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  at       INTEGER NOT NULL
);
