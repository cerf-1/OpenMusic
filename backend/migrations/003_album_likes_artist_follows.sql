CREATE TABLE IF NOT EXISTS artist_follows (
 user_id BIGINT UNSIGNED NOT NULL,
 browse_id CHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 name VARCHAR(300) NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY (user_id, browse_id),
 KEY artist_follows_user_date (user_id, created_at, browse_id),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
ALTER TABLE likes DROP CONSTRAINT IF EXISTS valid_source;
ALTER TABLE likes ADD CONSTRAINT valid_source CHECK (
 (type='track' AND source IN ('demo','youtube')) OR (type='album' AND source IN ('demo','youtube'))
);
