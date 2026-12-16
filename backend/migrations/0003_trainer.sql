-- Scheda Trainer: il profilo pubblico scelto dalla persona (mai calcolato dai team privati) e i team preferiti.

-- Profilo: descrizione, Pokémon preferiti (JSON, al massimo 6), formato preferito (JSON della scelta), immagine in R2.
CREATE TABLE trainer_profile (
  user_id     TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  bio         TEXT NOT NULL DEFAULT '',
  mons        TEXT NOT NULL DEFAULT '[]',
  format      TEXT,                    -- JSON della scelta del formato, NULL = nessuno
  image_key   TEXT,                    -- nome base dei file in R2, NULL = l'iniziale del nome
  updated_at  INTEGER NOT NULL
);

-- Team preferiti: copie ferme di team salvati, in 3 posti.
CREATE TABLE trainer_showcase (
  user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  slot        INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 3),
  name        TEXT NOT NULL,
  choice      TEXT,                    -- JSON della scelta del formato del team, NULL = non salvata
  text        TEXT NOT NULL,           -- il team in formato Showdown
  copied_at   INTEGER NOT NULL,        -- quando è stata fatta (o rinnovata) la copia
  PRIMARY KEY (user_id, slot)
);
