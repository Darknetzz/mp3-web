<?php

/* ────────────────────────────────────────────────────────────────────────── */
/*                                  Playlists                                 */
/* ────────────────────────────────────────────────────────────────────────── */
// One JSON file per playlist in PLAYLIST_DIR. Songs are stored by song key.
// Songs whose file is gone stay in the list (reported as missing) so they come
// back if the file is restored.
//
// Each playlist has an "owner" (user id) and is private unless "shared" (all
// users can see and play it) and, when shared, "collab" (all users can edit).
// Favorites are per user: the id "favorites" always means *your* Favorites,
// stored in playlists/favorites/<user id>.json. Without accounts (user id 0)
// everything is shared like before.
//
// "wanted" lists songs of an import that aren't in the library yet:
// [{ id, title, artists, seconds, after }]. "after" is the song it came after,
// null for the start. playlistFillWanted() puts each in its place once a
// matching file turns up.

const PLAYLIST_DIR       = __DIR__ . '/playlists';
const PLAYLIST_FAVORITES = 'favorites';
const PLAYLIST_NAME_MAX  = 60;
const PLAYLIST_SONGS_MAX = 5000;
const PLAYLIST_IMPORT_MAX_BYTES = 1048576;
const PLAYLIST_DESC_MAX  = 300;
const PLAYLIST_IMAGE_SIZE = 512;
// Sidebar order and pins, per user (users.playlist_layout). Without accounts
// they are kept in this file. Not a playlist: its name isn't a valid id.
const PLAYLIST_LAYOUT    = PLAYLIST_DIR . '/_layout.json';

/* ─────────────────────────────── Helpers ────────────────────────────────── */
function playlistValidId($id): bool {
    return is_string($id) && ($id === PLAYLIST_FAVORITES || preg_match('/^[a-f0-9]{8}$/', $id) === 1);
}

function playlistPath(string $id): string {
    if ($id === PLAYLIST_FAVORITES) return playlistFavoritesPath(currentUserId());
    return PLAYLIST_DIR . '/' . $id . '.json';
}

/** A user's Favorites file (the old shared file without accounts). */
function playlistFavoritesPath(int $userId): string {
    return $userId > 0 ? PLAYLIST_DIR . '/favorites/' . $userId . '.json' : PLAYLIST_DIR . '/' . PLAYLIST_FAVORITES . '.json';
}

/* ─────────────────────────────── Access ─────────────────────────────────── */
/** Owner of a playlist; playlists from before accounts belong to the first admin. */
function playlistOwner(array $p): int {
    return isset($p['owner']) ? (int) $p['owner'] : userFirstAdminId();
}

/** Can the current user "view", "edit" or "own" (delete, share) this playlist? */
function playlistCan(array $p, string $what): bool {
    $uid = currentUserId();
    if ($uid <= 0 || ($p['id'] ?? '') === PLAYLIST_FAVORITES) return true;
    $mine = playlistOwner($p) === $uid;
    if ($mine) return true;
    $shared = !empty($p['shared']);
    if ($what === 'view') return $shared;
    if ($what === 'edit') return $shared && !empty($p['collab']);
    return false;
}

/** Remember why playlistWithLock() gave up, for playlistNotFound(). */
function playlistDenied(?string $what = null): ?string {
    static $denied = null;
    if (func_num_args() > 0) $denied = $what;
    return $denied;
}

/** A deleted user's private playlists go; their shared ones pass to $heirId. */
function playlistsOfDeletedUser(int $userId, int $heirId): void {
    foreach (glob(PLAYLIST_DIR . '/*.json') ?: [] as $file) {
        $p = json_decode((string) @file_get_contents($file), true);
        if (!is_array($p) || !isset($p['id']) || !playlistValidId($p['id']) || playlistOwner($p) !== $userId) continue;
        if (!empty($p['shared'])) {
            $p['owner'] = $heirId;
            @file_put_contents($file, json_encode($p, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), LOCK_EX);
        } else {
            @unlink($file);
            playlistRemoveImageFiles($p['id']);
        }
    }
    @unlink(playlistFavoritesPath($userId));
}

function playlistEnsureDir(): void {
    if (!is_dir(PLAYLIST_DIR)) {
        if (!@mkdir(PLAYLIST_DIR, 0775, true)) {
            apiResponse("error", "The playlists folder could not be created. Check that the app folder is writable.");
        }
        @chmod(PLAYLIST_DIR, 0775); // group-writable regardless of umask
    } elseif ((fileperms(PLAYLIST_DIR) & 0020) === 0) {
        @chmod(PLAYLIST_DIR, 0775); // fix folders created before this (owner only)
    }
    if (!is_writable(PLAYLIST_DIR)) {
        apiResponse("error", "The folder <code>playlists/</code> is not writable by the web server.");
    }
    if (currentUserId() > 0 && !is_dir(PLAYLIST_DIR . '/favorites')) {
        @mkdir(PLAYLIST_DIR . '/favorites', 0775, true);
        @chmod(PLAYLIST_DIR . '/favorites', 0775);
    }
}

function playlistCleanName($name): string {
    $name = trim(preg_replace('/\s+/u', ' ', (string) $name));
    return mb_substr($name, 0, PLAYLIST_NAME_MAX);
}

/** Description: plain text, line breaks kept (at most one blank line in a row). */
function playlistCleanDescription($text): string {
    $text = str_replace(["\r\n", "\r"], "\n", (string) $text);
    $text = preg_replace('/[^\S\n]+/u', ' ', $text);
    $text = preg_replace('/ *\n */u', "\n", $text);
    $text = preg_replace('/\n{3,}/', "\n\n", trim($text));
    return mb_substr($text, 0, PLAYLIST_DESC_MAX);
}

function playlistImagePath(string $id, string $ext): string {
    if ($id === PLAYLIST_FAVORITES && currentUserId() > 0) {
        return PLAYLIST_DIR . '/favorites/' . currentUserId() . '.' . $ext;
    }
    return PLAYLIST_DIR . '/' . $id . '.' . $ext;
}

function playlistRemoveImageFiles(string $id): void {
    foreach (array_keys(SQUARE_IMAGE_TYPES) as $ext) {
        $path = playlistImagePath($id, $ext);
        if (is_file($path)) @unlink($path);
    }
    if ($src = playlistImageSourcePath($id)) @unlink($src);
}

/** The original a playlist's image was cut from, or null. */
function playlistImageSourcePath(string $id): ?string {
    foreach (CROP_SOURCE_TYPES as $ext) {
        if (is_file($path = playlistImagePath($id, "src.$ext"))) return $path;
    }
    return null;
}

/* ─────────────────────────────── Layout ─────────────────────────────────── */
/** ["order" => [ids], "pinned" => [ids]] */
function playlistLayout(): array {
    if (currentUserId() > 0) {
        $raw = userJson(userRow(currentUserId()), 'playlist_layout');
    } else {
        $raw = is_file(PLAYLIST_LAYOUT) ? json_decode((string) @file_get_contents(PLAYLIST_LAYOUT), true) : null;
    }
    $data = ["order" => [], "pinned" => []];
    foreach (["order", "pinned"] as $key) {
        foreach ((array) ($raw[$key] ?? []) as $id) {
            if (playlistValidId($id) && $id !== PLAYLIST_FAVORITES && !in_array($id, $data[$key], true)) $data[$key][] = $id;
        }
    }
    return $data;
}

/** Read-modify-write the layout under a lock; $fn gets and returns the layout. */
function playlistUpdateLayout(callable $fn): array {
    if (currentUserId() > 0) {
        $db = db();
        $db->exec('BEGIN IMMEDIATE');
        $layout = $fn(playlistLayout());
        $layout = ["order" => array_values($layout['order']), "pinned" => array_values($layout['pinned'])];
        userUpdate(currentUserId(), ['playlist_layout' => json_encode($layout)]);
        $db->exec('COMMIT');
        return $layout;
    }
    playlistEnsureDir();
    $fh = @fopen(PLAYLIST_LAYOUT, 'c+');
    if (!$fh) {
        apiResponse("error", "Could not save the playlist order.");
    }
    flock($fh, LOCK_EX);
    $layout = $fn(playlistLayout());
    $layout = ["order" => array_values($layout['order']), "pinned" => array_values($layout['pinned'])];
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, json_encode($layout, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    fflush($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    return $layout;
}

/** Song key as stored: "/" separators, no leading slash, no "." / ".." parts. */
function playlistCleanKey(string $song): string {
    $parts = array_filter(explode('/', str_replace('\\', '/', $song)), function ($part) {
        return $part !== '' && $part !== '.' && $part !== '..';
    });
    return implode('/', $parts);
}

/** Normalise a list of song keys (de-duplicated). */
function playlistCleanSongs($songs): array {
    if (is_string($songs)) {
        $decoded = json_decode($songs, true);
        $songs = is_array($decoded) ? $decoded : [$songs];
    }
    $clean = [];
    foreach ((array) $songs as $song) {
        if (!is_string($song)) continue;
        $song = playlistCleanKey($song);
        if ($song === '') continue;
        if (!in_array($song, $clean, true)) $clean[] = $song;
        if (count($clean) >= PLAYLIST_SONGS_MAX) break;
    }
    return $clean;
}

/** Summary sent to the browser. */
function playlistView(array $p): array {
    $library = musicLibrary();
    $missing = array_values(array_filter($p['songs'], function ($s) use ($library) { return !isset($library[$s]); }));
    return [
        "id"      => $p['id'],
        "name"    => $p['name'],
        "version" => (int) $p['version'],
        "songs"   => array_values($p['songs']),
        "count"   => count($p['songs']) - count($missing),
        "missing" => $missing,
        "wanted"  => count($p['wanted'] ?? []), // the list itself: playlistWanted
        "cover_songs" => empty($p['image']) ? playlistCoverSongs($p['songs'], $library) : [],
        "updated" => $p['updated'] ?? null,
        "description" => (string) ($p['description'] ?? ''),
        // Cache-busting token for the image URL, or null without an image
        "image"   => !empty($p['image']) ? (string) ($p['imageVersion'] ?? '1') : null,
        // Where the image's square is in the original (imagecrop.js)
        "image_crop" => $p['imageCrop'] ?? null,
    ] + playlistAccessView($p);
}

/** The first four songs with a cover, for the playlist's cover mosaic. */
function playlistCoverSongs(array $songs, array $library): array {
    $found = [];
    foreach ($songs as $song) {
        if (!isset($library[$song]) || !songHasCover($library[$song])) continue;
        $found[] = $song;
        if (count($found) === 4) break;
    }
    return $found;
}

/* ───────────────────────────── Missing songs ────────────────────────────── */
/** One song as sent by an import, or null when it makes no sense. */
function playlistCleanWanted($w): ?array {
    $text = fn($s) => is_scalar($s) ? mb_substr(trim(preg_replace('/\s+/u', ' ', mb_scrub((string) $s, 'UTF-8'))), 0, 300) : '';
    // A Spotify id, or a made-up one for a local file in a Spotify playlist
    if (!is_array($w) || !is_string($w['id'] ?? null) || !preg_match('/^(?:[A-Za-z0-9]{22}|local-[a-f0-9]{16})$/D', $w['id'])) return null;
    $title = $text($w['title'] ?? '');
    if ($title === '') return null;
    return [
        "id"      => $w['id'],
        "title"   => $title,
        "artists" => array_values(array_filter(array_map($text, array_slice((array) ($w['artists'] ?? []), 0, 20)), fn($a) => $a !== '')),
        "seconds" => max(0, min(86400, (int) (is_numeric($w['seconds'] ?? null) ? $w['seconds'] : 0))),
    ];
}

/** Put $song in the place of the wanted song $wantedId and take that off the list. */
function playlistPlaceWanted(array $p, string $wantedId, string $song): array {
    $i = array_search($wantedId, array_column($p['wanted'] ?? [], 'id'), true);
    if ($i === false) return $p;
    $after = $p['wanted'][$i]['after'] ?? null;
    if (!in_array($song, $p['songs'], true)) {
        if (count($p['songs']) >= PLAYLIST_SONGS_MAX) return $p;
        $at = $after === null ? -1 : array_search($after, $p['songs'], true);
        array_splice($p['songs'], $at === false ? count($p['songs']) : $at + 1, 0, [$song]);
        // The missing songs that follow this one come after it now
        for ($j = $i + 1; $j < count($p['wanted']); $j++) {
            if (($p['wanted'][$j]['after'] ?? null) === $after) $p['wanted'][$j]['after'] = $song;
        }
    }
    array_splice($p['wanted'], $i, 1);
    if (!$p['wanted']) unset($p['wanted']);
    return $p;
}

/** Fill in the missing songs that surely are in the library now.
 *  Returns the playlist, or null when nothing changed (or it can't be edited). */
function playlistFillWanted(string $id): ?array {
    $filled = false;
    $p = playlistWithLock($id, function ($p) use (&$filled) {
        if ($p === null) return null;
        $left = count($p['wanted'] ?? []);
        foreach ($p['wanted'] ?? [] as $w) {
            $m = songMatch($w['title'], $w['artists'], $w['seconds']);
            if ($m['status'] === 'sure') $p = playlistPlaceWanted($p, $w['id'], $m['candidates'][0]['song']);
        }
        $filled = count($p['wanted'] ?? []) < $left;
        if (!$filled) return null;
        $p['version']++;
        return $p;
    });
    return $filled ? $p : null;
}

/** After an upload: fill in every playlist the user can edit. Returns [{ id, name, count }]. */
function playlistsFillWanted(): array {
    $filled = [];
    foreach (playlistsVisible() as $p) {
        if (empty($p['wanted']) || !playlistCan($p, 'edit')) continue;
        if (!$filled) musicLibrary(true); // with the new files
        $new = playlistFillWanted($p['id']);
        if ($new) $filled[] = ["id" => $p['id'], "name" => $new['name'], "count" => count($p['wanted']) - count($new['wanted'] ?? [])];
    }
    return $filled;
}

/** When a playlist is opened: fill it in, unless the library is the same as last time. */
function playlistFillOnOpen(array $p): array {
    if (empty($p['wanted']) || !playlistCan($p, 'edit')) return $p;
    $dir  = __DIR__ . '/cache/wanted';
    $seen = $dir . '/' . sha1(playlistPath($p['id']));
    $now  = hash('xxh128', implode("\n", array_keys(musicLibrary())) . '|' . (int) @filemtime(SONGEDIT_FILE));
    if (@file_get_contents($seen) === $now) return $p;
    $new = playlistFillWanted($p['id']);
    if (is_dir($dir) || @mkdir($dir, 0775, true)) @file_put_contents($seen, $now);
    return $new ? ["id" => $p['id']] + $new : $p;
}

/** API: a playlist's missing songs, with the songs that may be them. */
function playlistWanted($id): void {
    $p = playlistRead(playlistRequireId($id));
    if ($p === null) playlistNotFound();
    $list = array_map(fn($w) => $w + ["candidates" => songMatch($w['title'], $w['artists'], $w['seconds'])['candidates']], $p['wanted'] ?? []);
    apiResponse("success", "ok", ["id" => $p['id'], "can_edit" => playlistCan($p, 'edit'), "wanted" => $list]);
}

/** API: use a library song for a missing one, or with $song null take it off the list. */
function playlistWantedSettle($id, $wantedId, ?string $song): void {
    $id = playlistRequireId($id);
    $wantedId = (string) $wantedId;
    if ($song !== null && !isset(musicLibrary()[$song])) apiResponse("error", "That song isn't in the library.");
    $found = false;
    $p = playlistWithLock($id, function ($p) use ($wantedId, $song, &$found) {
        if ($p === null) return null;
        $i = array_search($wantedId, array_column($p['wanted'] ?? [], 'id'), true);
        if ($i === false) return null;
        $found = true;
        if ($song !== null) {
            $p = playlistPlaceWanted($p, $wantedId, $song);
        } else {
            array_splice($p['wanted'], $i, 1);
            if (!$p['wanted']) unset($p['wanted']);
        }
        $p['version']++;
        return $p;
    });
    if ($p === null) playlistNotFound();
    // Settled in another tab, or filled in by itself: the answer has the current playlist
    apiResponse("success", !$found ? "That song was already taken off the list." : ($song !== null ? "Added to the playlist." : "Taken off the list."), playlistView($p));
}

/**
 * API: save an import. $json: { playlist, name, items: [{ id, title, artists, seconds, song }] }
 * with the items in order. song: the library song to use; without one the item
 * goes on the missing list. playlist: '' makes a new one called name.
 */
function playlistImportItems($json): void {
    $in    = is_string($json) ? json_decode($json, true) : null;
    $items = is_array($in) && is_array($in['items'] ?? null) ? array_slice($in['items'], 0, PLAYLIST_SONGS_MAX) : [];
    if (!$items) apiResponse("error", "There is nothing to import.");
    $id   = is_string($in['playlist'] ?? null) ? $in['playlist'] : '';
    $name = playlistCleanName(is_scalar($in['name'] ?? null) ? $in['name'] : '');
    $new  = $id === '';
    if ($new) {
        if ($name === '') apiResponse("error", "Give the playlist a name.");
        playlistEnsureDir();
        do {
            $id = bin2hex(random_bytes(4));
        } while (file_exists(playlistPath($id)));
    } else {
        $id = playlistRequireId($id);
    }
    $library = musicLibrary();
    $added = $waiting = 0;
    $p = playlistWithLock($id, function ($p) use ($id, $name, $new, $items, $library, &$added, &$waiting) {
        if ($new) $p = playlistNew($id, $name);
        if ($p === null) return null;
        $has    = array_flip($p['songs']);
        $wanted = array_column($p['wanted'] ?? [], null, 'id');
        $after  = $p['songs'] ? end($p['songs']) : null;
        foreach ($items as $item) {
            $song = is_array($item) && is_string($item['song'] ?? null) ? $item['song'] : '';
            if ($song !== '' && isset($library[$song])) {
                if (!isset($has[$song])) {
                    if (count($p['songs']) >= PLAYLIST_SONGS_MAX) continue;
                    $p['songs'][] = $song;
                    $has[$song] = true;
                    $added++;
                }
                $after = $song;
                if (is_string($item['id'] ?? null)) unset($wanted[$item['id']]);
                continue;
            }
            $w = playlistCleanWanted($item);
            if ($w === null || isset($wanted[$w['id']]) || count($wanted) >= PLAYLIST_SONGS_MAX) continue;
            $wanted[$w['id']] = $w + ["after" => $after];
            $waiting++;
        }
        $p['wanted'] = array_values($wanted);
        if (!$p['wanted']) unset($p['wanted']);
        if (!$new) $p['version']++;
        return $p;
    }, $new);
    if ($p === null) playlistNotFound();
    $msg = "Added $added song" . ($added === 1 ? "" : "s") . " to <code>" . htmlspecialchars($p['name'], ENT_QUOTES, 'UTF-8') . "</code>"
         . ($waiting ? ", $waiting missing" : "") . ".";
    apiResponse("success", $msg, playlistView($p) + ["added" => $added, "waiting" => $waiting]);
}

/** Ownership and sharing, as the browser sees it. */
function playlistAccessView(array $p): array {
    $fav   = ($p['id'] ?? '') === PLAYLIST_FAVORITES;
    $owner = $fav ? currentUserId() : playlistOwner($p);
    $mine  = currentUserId() <= 0 || $owner === currentUserId();
    return [
        "mine"       => $mine,
        "owner_name" => $mine ? null : (userNames()[$owner] ?? "Someone"),
        "shared"     => !$fav && !empty($p['shared']),
        "collab"     => !$fav && !empty($p['shared']) && !empty($p['collab']),
        "can_edit"   => playlistCan($p, 'edit'),
    ];
}

function playlistNew(string $id, string $name, array $songs = []): array {
    $now = date('c');
    $p = ["id" => $id, "name" => $name, "created" => $now, "updated" => $now, "version" => 1, "songs" => $songs];
    if ($id !== PLAYLIST_FAVORITES && currentUserId() > 0) {
        $p += ["owner" => currentUserId(), "shared" => false, "collab" => false];
    }
    return $p;
}

/**
 * Read-modify-write a playlist under an exclusive lock. $fn receives the
 * playlist (or null) and returns the new playlist array, false to delete,
 * or null to leave it unchanged. Returns the resulting playlist (or null).
 */
function playlistWithLock(string $id, callable $fn, bool $create = false, string $need = 'edit') {
    playlistEnsureDir();
    playlistDenied(null);
    $path = playlistPath($id);
    if (!$create && !is_file($path) && $id !== PLAYLIST_FAVORITES) {
        return null;
    }
    $fh = @fopen($path, 'c+');
    if (!$fh) {
        apiResponse("error", "Could not open the playlist.");
    }
    flock($fh, LOCK_EX);
    $raw  = stream_get_contents($fh);
    $data = $raw ? json_decode($raw, true) : null;
    if (!is_array($data) || !isset($data['songs'])) {
        $data = ($id === PLAYLIST_FAVORITES) ? playlistNew(PLAYLIST_FAVORITES, "Favorites") : null;
    }

    if ($data !== null && !$create && !playlistCan($data, $need)) {
        // Hidden playlists look missing; visible ones say why they can't change.
        playlistDenied(playlistCan($data, 'view') ? $need : 'view');
        flock($fh, LOCK_UN);
        fclose($fh);
        return null;
    }

    $result = $fn($data);

    if ($result === false) {
        flock($fh, LOCK_UN);
        fclose($fh);
        @unlink($path);
        return null;
    }
    if (is_array($result)) {
        $result['updated'] = date('c');
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
        fflush($fh);
        $data = $result;
    } elseif ($data === null) {
        // Nothing to keep: don't leave an empty file behind.
        flock($fh, LOCK_UN);
        fclose($fh);
        if (filesize($path) === 0) @unlink($path);
        return null;
    }
    flock($fh, LOCK_UN);
    fclose($fh);
    return $data;
}

function playlistRequireId($id): string {
    $id = (string) $id;
    if (!playlistValidId($id)) {
        apiResponse("error", "That playlist id is not valid.");
    }
    return $id;
}

function playlistNotFound(): void {
    $denied = playlistDenied();
    if ($denied === 'edit') {
        apiResponse("error", "Only the owner can change this playlist.");
    }
    if ($denied === 'own') {
        apiResponse("error", "Only the owner can do that.");
    }
    apiResponse("error", "Playlist not found. It may have been deleted.");
}

/** Read a playlist the current user may see, or null. */
function playlistRead(string $id): ?array {
    $path = playlistPath($id);
    $p = is_file($path) ? json_decode((string) @file_get_contents($path), true) : null;
    if (!is_array($p) || !isset($p['songs'])) {
        return $id === PLAYLIST_FAVORITES ? playlistNew(PLAYLIST_FAVORITES, "Favorites") : null;
    }
    $p['id'] = $id;
    return playlistCan($p, 'view') ? $p : null;
}

/** Every playlist the current user may see, Favorites included. */
function playlistsVisible(): array {
    $lists = [];
    foreach (glob(PLAYLIST_DIR . '/*.json') ?: [] as $file) {
        $p = json_decode((string) @file_get_contents($file), true);
        if (!is_array($p) || !isset($p['id'], $p['songs']) || !playlistValidId($p['id']) || $p['id'] === PLAYLIST_FAVORITES) continue;
        if (!playlistCan($p, 'view')) continue;
        $lists[] = $p;
    }
    $lists[] = playlistRead(PLAYLIST_FAVORITES);
    return $lists;
}

/* ─────────────────────────────── Actions ────────────────────────────────── */
function listPlaylists(): void {
    $lists = [];
    foreach (playlistsVisible() as $p) {
        $view = playlistView($p);
        unset($view['songs']);
        $view['missing'] = count($view['missing']);
        $lists[] = $view;
    }
    // Favorites first, then pinned playlists, then the rest; each group in the
    // saved order, with playlists that aren't in it yet (new ones) last by name.
    $layout = playlistLayout();
    $rank   = array_flip($layout['order']);
    foreach ($lists as &$view) {
        $view['pinned'] = in_array($view['id'], $layout['pinned'], true);
    }
    unset($view);
    usort($lists, function ($a, $b) use ($rank) {
        if ($a['id'] === PLAYLIST_FAVORITES) return -1;
        if ($b['id'] === PLAYLIST_FAVORITES) return 1;
        if ($a['pinned'] !== $b['pinned']) return $a['pinned'] ? -1 : 1;
        $ra = $rank[$a['id']] ?? PHP_INT_MAX;
        $rb = $rank[$b['id']] ?? PHP_INT_MAX;
        if ($ra !== $rb) return $ra <=> $rb;
        return strcasecmp($a['name'], $b['name']);
    });
    apiResponse("success", count($lists) . " playlist(s).", ["playlists" => $lists]);
}

/** Playlists (id + name) that contain $song, Favorites first. */
function playlistsContaining(string $song): array {
    $found = [];
    foreach (playlistsVisible() as $p) {
        if (in_array($song, (array) $p['songs'], true)) {
            $found[] = ["id" => $p['id'], "name" => (string) ($p['name'] ?? '')];
        }
    }
    usort($found, function ($a, $b) {
        if ($a['id'] === PLAYLIST_FAVORITES) return -1;
        if ($b['id'] === PLAYLIST_FAVORITES) return 1;
        return strcasecmp($a['name'], $b['name']);
    });
    return $found;
}

function getPlaylist($id): void {
    $id = playlistRequireId($id);
    $p = playlistRead($id);
    if ($p === null) playlistNotFound();
    apiResponse("success", "ok", playlistView(playlistFillOnOpen($p)));
}

/** Totals for the playlist info dialog: playing time, size, file types, longest and shortest song. */
function playlistInfo($id): void {
    $id = playlistRequireId($id);
    $p = playlistRead($id);
    if ($p === null) playlistNotFound();
    $saved   = is_file(playlistPath($id));
    $library = musicLibrary();
    $count = $seconds = $timed = $bytes = 0;
    $formats = [];
    $longest = $shortest = null;
    foreach ($p['songs'] as $song) {
        if (!isset($library[$song])) continue;
        $path = $library[$song];
        $count++;
        $size   = (int) @filesize($path);
        $bytes += $size;
        $type   = strtoupper(pathinfo($path, PATHINFO_EXTENSION));
        $formats[$type] ??= ["type" => $type, "count" => 0, "bytes" => 0];
        $formats[$type]["count"]++;
        $formats[$type]["bytes"] += $size;

        $meta = getSongMeta($path);
        [$min, $sec] = array_map('intval', explode(':', $meta['duration'])) + [0, 0];
        $length = $min * 60 + $sec;
        if ($length <= 0) continue; // unreadable: no known length
        $timed++;
        $seconds += $length;
        $entry = ["song" => $song, "title" => $meta['title'] !== '' ? $meta['title'] : pathinfo($song, PATHINFO_FILENAME), "seconds" => $length];
        if ($longest === null || $length > $longest["seconds"]) $longest = $entry;
        if ($shortest === null || $length < $shortest["seconds"]) $shortest = $entry;
    }
    usort($formats, function ($a, $b) { return $b["count"] <=> $a["count"]; });
    apiResponse("success", "ok", [
        "id"       => $id,
        "count"    => $count,
        "missing"  => count($p['songs']) - $count,
        "wanted"   => count($p['wanted'] ?? []),
        "seconds"  => $seconds,
        "timed"    => $timed, // songs with a known length
        "bytes"    => $bytes,
        "formats"  => $formats,
        "longest"  => $longest,
        "shortest" => $shortest,
        // Favorites without a file yet: no dates
        "created"  => $saved ? $p['created'] ?? null : null,
        "updated"  => $saved ? $p['updated'] ?? null : null,
    ]);
}

/** Share a playlist with everyone (read-only, or editable with $collab). Owner only. */
function setPlaylistSharing($id, $shared, $collab): void {
    $id = playlistRequireId($id);
    if ($id === PLAYLIST_FAVORITES) {
        apiResponse("error", "Favorites are your own and can't be shared.");
    }
    $shared = filter_var($shared, FILTER_VALIDATE_BOOLEAN);
    $collab = $shared && filter_var($collab, FILTER_VALIDATE_BOOLEAN);
    $p = playlistWithLock($id, function ($p) use ($shared, $collab) {
        if ($p === null) return null;
        $p['owner']  = playlistOwner($p);
        $p['shared'] = $shared;
        $p['collab'] = $collab;
        $p['version']++;
        return $p;
    }, false, 'own');
    if ($p === null) playlistNotFound();
    $msg = !$shared ? "Only you can see this playlist now." : ($collab ? "Shared: everyone can see and edit it." : "Shared: everyone can see and play it.");
    apiResponse("success", $msg, playlistView($p));
}

function createPlaylist($name, $songs = [], $description = ''): void {
    $name = playlistCleanName($name);
    $description = playlistCleanDescription($description);
    if ($name === '') {
        apiResponse("error", "Give the playlist a name.");
    }
    playlistEnsureDir();
    do {
        $id = bin2hex(random_bytes(4));
    } while (file_exists(playlistPath($id)));
    $songs = playlistCleanSongs($songs);
    $p = playlistWithLock($id, function () use ($id, $name, $songs, $description) {
        $p = playlistNew($id, $name, $songs);
        if ($description !== '') $p['description'] = $description;
        return $p;
    }, true);
    apiResponse("success", "Created <code>" . htmlspecialchars($name, ENT_QUOTES, 'UTF-8') . "</code>.", playlistView($p));
}

function renamePlaylist($id, $name): void {
    $id = playlistRequireId($id);
    if ($id === PLAYLIST_FAVORITES) {
        apiResponse("error", "Favorites can't be renamed.");
    }
    $name = playlistCleanName($name);
    if ($name === '') {
        apiResponse("error", "Give the playlist a name.");
    }
    $p = playlistWithLock($id, function ($p) use ($name) {
        if ($p === null) return null;
        $p['name'] = $name;
        $p['version']++;
        return $p;
    });
    if ($p === null) playlistNotFound();
    apiResponse("success", "Renamed to <code>" . htmlspecialchars($name, ENT_QUOTES, 'UTF-8') . "</code>.", playlistView($p));
}

function deletePlaylist($id): void {
    $id = playlistRequireId($id);
    if ($id === PLAYLIST_FAVORITES) {
        apiResponse("error", "Favorites can't be deleted.");
    }
    if (!is_file(playlistPath($id))) playlistNotFound();
    $deleted = false;
    playlistWithLock($id, function ($p) use (&$deleted) { $deleted = $p !== null; return $p === null ? null : false; }, false, 'own');
    if (!$deleted) playlistNotFound();
    playlistRemoveImageFiles($id);
    playlistUpdateLayout(function ($l) use ($id) {
        $l['order']  = array_diff($l['order'], [$id]);
        $l['pinned'] = array_diff($l['pinned'], [$id]);
        return $l;
    });
    apiResponse("success", "Playlist deleted.", ["id" => $id]);
}

/** Name and description in one go (the Edit details dialog). Favorites keeps its name. */
function updatePlaylistDetails($id, $name, $description): void {
    $id = playlistRequireId($id);
    $name = playlistCleanName($name);
    if ($id !== PLAYLIST_FAVORITES && $name === '') {
        apiResponse("error", "Give the playlist a name.");
    }
    $description = playlistCleanDescription($description);
    $p = playlistWithLock($id, function ($p) use ($id, $name, $description) {
        if ($p === null) return null;
        if ($id !== PLAYLIST_FAVORITES) $p['name'] = $name;
        $p['description'] = $description;
        $p['version']++;
        return $p;
    });
    if ($p === null) playlistNotFound();
    apiResponse("success", "Saved.", playlistView($p));
}

/** Set a playlist's image from an upload: cropped to a square JPEG when GD is available.
 *  $source: the original it was cut from (cropSourceUpload), for adjusting it later. */
function setPlaylistImage($id, array $file, ?array $source = null): void {
    $id = playlistRequireId($id);
    if ($id !== PLAYLIST_FAVORITES && !is_file(playlistPath($id))) playlistNotFound();
    [$ext, $data] = squareImageUpload($file, PLAYLIST_IMAGE_SIZE);

    $still = false;
    if ($source && $source['ext'] !== 'jpg') {
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close(); // this can take some seconds
        $anim  = cropAnimation($source, PLAYLIST_IMAGE_SIZE);
        $still = $anim === null;
        if ($anim !== null) [$data, $ext] = [$anim, 'webp'];
    }

    playlistEnsureDir();
    $p = playlistWithLock($id, function ($p) use ($id, $ext, $data, $source) {
        if ($p === null) return null;
        playlistRemoveImageFiles($id);
        if (@file_put_contents(playlistImagePath($id, $ext), $data) === false) {
            return null;
        }
        unset($p['imageCrop']);
        if ($source && @file_put_contents(playlistImagePath($id, 'src.' . $source['ext']), $source['data']) !== false) {
            $p['imageCrop'] = $source['crop'];
        }
        $p['image'] = $ext;
        $p['imageVersion'] = substr(sha1($data), 0, 10);
        $p['version']++;
        return $p;
    });
    if ($p === null || empty($p['image']) || !is_file(playlistImagePath($id, $ext))) {
        apiResponse("error", "The image could not be saved.");
    }
    apiResponse("success", $still ? "Image updated, but the animation could not be kept." : "Image updated.",
        playlistView($p) + ['still' => $still]);
}

function removePlaylistImage($id): void {
    $id = playlistRequireId($id);
    $p = playlistWithLock($id, function ($p) use ($id) {
        if ($p === null) return null;
        playlistRemoveImageFiles($id);
        unset($p['image'], $p['imageVersion'], $p['imageCrop']);
        $p['version']++;
        return $p;
    });
    if ($p === null) playlistNotFound();
    apiResponse("success", "Image removed.", playlistView($p));
}

/** Send a playlist's image (not JSON). The page adds &v=<token>, so it caches for good. */
function playlistImage($id): void {
    $id = (string) $id;
    $raw = playlistValidId($id) ? playlistRead($id) : null;
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close(); // let images load in parallel
    $ext = is_array($raw) ? (string) ($raw['image'] ?? '') : '';
    $path = isset(SQUARE_IMAGE_TYPES[$ext]) ? playlistImagePath($id, $ext) : '';
    if ($path === '' || !is_file($path)) {
        http_response_code(404);
        header('Cache-Control: no-store');
        exit;
    }
    header('Content-Type: ' . SQUARE_IMAGE_TYPES[$ext]);
    header('Content-Length: ' . filesize($path));
    header('Cache-Control: public, max-age=' . (isset($_GET['v']) ? 31536000 : 300));
    header('X-Content-Type-Options: nosniff');
    readfile($path);
    exit;
}

/** Send the original of a playlist's image (or the image itself) to someone who can edit it. */
function playlistImageSource($id): void {
    $id = (string) $id;
    $raw = playlistValidId($id) ? playlistRead($id) : null;
    $ok  = is_array($raw) && playlistCan($raw, 'edit');
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
    $data = null;
    if ($ok) {
        $src = playlistImageSourcePath($id);
        $img = playlistImagePath($id, (string) ($raw['image'] ?? ''));
        if (!empty($raw['imageCrop']) && $src) $data = (string) file_get_contents($src);
        elseif (isset(SQUARE_IMAGE_TYPES[$raw['image'] ?? '']) && is_file($img)) $data = (string) file_get_contents($img);
    }
    cropSourceSend($data);
}

/** Save the sidebar order (playlist ids, Favorites excluded). */
function setPlaylistOrder($ids): void {
    if (is_string($ids)) {
        $decoded = json_decode($ids, true);
        $ids = is_array($decoded) ? $decoded : [];
    }
    $ids = array_values(array_unique(array_filter((array) $ids, function ($id) {
        return playlistValidId($id) && $id !== PLAYLIST_FAVORITES && is_file(playlistPath($id));
    })));
    playlistUpdateLayout(function ($l) use ($ids) {
        // Keep ids this request didn't mention (another tab's new playlist) after the rest.
        $l['order'] = array_merge($ids, array_diff($l['order'], $ids));
        return $l;
    });
    apiResponse("success", "Order saved.");
}

function setPlaylistPinned($id, $pinned): void {
    $id = playlistRequireId($id);
    if ($id === PLAYLIST_FAVORITES) {
        apiResponse("error", "Favorites is always at the top.");
    }
    if (!is_file(playlistPath($id))) playlistNotFound();
    $pinned = filter_var($pinned, FILTER_VALIDATE_BOOLEAN);
    playlistUpdateLayout(function ($l) use ($id, $pinned) {
        $l['pinned'] = array_diff($l['pinned'], [$id]);
        if ($pinned) $l['pinned'][] = $id;
        return $l;
    });
    apiResponse("success", $pinned ? "Pinned." : "Unpinned.", ["id" => $id, "pinned" => $pinned]);
}

function addToPlaylist($id, $songs): void {
    $id    = playlistRequireId($id);
    $songs = playlistCleanSongs($songs);
    $library = musicLibrary();
    $songs = array_values(array_filter($songs, function ($s) use ($library) { return isset($library[$s]); }));
    if (!$songs) {
        apiResponse("error", "Those songs aren't in the library.");
    }
    $added = 0;
    $p = playlistWithLock($id, function ($p) use ($songs, &$added) {
        if ($p === null) return null;
        foreach ($songs as $song) {
            if (!in_array($song, $p['songs'], true) && count($p['songs']) < PLAYLIST_SONGS_MAX) {
                $p['songs'][] = $song;
                $added++;
            }
        }
        if ($added === 0) return null;
        $p['version']++;
        return $p;
    });
    if ($p === null) playlistNotFound();
    $name = htmlspecialchars($p['name'], ENT_QUOTES, 'UTF-8');
    $msg  = $added === 0 ? "Already in <code>$name</code>." : "Added $added song" . ($added === 1 ? "" : "s") . " to <code>$name</code>.";
    apiResponse("success", $msg, playlistView($p) + ["added" => $added]);
}

function removeFromPlaylist($id, $song): void {
    $id   = playlistRequireId($id);
    $song = playlistCleanSongs([$song])[0] ?? '';
    $p = playlistWithLock($id, function ($p) use ($song) {
        if ($p === null) return null;
        $index = array_search($song, $p['songs'], true);
        if ($index === false) return null;
        array_splice($p['songs'], $index, 1);
        $p['version']++;
        return $p;
    });
    if ($p === null) playlistNotFound();
    apiResponse("success", "Removed from <code>" . htmlspecialchars($p['name'], ENT_QUOTES, 'UTF-8') . "</code>.", playlistView($p));
}

function reorderPlaylist($id, $songs, $ifVersion): void {
    $id    = playlistRequireId($id);
    $songs = playlistCleanSongs($songs);
    $conflict = false;
    $p = playlistWithLock($id, function ($p) use ($songs, $ifVersion, &$conflict) {
        if ($p === null) return null;
        $current = $p['songs'];
        $sortedA = $current; sort($sortedA);
        $sortedB = $songs;   sort($sortedB);
        if ((string) $ifVersion !== (string) $p['version'] || $sortedA !== $sortedB) {
            $conflict = true;
            return null;
        }
        $p['songs'] = $songs;
        $p['version']++;
        return $p;
    });
    if ($p === null) playlistNotFound();
    if ($conflict) {
        apiResponse("conflict", "The playlist changed meanwhile. It has been reloaded.", playlistView($p));
    }
    apiResponse("success", "Order saved.", playlistView($p));
}

function toggleFavorite($song): void {
    $song = playlistCleanSongs([$song])[0] ?? '';
    if ($song === '' || !isset(musicLibrary()[$song])) {
        apiResponse("error", "That song isn't in the library.");
    }
    $favorite = false;
    $p = playlistWithLock(PLAYLIST_FAVORITES, function ($p) use ($song, &$favorite) {
        $index = array_search($song, $p['songs'], true);
        if ($index === false) {
            $p['songs'][] = $song;
            $favorite = true;
        } else {
            array_splice($p['songs'], $index, 1);
        }
        $p['version']++;
        return $p;
    });
    apiResponse("success", $favorite ? "Added to Favorites." : "Removed from Favorites.", playlistView($p) + ["favorite" => $favorite, "song" => $song]);
}

/** Send a playlist as an .m3u download (not JSON). */
function exportPlaylist($id): void {
    $id = playlistRequireId($id);
    $p = playlistRead($id);
    if ($p === null) playlistNotFound();
    // Players outside the browser have no session: the links carry a media token.
    $token = authRequired() ? '&t=' . rawurlencode(streamToken()) : '';

    $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $host   = preg_replace('/[^a-z0-9.\-:\[\]]/i', '', $_SERVER['HTTP_HOST'] ?? 'localhost');
    $base   = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
    $library = musicLibrary();

    $lines = ["#EXTM3U", "#PLAYLIST:" . $p['name']];
    foreach ($p['songs'] as $song) {
        if (!isset($library[$song])) continue;
        [$m, $s] = array_map('intval', explode(':', getDuration($library[$song])) + [0, 0]);
        $lines[] = "#EXTINF:" . ($m * 60 + $s) . "," . pathinfo($song, PATHINFO_FILENAME);
        $lines[] = "$scheme://$host$base/" . songUrl($song) . $token;
    }

    playlistSendDownloadHeaders($p, 'audio/x-mpegurl; charset=utf-8', 'm3u');
    echo implode("\n", $lines) . "\n";
    exit;
}

/** Safe file stem and Content-Disposition for a playlist download. */
function playlistSendDownloadHeaders(array $p, string $type, string $ext): void {
    $filename = preg_replace('/[^\w\- ]+/u', '', $p['name']) ?: 'playlist';
    header('Content-Type: ' . $type);
    header('Content-Disposition: attachment; filename="' . $filename . '.' . $ext . '"; filename*=UTF-8\'\'' . rawurlencode($p['name']) . '.' . $ext);
    header('X-Content-Type-Options: nosniff');
}

/** Zip entry name: playlist order as a number prefix, nested keys keep their folders. */
function playlistZipEntry(int $n, int $pad, string $song): string {
    $song = str_replace('\\', '/', $song);
    $base = basename($song);
    $dir  = str_contains($song, '/') ? substr($song, 0, strrpos($song, '/')) : '';
    $file = str_pad((string) $n, $pad, '0', STR_PAD_LEFT) . ' - ' . $base;
    return $dir === '' ? $file : $dir . '/' . $file;
}

/** Keep zip names unique if two entries would otherwise collide. */
function playlistZipUnique(string $name, array &$used): string {
    if (!isset($used[$name])) {
        $used[$name] = true;
        return $name;
    }
    $ext  = pathinfo($name, PATHINFO_EXTENSION);
    $stem = $ext !== '' ? substr($name, 0, -strlen($ext) - 1) : $name;
    $i = 2;
    do {
        $try = $stem . ' (' . $i . ')' . ($ext !== '' ? '.' . $ext : '');
        $i++;
    } while (isset($used[$try]));
    $used[$try] = true;
    return $try;
}

/** Send the playlist's audio files as a zip (not JSON). */
function downloadPlaylist($id): void {
    $id = playlistRequireId($id);
    $p = playlistRead($id);
    if ($p === null) playlistNotFound();
    if (!class_exists('ZipArchive')) {
        apiResponse("error", "Downloading a playlist needs the PHP zip extension.");
    }

    $library = musicLibrary();
    $files = [];
    foreach ($p['songs'] as $song) {
        if (!isset($library[$song])) continue;
        $path = songPath($song);
        if ($path === null || !is_readable($path)) continue;
        $files[] = [$song, $path];
    }
    if (!$files) {
        apiResponse("error", $p['songs'] ? "None of the songs in this playlist are in the library." : "This playlist has no songs.");
    }

    $tmp = tempnam(sys_get_temp_dir(), 'mp3pl');
    if ($tmp === false) {
        apiResponse("error", "The playlist could not be packed.");
    }
    register_shutdown_function(static function () use ($tmp): void {
        if (is_file($tmp)) @unlink($tmp);
    });

    $zip = new ZipArchive();
    if ($zip->open($tmp, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
        apiResponse("error", "The playlist could not be packed.");
    }

    $pad  = max(2, strlen((string) count($files)));
    $used = [];
    $flags = ZipArchive::FL_OVERWRITE | ZipArchive::FL_ENC_UTF_8;
    foreach ($files as $i => [$song, $path]) {
        $entry = playlistZipUnique(playlistZipEntry($i + 1, $pad, $song), $used);
        if ($entry === '' || str_contains($entry, '..')) continue;
        if (!$zip->addFile($path, $entry, 0, 0, $flags)) {
            $zip->close();
            apiResponse("error", "The playlist could not be packed.");
        }
        $zip->setCompressionName($entry, ZipArchive::CM_STORE);
    }
    if (!$zip->close() || !is_file($tmp) || filesize($tmp) === 0) {
        apiResponse("error", "The playlist could not be packed.");
    }

    session_write_close();
    set_time_limit(0);
    while (ob_get_level()) ob_end_clean();
    playlistSendDownloadHeaders($p, 'application/zip', 'zip');
    header('Content-Length: ' . filesize($tmp));
    header('Cache-Control: private, no-store');
    readfile($tmp);
    @unlink($tmp);
    exit;
}

/** Create a playlist from an uploaded .m3u / .m3u8 file. */
function importPlaylist(array $file): void {
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) {
        apiResponse("error", "The playlist file could not be uploaded.");
    }
    if ($file['size'] > PLAYLIST_IMPORT_MAX_BYTES) {
        apiResponse("error", "That playlist file is too large (max 1 MB).");
    }
    $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
    if (!in_array($ext, ['m3u', 'm3u8'], true)) {
        apiResponse("error", "Choose an .m3u or .m3u8 file.");
    }

    $text = (string) file_get_contents($file['tmp_name']);
    $text = preg_replace('/^\xEF\xBB\xBF/', '', $text); // BOM
    if ($ext === 'm3u' && !mb_check_encoding($text, 'UTF-8')) {
        $text = mb_convert_encoding($text, 'UTF-8', 'Windows-1252');
    }

    // Library lookup by lower-case key, and by file name alone (first one wins),
    // for case-insensitive matching
    $byLower = [];
    $byName  = [];
    foreach (array_keys(musicLibrary()) as $song) {
        $byLower[mb_strtolower($song)] = $song;
        $byName[mb_strtolower(basename($song))] ??= $song;
    }

    $name = '';
    $matched = [];
    $missing = [];
    foreach (preg_split('/\r\n|\r|\n/', $text) as $line) {
        $line = trim($line);
        if ($line === '') continue;
        if (stripos($line, '#PLAYLIST:') === 0) {
            $name = substr($line, 10);
            continue;
        }
        if ($line[0] === '#') continue;
        // Our own exports link to stream.php?file=<key>
        parse_str((string) parse_url($line, PHP_URL_QUERY), $query);
        $entry = isset($query['file']) && is_string($query['file'])
            ? $query['file']
            : rawurldecode(str_replace('\\', '/', parse_url($line, PHP_URL_PATH) ?? $line));
        $entry = mb_strtolower(playlistCleanKey($entry));
        $base  = basename($entry);
        // The longest tail of the path that is a song key, then the file name
        $song  = null;
        $parts = explode('/', $entry);
        for ($i = 0; $i < count($parts) && $song === null; $i++) {
            $song = $byLower[implode('/', array_slice($parts, $i))] ?? null;
        }
        $song ??= $byName[$base] ?? null;
        if ($song !== null) {
            if (!in_array($song, $matched, true)) $matched[] = $song;
        } else {
            $missing[] = $base;
        }
    }

    if (!$matched) {
        apiResponse("error", "None of the songs in that playlist are in your library.", ["missing" => array_slice($missing, 0, 50)]);
    }
    $name = playlistCleanName($name !== '' ? $name : pathinfo($file['name'], PATHINFO_FILENAME));
    if ($name === '') $name = "Imported playlist";

    playlistEnsureDir();
    do {
        $id = bin2hex(random_bytes(4));
    } while (file_exists(playlistPath($id)));
    $p = playlistWithLock($id, function () use ($id, $name, $matched) {
        return playlistNew($id, $name, $matched);
    }, true);

    $msg = "Imported <code>" . htmlspecialchars($name, ENT_QUOTES, 'UTF-8') . "</code>: " . count($matched) . " song" . (count($matched) === 1 ? "" : "s");
    if ($missing) {
        $msg .= ", " . count($missing) . " not found in your library";
    }
    apiResponse("success", $msg . ".", playlistView($p) + ["not_found" => array_slice($missing, 0, 50)]);
}
