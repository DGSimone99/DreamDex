-- Sincronizzazione: team salvati, documenti (liste, set) e un contatore per persona.
-- Ogni scrittura alza il contatore e lo scrive nella riga: "dammi le modifiche dopo il numero N" non dipende
-- dall'orologio dei dispositivi.

-- Team salvati: uno per riga. L'id lo genera il browser, così è uguale in locale e online.
CREATE TABLE teams (
  id          TEXT NOT NULL,
  user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  text        TEXT NOT NULL,           -- il team in formato Showdown
  extra       TEXT NOT NULL,           -- JSON: preferiti, personalizzati, formato
  updated_at  INTEGER NOT NULL,        -- millisecondi, scritto dal browser alla modifica
  deleted_at  INTEGER,                 -- cancellato: resta una "lapide" per gli altri dispositivi
  seq         INTEGER NOT NULL,        -- valore del contatore all'ultima scrittura
  PRIMARY KEY (user_id, id)
);
CREATE INDEX teams_user_seq ON teams(user_id, seq);

-- Liste e set: un documento JSON per tipo.
CREATE TABLE user_docs (
  user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,           -- 'lists' | 'mySets'
  data        TEXT NOT NULL,
  updated_at  INTEGER NOT NULL,
  seq         INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind)
);

-- Il contatore di ogni persona.
CREATE TABLE sync_seq (
  user_id     TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL
);
