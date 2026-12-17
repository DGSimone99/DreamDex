-- Voti già calcolati dal server, uguali per tutti: la chiave è l'impronta di versione del calcolo, contesto e voto.
-- Una versione nuova (codice o dati cambiati) usa chiavi nuove; le righe vecchie si tolgono dopo qualche giorno.
CREATE TABLE calc_cache (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,           -- JSON del voto (TeamGain, "excluded" o null)
  created_at  INTEGER NOT NULL         -- millisecondi
);
CREATE INDEX calc_cache_created ON calc_cache(created_at);
