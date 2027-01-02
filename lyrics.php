<?php
/* ──────────────────────────────────────────────────────────────────────────
 * Lyrics from a .lrc file next to the song ("Song.mp3" → "Song.lrc"), or else from
 * LRCLIB (https://lrclib.net): free, open, no API key.
 *
 * api.php?action=lyrics&song=<file name>
 * Admins edit the .lrc file from the page: lyricsEdit, lyricsSave and lyricsDelete.
 *
 * On LRCLIB, the track is identified from its ID3 tags, falling back to the file name
 * ("06_bad_spit_-_dritfrækk.mp3" → artist "bad spit", title "dritfrækk").
 * Synced (LRC) lyrics are preferred over plain ones. Every LRCLIB answer, including
 * "not found", is cached in cache/lyrics/ so a track is only looked up once.
 * Network errors and rate limiting are not cached, so the next request tries again.
 * ────────────────────────────────────────────────────────────────────────── */

const LYRICS_API          = 'https://lrclib.net/api';
const LYRICS_CACHE_DIR    = __DIR__ . '/cache/lyrics';
const LYRICS_CACHE_FORMAT = 4;            // bump to invalidate old cache entries
const LYRICS_RETRY_AFTER  = 30 * 86400;   // look a "not found" up again after 30 days
const LYRICS_MAX_DIFF     = 3;            // seconds a search result's duration may differ
const LYRICS_MAX_BYTES    = 256 * 1024;   // largest .lrc file saved from the page

/** Absolute path of a song in the library, or null. */
function lyricsSongPath($song): ?string {
    return songPath($song);
}

/** "Dritfrækk (Produced By Bad Spit)" → "Dritfrækk"; drops (prod…), [..], feat… */
function lyricsCleanTitle(string $title): string {
    $t = preg_replace('/\s*[\(\[][^\)\]]*[\)\]]/u', '', $title);
    $t = preg_replace('/\s+(?:ft\.?|feat\.?|featuring)\s+.*$/iu', '', $t);
    $t = preg_replace('/\.(mp3|m4a|ogg|oga|opus|flac|wav|aac|webm)$/iu', '', $t);
    return trim(preg_replace('/\s+/u', ' ', $t), " \t-–—_.");
}

/** The first credited artist: "A, B & C ft. D" → "A". */
function lyricsFirstArtist(string $artist): string {
    $parts = preg_split('/\s*(?:,|&|\bx\b|\band\b|\bog\b|\bft\.?|\bfeat\.?|\bfeaturing\b|\bvs\.?)\s*/iu', $artist);
    return trim($parts[0] ?? $artist);
}

/** Lower-case letters and digits only, for loose comparisons. */
function lyricsNorm(string $s): string {
    return preg_replace('/[^\p{L}\p{N}]+/u', '', mb_strtolower($s));
}

/** Artist/title guesses for a song, best first: [[artist, title], …] (artist may be "").
 *  $haystack gets everything known about the song (file name, tags), normalized. */
function lyricsCandidates(string $path, ?float &$duration, ?string &$haystack = null): array {
    $tags = [];
    $duration = null;
    try {
        $info = new wapmorgan\Mp3Info\Mp3Info($path, true);
        $tags = $info->tags ?? [];
        $duration = $info->duration ?: null;
    } catch (Throwable $e) {
    }

    $out = [];
    $add = function ($artist, $title) use (&$out) {
        $artist = trim((string) $artist);
        $title  = trim((string) $title);
        if ($title === '') return;
        $key = mb_strtolower($artist . '|' . $title);
        if (!isset($out[$key])) $out[$key] = [$artist, $title];
    };

    $tagArtist = trim((string) ($tags['artist'] ?? ''));
    $tagTitle  = trim((string) ($tags['song'] ?? ''));

    // Edited in the app (songedit.php): the best guess there is.
    $edit = function_exists('songOverride') ? songOverride($path) : [];
    if (($edit['title'] ?? '') !== '' || ($edit['artist'] ?? '') !== '') {
        $editArtist = (string) ($edit['artist'] ?? $tagArtist);
        $editTitle  = (string) ($edit['title'] ?? $tagTitle);
        $add($editArtist, $editTitle);
        $add($editArtist, lyricsCleanTitle($editTitle));
        $add(lyricsFirstArtist($editArtist), lyricsCleanTitle($editTitle));
        $tagArtist .= ' ' . $editArtist;   // for the haystack below
        $tagTitle  .= ' ' . $editTitle;
    }
    if ($tagTitle !== '') {
        $add($tagArtist, $tagTitle);
        $add($tagArtist, lyricsCleanTitle($tagTitle));
        $add(lyricsFirstArtist($tagArtist), lyricsCleanTitle($tagTitle));
    }

    // File name: drop the extension and a leading track number, "_" → " ".
    $name = pathinfo($path, PATHINFO_FILENAME);
    $name = str_replace('_', ' ', $name);
    $name = preg_replace('/^\s*\d{1,3}\s*[\.\-)]?\s+/u', '', $name);
    $name = trim(preg_replace('/\s+/u', ' ', $name));
    if (preg_match('/^(.+?)\s+[-–—]\s+(.+)$/u', $name, $m)) {
        $add($m[1], lyricsCleanTitle($m[2]));
        $add(lyricsFirstArtist($m[1]), lyricsCleanTitle($m[2]));
    } elseif (preg_match('/^(.+?)-(.+)$/u', $name, $m)) {   // "BassHunter-Tetris"
        $add(trim($m[1]), lyricsCleanTitle($m[2]));
    } else {
        $add('', lyricsCleanTitle($name));                  // just a title
    }

    $haystack = lyricsNorm(basename($path) . ' ' . $tagArtist . ' ' . $tagTitle);
    return array_values($out);
}

/** GET a LRCLIB endpoint. Returns [httpCode, decoded JSON or null]; code 0 = network error. */
function lyricsFetch(string $endpoint, array $query): array {
    $url = LYRICS_API . $endpoint . '?' . http_build_query($query);
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT        => 10,
        CURLOPT_USERAGENT      => 'mp3-web (self-hosted music player)',
        CURLOPT_HTTPHEADER     => ['Accept: application/json'],
    ]);
    $body = curl_exec($ch);
    $code = $body === false ? 0 : (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $json = is_string($body) ? json_decode($body, true) : null;
    return [$code, $json];
}

/** Parse LRC text into [[seconds, line], …] sorted by time. */
function lyricsParseLrc(string $lrc): array {
    $lines  = [];
    $offset = preg_match('/^\[offset:\s*([+-]?\d+)\s*\]/mi', $lrc, $m) ? (int) $m[1] / 1000 : 0;   // + shows the lines earlier
    foreach (preg_split('/\r\n|\r|\n/', $lrc) as $raw) {
        if (!preg_match_all('/\[(\d{1,3}):(\d{1,2}(?:[\.:]\d{1,3})?)\]/', $raw, $stamps, PREG_SET_ORDER)) continue;
        $text = trim(preg_replace('/\[[^\]]*\]|<\d{1,3}:\d{1,2}(?:[\.:]\d{1,3})?>/', '', $raw));
        foreach ($stamps as $s) {
            $lines[] = [round(max(0, (int) $s[1] * 60 + (float) str_replace(':', '.', $s[2]) - $offset), 2), $text];
        }
    }
    usort($lines, function ($a, $b) { return $a[0] <=> $b[0]; });
    return $lines;
}

/** Path of the .lrc file that belongs to a song (it may not exist). */
function lyricsFilePath(string $path): string {
    return preg_replace('/\.[^.\/\\\\]+$/', '', $path) . '.lrc';
}

/** Lyrics from the song's .lrc file, or null without one (or an empty one).
 *  Lines without times are shown as plain lyrics. */
function lyricsFromFile(string $path): ?array {
    $file = lyricsFilePath($path);
    return is_file($file) ? lyricsFromText(lyricsUtf8((string) @file_get_contents($file))) : null;
}

/** The text of a .lrc file as UTF-8, without a BOM. */
function lyricsUtf8(string $text): string {
    if (preg_match('/^(\xFF\xFE|\xFE\xFF)/', $text)) $text = mb_convert_encoding(substr($text, 2), 'UTF-8', $text[0] === "\xFF" ? 'UTF-16LE' : 'UTF-16BE');
    elseif (!mb_check_encoding($text, 'UTF-8')) $text = mb_convert_encoding($text, 'UTF-8', 'Windows-1252');
    return preg_replace('/^\x{FEFF}/u', '', $text);
}

/** The lyrics in the text of a .lrc file, or null when there are none. */
function lyricsFromText(string $text): ?array {
    $synced = lyricsParseLrc($text);
    $plain  = trim(preg_replace('/^\[(?:ti|ar|al|au|lr|by|re|tool|ve|length|offset|#):[^\]]*\][ \t]*$/mi', '', str_replace(["\r\n", "\r"], "\n", $text)));   // without [ti:…], [by:…]
    if (!$synced && $plain === '') return null;
    return [
        'found'        => true,
        'source'       => 'file',
        'instrumental' => false,
        'synced'       => $synced ?: null,
        'plain'        => $synced ? null : $plain,
    ];
}

/** The record to return/cache for a LRCLIB track (or a "not found"). */
function lyricsRecord(?array $track, array $tried): array {
    if (!$track) {
        return ['v' => LYRICS_CACHE_FORMAT, 'found' => false, 'tried' => $tried, 'checked' => time()];
    }
    $synced = trim((string) ($track['syncedLyrics'] ?? ''));
    $plain  = trim((string) ($track['plainLyrics'] ?? ''));
    return [
        'v'            => LYRICS_CACHE_FORMAT,
        'found'        => true,
        'instrumental' => !empty($track['instrumental']),
        'synced'       => $synced !== '' ? lyricsParseLrc($synced) : null,
        'plain'        => $plain !== '' ? $plain : null,
        'match'        => [
            'artist'   => (string) ($track['artistName'] ?? ''),
            'title'    => (string) ($track['trackName'] ?? ''),
            'album'    => (string) ($track['albumName'] ?? ''),
            'duration' => $track['duration'] ?? null,
            'id'       => $track['id'] ?? null,
        ],
        'checked'      => time(),
    ];
}

/** Does a LRCLIB result plausibly belong to this song? Its title must match
 *  ours exactly, or loosely when one of its artists appears in the file name
 *  or tags. (A title-only search otherwise turns up unrelated songs.) */
function lyricsResultMatches(array $r, string $title, string $haystack): bool {
    $want = lyricsNorm(lyricsCleanTitle($title));
    $got  = lyricsNorm(lyricsCleanTitle((string) ($r['trackName'] ?? '')));
    if ($want === '' || $got === '') return false;
    if ($want === $got) return true;

    $artistOk = false;
    foreach (preg_split('/\s*(?:,|&|\bx\b|\band\b|\bog\b|\bft\.?|\bfeat\.?|\bfeaturing\b|\bvs\.?)\s*/iu', (string) ($r['artistName'] ?? '')) as $a) {
        $a = lyricsNorm($a);
        if ($a === $want) return false; // our "title" is just the artist's name
        if (mb_strlen($a) >= 3 && mb_strpos($haystack, $a) !== false) { $artistOk = true; }
    }
    if (!$artistOk) return false;
    return mb_strlen($want) >= 4 && mb_strlen($got) >= 4
        && (mb_strpos($want, $got) !== false || mb_strpos($got, $want) !== false);
}

/** Pick the best search result: a matching song, duration within LYRICS_MAX_DIFF,
 *  synced lyrics first. */
function lyricsPickResult(array $results, ?float $duration, string $title, string $haystack): ?array {
    $best = null;
    $bestScore = null;
    foreach ($results as $r) {
        if (!is_array($r)) continue;
        if (!lyricsResultMatches($r, $title, $haystack)) continue;
        $hasSynced = !empty($r['syncedLyrics']);
        $hasAny    = $hasSynced || !empty($r['plainLyrics']) || !empty($r['instrumental']);
        if (!$hasAny) continue;
        $diff = ($duration && isset($r['duration'])) ? abs((float) $r['duration'] - $duration) : null;
        if ($duration && ($diff === null || $diff > LYRICS_MAX_DIFF)) continue;
        $score = ($hasSynced ? 0 : 10) + ($diff ?? 5);
        if ($bestScore === null || $score < $bestScore) {
            $best = $r;
            $bestScore = $score;
        }
    }
    return $best;
}

/** Look a song up on LRCLIB. Returns the record, or null on a network error. */
function lyricsLookup(string $path): ?array {
    $duration = null;
    $haystack = '';
    $candidates = lyricsCandidates($path, $duration, $haystack);
    $tried = [];
    $networkError = false;

    // 1. Exact lookups (artist + title + duration), best guesses first.
    if ($duration) {
        foreach ($candidates as [$artist, $title]) {
            if ($artist === '') continue;
            $tried[] = $artist . ' – ' . $title;
            [$code, $json] = lyricsFetch('/get', [
                'artist_name' => $artist,
                'track_name'  => $title,
                'duration'    => (int) round($duration),
            ]);
            if ($code !== 200 && $code !== 404) { $networkError = true; break; } // offline, rate-limited (429), server error
            if ($code === 200 && is_array($json)) {
                $hit = lyricsPickResult([$json], $duration, $title, $haystack);
                if ($hit) return lyricsRecord($hit, $tried);
            }
        }
    }

    // 2. Searches; a result must match the song's duration to be used.
    $searches = [];
    foreach ($candidates as [$artist, $title]) {
        $searches[] = [$title, $artist !== '' ? ['track_name' => $title, 'artist_name' => $artist] : ['q' => $title]];
    }
    foreach (array_slice($searches, 0, 4) as [$title, $query]) {
        [$code, $json] = lyricsFetch('/search', $query);
        if ($code !== 200 && $code !== 404) { $networkError = true; break; } // offline, rate-limited (429), server error
        if ($code === 200 && is_array($json)) {
            $hit = lyricsPickResult($json, $duration, $title, $haystack);
            if ($hit) return lyricsRecord($hit, $tried);
        }
    }

    if ($networkError) return null;
    return lyricsRecord(null, array_values(array_unique(array_map(function ($c) {
        return ($c[0] !== '' ? $c[0] . ' – ' : '') . $c[1];
    }, $candidates))));
}

/** Lyrics for a song from its .lrc file, the cache or LRCLIB. null: LRCLIB can't be reached. */
function lyricsFor(string $path): ?array {
    if ($local = lyricsFromFile($path)) return $local;

    $cacheFile = LYRICS_CACHE_DIR . '/' . sha1($path) . '.json';
    $canCache  = is_dir(LYRICS_CACHE_DIR) || @mkdir(LYRICS_CACHE_DIR, 0775, true);
    if ($canCache && is_file($cacheFile)) {
        $cached = json_decode((string) @file_get_contents($cacheFile), true);
        $fresh  = is_array($cached)
            && ($cached['v'] ?? 0) === LYRICS_CACHE_FORMAT
            && @filemtime($cacheFile) >= @filemtime($path)
            && (!empty($cached['found']) || time() - (int) ($cached['checked'] ?? 0) < LYRICS_RETRY_AFTER);
        if ($fresh) {
            $cached['cached'] = true;
            return $cached;
        }
    }

    // Looking up can take a few seconds; don't hold the PHP session lock meanwhile.
    session_write_close();
    $record = lyricsLookup($path);
    if ($record === null) return null;
    if ($canCache) {
        @file_put_contents($cacheFile, json_encode($record, JSON_UNESCAPED_UNICODE), LOCK_EX);
    }
    $record['cached'] = false;
    return $record;
}

/** API: lyrics for a song. */
function getLyrics($song): void {
    $path = lyricsSongPath($song);
    if ($path === null) apiResponse("error", "Song not found.");
    $lyrics = lyricsFor($path);
    if ($lyrics === null) apiResponse("error", "Couldn't reach LRCLIB. Try again later.");
    apiResponse("success", "ok", $lyrics);
}

/* ─────────────────────────── In the song table ────────────────────────── */
/** What is known about a song's lyrics, without looking them up: "synced", "plain",
 *  "instrumental", "none" (LRCLIB has nothing) or "" (not looked up yet).
 *  Called for every song on each page load, so it reads as little as it can. */
function lyricsState(string $path): string {
    static $folders = [];
    $songTime = (int) @filemtime($path);
    $file   = lyricsFilePath($path);
    $folder = dirname($file);
    $folders[$folder] ??= array_flip(preg_grep('/\.lrc$/', @scandir($folder) ?: []));
    if (isset($folders[$folder][basename($file)]) && $own = lyricsFromFile($path)) return $own['synced'] ? 'synced' : 'plain';

    // The start of the record (see lyricsRecord) tells enough
    $cacheFile = LYRICS_CACHE_DIR . '/' . sha1($path) . '.json';
    if (!is_file($cacheFile) || filemtime($cacheFile) < $songTime) return '';
    $start = (string) @file_get_contents($cacheFile, false, null, 0, 120);
    if (!str_starts_with($start, '{"v":' . LYRICS_CACHE_FORMAT . ',')) return '';
    if (str_contains($start, '"synced":[[')) return 'synced';
    if (str_contains($start, '"plain":"')) return 'plain';
    return str_contains($start, '"instrumental":true') ? 'instrumental' : 'none';
}

/* ──────────────────────────────── Editing ─────────────────────────────── */
/** Identifies the .lrc file's content, so that a save doesn't undo someone else's. "" without a file. */
function lyricsVersion(string $file): string {
    if (!is_file($file)) return '';
    $hash = @sha1_file($file);
    if ($hash === false) apiResponse("error", "The song has a lyrics file, but the web server can't read it.");
    return $hash;
}

/** Lyrics as the text of a .lrc file. */
function lyricsToText(array $lyrics): string {
    if (empty($lyrics['synced'])) return (string) ($lyrics['plain'] ?? '');
    return implode("\n", array_map(function ($line) {
        $cs = (int) round($line[0] * 100);
        return sprintf('[%02d:%02d.%02d]%s', intdiv($cs, 6000), intdiv($cs, 100) % 60, $cs % 100, $line[1]);
    }, $lyrics['synced']));
}

/** API: the text to edit: the song's .lrc file, or else what LRCLIB has. */
function lyricsEditInfo($song): void {
    $path = lyricsSongPath($song);
    if ($path === null) apiResponse("error", "Song not found.");
    $file    = lyricsFilePath($path);
    $version = lyricsVersion($file);
    if ($version !== '') {
        $text = str_replace(["\r\n", "\r"], "\n", lyricsUtf8((string) @file_get_contents($file)));
        apiResponse("success", "ok", ["text" => $text, "source" => "file", "version" => $version, "name" => basename($file), "state" => lyricsState($path)]);
    }
    $found = lyricsFor($path);
    $text  = lyricsToText($found ?? []);
    apiResponse("success", "ok", [
        "text"    => $text,
        "source"  => $found === null ? "unreachable" : ($text !== '' ? "lrclib" : "none"),
        "version" => "",
        "name"    => basename($file),
        "state"   => lyricsState($path),
    ]);
}

/** The .lrc file's path, when nobody changed the file since $version. Else an API error. */
function lyricsCheckVersion(string $path, $version): string {
    $file = lyricsFilePath($path);
    if (lyricsVersion($file) !== (string) $version) {
        apiResponse("error", "The lyrics were changed by someone else since you opened them.", ["conflict" => true, "version" => lyricsVersion($file)]);
    }
    return $file;
}

/** API: write the song's .lrc file. The music file isn't touched. */
function lyricsSave($song, $text, $version): void {
    $path = lyricsSongPath($song);
    if ($path === null) apiResponse("error", "Song not found.");
    $text = is_string($text) ? $text : '';
    if (!mb_check_encoding($text, 'UTF-8')) apiResponse("error", "The text isn't valid UTF-8.");
    if (strlen($text) > LYRICS_MAX_BYTES) apiResponse("error", "That's too long for lyrics.");
    $text   = rtrim(str_replace(["\r\n", "\r"], "\n", $text)) . "\n";
    $lyrics = lyricsFromText($text);
    if (!$lyrics) apiResponse("error", "There are no lyrics in the text.");

    $file = lyricsCheckVersion($path, $version);
    // A new file in its place: also works when another user owns the old one, and is never half written
    $temp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
    $mode = is_file($file) ? fileperms($file) & 0777 : null;
    $done = @file_put_contents($temp, $text) === strlen($text);
    if ($done && $mode !== null) @chmod($temp, $mode);
    if (!$done || !@rename($temp, $file)) {
        @unlink($temp);
        apiResponse("error", "Couldn't write the lyrics file. Check that the song's folder is writable by the web server.");
    }
    // With times on some lines, only those are shown
    $untimed = $lyrics['synced'] ? count(preg_grep('/^\s*(?!\[[a-z#]+:|\[\d{1,3}:\d)\S/i', explode("\n", $text))) : 0;
    $note = $untimed ? " $untimed " . ($untimed === 1 ? "line has" : "lines have") . " no time, and won't be shown until you add one." : "";
    apiResponse("success", "Lyrics saved.$note", ["lyrics" => $lyrics, "state" => $lyrics['synced'] ? 'synced' : 'plain']);
}

/** API: move the song's .lrc file to deleted/. */
function lyricsDelete($song, $version): void {
    $path = lyricsSongPath($song);
    if ($path === null) apiResponse("error", "Song not found.");
    $file = lyricsCheckVersion($path, $version);
    if (!is_file($file)) apiResponse("error", "The song has no lyrics file.");
    $dir = 'deleted';
    if (!is_dir($dir)) @mkdir($dir, 0755, true);
    $name   = basename($file, '.lrc');
    $target = "$dir/$name.lrc";
    for ($n = 2; file_exists($target); $n++) $target = "$dir/$name ($n).lrc";
    $moved = @rename($file, $target);
    clearstatcache();
    if ($moved && is_file($file)) {   // to another disk, rename() copies, and may fail to remove the old one
        @unlink($target);
        $moved = false;
    }
    if (!$moved) {
        apiResponse("error", "The lyrics file could not be moved. Check that its folder and <code>deleted</code> are writable by the web server.");
    }
    apiResponse("success", "Lyrics file deleted.", ["state" => lyricsState($path)]);
}
