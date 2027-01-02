<?php
/* ──────────────────────────────────────────────────────────────────────────
 * Put letters like æ, ø and å back in the names of songs uploaded with 2.3.0
 * or older, which replaced them with "__". The letters come from the tags.
 *
 *   php tools/restore-names.php            list the changes
 *   php tools/restore-names.php --apply    rename the files
 *
 * Run it as the web server's user. Playlists, favorites, listening history,
 * edited song info and caches follow the new names. The renames are saved in
 * data/renamed-<time>.json. Reload open pages afterwards.
 * ────────────────────────────────────────────────────────────────────────── */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
chdir(dirname(__DIR__));          // _includes.php works with paths relative to the app
require dirname(__DIR__) . '/_includes.php';
set_time_limit(0);

$apply = in_array('--apply', $argv, true);
if (array_diff(array_slice($argv, 1), ['--apply'])) {
    echo "Usage: php tools/restore-names.php [--apply]\n";
    exit(in_array('--help', $argv, true) ? 0 : 1);
}

/* ─────────────────────────────── New names ────────────────────────────── */
$library = musicLibrary();
$renames = []; // old key => new key
foreach ($library as $key => $path) {
    $key   = (string) $key;
    $texts = [];
    foreach ([getSongMeta($path, true), getSongMeta($path)] as $meta) { // the file's tags, then edits
        array_push($texts, $meta['title'], $meta['artist'], ...preg_split('~\s*[,;/&]\s*~u', $meta['artist']));
    }
    $name = basename($path);
    $new  = songRestoreFileName($name, $texts);
    if ($new === $name) continue;
    $newKey = substr($key, 0, strlen($key) - strlen($name)) . $new;
    if (file_exists(dirname($path) . '/' . $new) || isset($library[$newKey]) || in_array($newKey, $renames, true)) {
        echo "Skipped, the name is taken: $key → $newKey\n";
        continue;
    }
    echo "$key\n  → $newKey\n";
    $renames[$key] = $newKey;
}
if (!$renames) exit("No names to restore.\n");
if (!$apply) exit(count($renames) . " songs. Run again with --apply to rename them.\n");

/* ──────────────────────────────── Rename ──────────────────────────────── */
$files = array_merge(
    glob(PLAYLIST_DIR . '/*.json') ?: [],
    glob(PLAYLIST_DIR . '/favorites/*.json') ?: [],
    glob(SESSION_DIR . '/*.json') ?: [],
    is_file(SONGEDIT_FILE) ? [SONGEDIT_FILE] : []
);
foreach ($files as $file) {
    if (!is_writable($file)) exit("Can't write to $file. Run this as the web server's user.\n");
}

$log = dataDir() . '/renamed-' . date('Ymd-His') . '.json';
if (@file_put_contents($log, json_encode($renames, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)) === false) {
    exit("Can't write to $log.\n");
}

$db = db();
$db->exec('BEGIN IMMEDIATE');   // before the first rename: a locked database stops here

foreach ($renames as $old => $new) {
    $path   = $library[$old];
    $target = dirname($path) . '/' . basename($new);
    $caches = [[metaCacheBase($path), glob(metaCacheBase($path) . '*') ?: []],
               [LYRICS_CACHE_DIR . '/' . sha1($path), glob(LYRICS_CACHE_DIR . '/' . sha1($path) . '*') ?: []]];
    if (!@rename($path, $target)) {
        echo "Could not rename $old\n";
        unset($renames[$old]);
        continue;
    }
    if (is_file(lyricsFilePath($path)) && !file_exists(lyricsFilePath($target))) @rename(lyricsFilePath($path), lyricsFilePath($target));
    // Online info and lyrics are cached by path; tags and covers are read again
    foreach ([metaCacheBase($target), LYRICS_CACHE_DIR . '/' . sha1($target)] as $i => $base) {
        foreach ($caches[$i][1] as $file) @rename($file, $base . substr($file, strlen($caches[$i][0])));
    }
}

/** Replace old song keys in decoded JSON, as values and as array keys. */
function restoreKeys(mixed $data, array $renames): mixed {
    if (is_string($data)) return $renames[$data] ?? $data;
    if (!is_array($data)) return $data;
    $out = [];
    foreach ($data as $k => $v) $out[$renames[$k] ?? $k] = restoreKeys($v, $renames);
    return $out;
}

const RESTORE_JSON = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE;

foreach ($files as $file) {
    $fh = @fopen($file, 'r+');
    if (!$fh) {
        echo "Could not open $file\n";
        continue;
    }
    flock($fh, LOCK_EX);
    $data = json_decode((string) stream_get_contents($fh), true);
    $new  = restoreKeys($data, $renames);
    if (is_array($data) && $new !== $data) {
        if (isset($new['songs'], $new['version'])) $new['version']++; // open pages fetch the playlist again
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, json_encode($new, JSON_PRETTY_PRINT | RESTORE_JSON));
        fflush($fh);
    }
    flock($fh, LOCK_UN);
    fclose($fh);
}

foreach (['plays', 'presence'] as $table) {
    $st = $db->prepare("UPDATE $table SET song = ? WHERE song = ?");
    foreach ($renames as $old => $new) $st->execute([$new, $old]);
}
foreach ($db->query('SELECT user_id, state FROM player_state')->fetchAll() as $row) {
    // Objects stay objects: {} would come back as []
    $state = $row['state'];
    foreach ($renames as $old => $new) {
        $state = str_replace(json_encode($old, RESTORE_JSON), json_encode($new, RESTORE_JSON), $state);
    }
    if ($state !== $row['state']) {
        $db->prepare('UPDATE player_state SET state = ?, version = version + 1 WHERE user_id = ?')->execute([$state, $row['user_id']]);
    }
}
$db->exec('COMMIT');
echo count($renames) . " songs renamed. The old names are in $log.\n";
