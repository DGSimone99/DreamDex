-- I voti non si calcolano più sul server: la cache dei voti (0004) non serve più.
DROP INDEX IF EXISTS calc_cache_created;
DROP TABLE IF EXISTS calc_cache;
