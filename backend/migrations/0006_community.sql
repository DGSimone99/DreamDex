-- Community: i team pubblicati dai Trainer (copie ferme), i mi piace e le segnalazioni.

CREATE TABLE community_team (
  code          TEXT PRIMARY KEY,         -- quello del link: dreamdex.dev/team/<codice>
  user_id       TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  saved_id      TEXT,                     -- il team salvato da cui viene (può non esserci più)
  name          TEXT NOT NULL,
  note          TEXT NOT NULL DEFAULT '',
  format        TEXT NOT NULL,            -- id del formato del sito (ou, natdexdoubles, gen9ou, gen9doublesou)
  text          TEXT NOT NULL,            -- il team in formato Showdown, nell'ordine scelto (il primo al centro)
  overall       INTEGER,                  -- il voto calcolato dal server, NULL = ancora da fare
  vote          TEXT,                     -- JSON del voto con aree e tipo di team
  vote_version  TEXT,                     -- versione di regole e dati dell'ultimo voto provato: se cambia si rifà
  vote_tries    INTEGER NOT NULL DEFAULT 0, -- voti non riusciti con quella versione (0 = riuscito)
  image_key     TEXT,                     -- file dell'immagine del link in R2, NULL = ancora da fare
  image_tries   INTEGER NOT NULL DEFAULT 0,
  likes         INTEGER NOT NULL DEFAULT 0,
  hidden        INTEGER NOT NULL DEFAULT 0,
  cleared       INTEGER NOT NULL DEFAULT 0, -- quando chi gestisce l'ha rimesso: contano solo le segnalazioni dopo
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX community_team_recent ON community_team(format, created_at DESC, code DESC);
CREATE INDEX community_team_liked ON community_team(format, likes DESC, created_at DESC, code DESC);
CREATE INDEX community_team_user ON community_team(user_id, created_at DESC);

-- I Pokémon di ogni team (chiave monKey del sito: la Mega vale come la specie di partenza), per la ricerca.
CREATE TABLE community_mon (
  code  TEXT NOT NULL REFERENCES community_team(code) ON DELETE CASCADE,
  mon   TEXT NOT NULL,
  PRIMARY KEY (mon, code)
);
CREATE INDEX community_mon_code ON community_mon(code);

CREATE TABLE community_like (
  code        TEXT NOT NULL REFERENCES community_team(code) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (code, user_id)
);
CREATE INDEX community_like_user ON community_like(user_id);

CREATE TABLE community_report (
  code        TEXT NOT NULL REFERENCES community_team(code) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL,
  text        TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (code, user_id)
);
CREATE INDEX community_report_user ON community_report(user_id);
