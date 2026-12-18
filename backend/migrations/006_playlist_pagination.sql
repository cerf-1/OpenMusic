CREATE INDEX IF NOT EXISTS playlists_by_owner_date ON playlists (user_id, created_at, id);
CREATE INDEX IF NOT EXISTS playlist_tracks_by_position ON playlist_tracks (user_id, playlist_id, position);
