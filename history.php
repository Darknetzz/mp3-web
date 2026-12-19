<?php

/* ────────────────────────────────────────────────────────────────────────── */
/*                  Listening history: plays and statistics                   */
/* ────────────────────────────────────────────────────────────────────────── */
// Opt-in per account (users.track_history). The player (history.js) reports
// each play while it goes on; the profile dialog shows the totals. Every
// function here only touches the current user's own plays.

const LISTEN_COUNT_SECS = 30;  // a play counts after this, or half of a shorter song
const LISTEN_PAGE       = 50;  // history entries per request
const LISTEN_TOP        = 10;  // songs and artists in the top lists

/** A song's title, artist and duration in seconds, or null when it isn't in the library. */
function listenSongInfo(string $song): ?array {
    static $cache = [];
    if (array_key_exists($song, $cache)) return $cache[$song];
    $path = songPath($song);
    if ($path === null) return $cache[$song] = null;
    $meta = getSongMeta($path);
    $secs = 0;
    foreach (explode(':', (string) $meta['duration']) as $part) $secs = $secs * 60 + (int) $part;
    return $cache[$song] = [
        'title'    => (string) $meta['title'] ?: pathinfo($song, PATHINFO_FILENAME),
        'artist'   => (string) $meta['artist'],
        'duration' => $secs,
    ];
}

/** API: store or update one play. Repeating a report changes nothing. */
function listenReport(array $post): void {
    $u = authRequireRealUser();
    session_write_close();
    if (empty($u['track_history'])) {
        apiResponse("success", "Listening history is off.", ["tracked" => false]);
    }
    $playId = is_string($post['play_id'] ?? null) ? $post['play_id'] : '';
    $song   = is_string($post['song'] ?? null) ? $post['song'] : '';
    if (!preg_match('/^[a-z0-9]{8,40}$/', $playId)) apiResponse("error", "Invalid play id.");
    $info = listenSongInfo($song);
    if ($info === null) apiResponse("error", "Song not found.");

    $num = fn($v) => is_numeric($v) && is_finite((float) $v) ? max(0.0, (float) $v) : 0.0;
    $now = time();
    $ago = min($num($post['ago'] ?? 0), 7 * 86400);
    // Nobody listens for longer than the time since the play started.
    $seconds = min($num($post['seconds'] ?? 0), $ago + 2);
    if ($seconds < 1) apiResponse("success", "Too short.", ["tracked" => false]);
    $needed = $info['duration'] > 0 ? min(LISTEN_COUNT_SECS, $info['duration'] / 2) : LISTEN_COUNT_SECS;

    db()->prepare('INSERT INTO plays(user_id, play_id, song, title, artist, duration, seconds, counted, started_at)
                   VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(user_id, play_id) DO UPDATE SET seconds = max(seconds, excluded.seconds),
                   counted = max(counted, excluded.counted) WHERE song = excluded.song')
        ->execute([(int) $u['id'], $playId, $song, $info['title'], $info['artist'], $info['duration'],
                   round($seconds, 1), $seconds >= $needed ? 1 : 0, $now - (int) round($ago)]);
    apiResponse("success", "ok", ["tracked" => true]);
}

/** API: totals, listening time per day or month, top songs and artists. */
function listenStats($range, $tz): void {
    $u = authRequireRealUser();
    session_write_close();
    $range = in_array($range, ['7d', '30d', '12m', 'all'], true) ? $range : '30d';
    try {
        $zone = new DateTimeZone(is_string($tz) && $tz !== '' ? $tz : date_default_timezone_get());
    } catch (Throwable $e) {
        $zone = new DateTimeZone(date_default_timezone_get());
    }
    $uid = (int) $u['id'];
    $st  = db()->prepare('SELECT MIN(started_at) FROM plays WHERE user_id = ?');
    $st->execute([$uid]);
    $first = (int) $st->fetchColumn();

    $daily = $range === '7d' || $range === '30d';
    $today = new DateTimeImmutable('today', $zone);
    $month = $today->modify('first day of this month');
    $from  = match ($range) {
        '7d'    => $today->modify('-6 days'),
        '30d'   => $today->modify('-29 days'),
        '12m'   => $month->modify('-11 months'),
        'all'   => $first ? (new DateTimeImmutable('@' . $first))->setTimezone($zone)->modify('first day of this month midnight') : $month,
    };
    $format  = $daily ? 'Y-m-d' : 'Y-m';
    $buckets = [];
    for ($d = $from; $d <= $today; $d = $d->modify($daily ? '+1 day' : '+1 month')) {
        $buckets[$d->format($format)] = 0.0;
    }

    $st = db()->prepare('SELECT started_at, seconds FROM plays WHERE user_id = ? AND started_at >= ?');
    $st->execute([$uid, $from->getTimestamp()]);
    $total = 0.0;
    foreach ($st as $row) {
        $key = (new DateTimeImmutable('@' . (int) $row['started_at']))->setTimezone($zone)->format($format);
        if (isset($buckets[$key])) $buckets[$key] += (float) $row['seconds'];
        $total += (float) $row['seconds'];
    }

    // Per song in SQL, then per artist with the current song info on top.
    $st = db()->prepare('SELECT song, MAX(title) AS title, MAX(artist) AS artist, SUM(counted) AS plays, SUM(seconds) AS seconds
                         FROM plays WHERE user_id = ? AND started_at >= ? GROUP BY song HAVING SUM(counted) > 0');
    $st->execute([$uid, $from->getTimestamp()]);
    $songs   = [];
    $artists = [];
    $plays   = 0;
    foreach ($st as $row) {
        $info = listenSongInfo((string) $row['song']);
        $song = [
            "song"    => (string) $row['song'],
            "title"   => $info['title'] ?? (string) $row['title'],
            "artist"  => $info['artist'] ?? (string) $row['artist'],
            "plays"   => (int) $row['plays'],
            "seconds" => (int) round((float) $row['seconds']),
            "exists"  => $info !== null,
        ];
        $songs[] = $song;
        $plays  += $song['plays'];
        $key = mb_strtolower(trim($song['artist']));
        if ($key === '') continue;
        $artists[$key] ??= ["artist" => $song['artist'], "plays" => 0, "seconds" => 0];
        $artists[$key]['plays']   += $song['plays'];
        $artists[$key]['seconds'] += $song['seconds'];
    }
    $order = fn($a, $b) => [$b['plays'], $b['seconds']] <=> [$a['plays'], $a['seconds']];
    usort($songs, $order);
    usort($artists, $order); // also makes it a list

    $chart = [];
    foreach ($buckets as $key => $secs) $chart[] = ["key" => (string) $key, "seconds" => (int) round($secs)];
    apiResponse("success", "ok", [
        "range"         => $range,
        "unit"          => $daily ? "day" : "month",
        "track_history" => !empty($u['track_history']),
        "member_since"  => (int) $u['created'],
        "first_play"    => $first ?: null,
        "seconds"       => (int) round($total),
        "plays"         => $plays,
        "songs"         => count($songs),
        "artists"       => count($artists),
        "chart"         => $chart,
        "top_songs"     => array_slice($songs, 0, LISTEN_TOP),
        "top_artists"   => array_slice($artists, 0, LISTEN_TOP),
    ]);
}

/** API: counted plays, newest first. $before is "next" from the previous page. */
function listenHistory($before): void {
    $u = authRequireRealUser();
    session_write_close();
    $at = PHP_INT_MAX;
    $id = PHP_INT_MAX;
    if (is_string($before) && preg_match('/^(\d{1,12})-(\d{1,15})$/', $before, $m)) {
        $at = (int) $m[1];
        $id = (int) $m[2];
    }
    $st = db()->prepare('SELECT id, song, title, artist, seconds, started_at FROM plays
                         WHERE user_id = ? AND counted = 1 AND (started_at, id) < (?, ?)
                         ORDER BY started_at DESC, id DESC LIMIT ' . (LISTEN_PAGE + 1));
    // Bound as integers: SQLite sorts every text value after every number.
    foreach ([(int) $u['id'], $at, $id] as $i => $v) $st->bindValue($i + 1, $v, PDO::PARAM_INT);
    $st->execute();
    $rows = $st->fetchAll();
    $more = count($rows) > LISTEN_PAGE;
    $rows = array_slice($rows, 0, LISTEN_PAGE);
    $list = [];
    foreach ($rows as $row) {
        $info = listenSongInfo((string) $row['song']);
        $list[] = [
            "song"    => (string) $row['song'],
            "title"   => $info['title'] ?? (string) $row['title'],
            "artist"  => $info['artist'] ?? (string) $row['artist'],
            "seconds" => (int) round((float) $row['seconds']),
            "at"      => (int) $row['started_at'],
            "exists"  => $info !== null,
        ];
    }
    $last = end($rows);
    apiResponse("success", "ok", ["plays" => $list, "next" => $more ? $last['started_at'] . '-' . $last['id'] : null]);
}

/** API: forget everything you played. */
function listenClear(): void {
    $u = authRequireRealUser();
    $st = db()->prepare('DELETE FROM plays WHERE user_id = ?');
    $st->execute([(int) $u['id']]);
    apiResponse("success", "Your listening history is cleared.", ["deleted" => $st->rowCount()]);
}
