<?php
/* ──────────────────────────────────────────────────────────────────────────
 * Album and artist images: what a song without its own cover shows.
 *
 * Order (cover.php): the song's edited or embedded cover, its album's image,
 * a cover found online (metadata.php), its artist's image.
 *
 * An album is its name plus the main (first credited) artist, so two
 * "Greatest Hits" stay apart. Names are compared without case, spaces and
 * punctuation, and come from getSongMeta(), so edits in the app count.
 *
 * Stored in metadata/images.json, keyed by libraryImageId(). The files are in
 * metadata/images/: <id>-<version>.jpg, and beside it the original it was cut
 * from (.src.<ext>) and its animated version (.anim.webp).
 * ────────────────────────────────────────────────────────────────────────── */

const LIBIMG_FILE        = SONGEDIT_DIR . '/images.json';
const LIBIMG_DIR         = SONGEDIT_DIR . '/images';
const LIBIMG_SIZE        = 1000;
const LIBIMG_WHOLE_NAMES = ['AC/DC']; // artists with a separator in their name

/* ──────────────────────────────── Matching ─────────────────────────────── */
/** A name for comparing. Names without letters or digits ("÷") are kept as they are. */
function libraryImageNorm(string $s): string {
    $norm = lyricsNorm($s);
    return $norm !== '' ? $norm : mb_strtolower(trim($s));
}

function libraryImageId(string $type, string $name, string $artist = ''): string {
    return sha1($type . '|' . libraryImageNorm($name) . ($type === 'album' ? '|' . libraryImageNorm($artist) : ''));
}

/** The artists in a credit, main artist first: "A/B feat. C" → [A, B, C]. "A & B" and
 *  "A, B" stay whole: they are often one name ("Tyler, The Creator"). */
function creditedArtists(string $credit): array {
    foreach (LIBIMG_WHOLE_NAMES as $i => $name) $credit = str_ireplace($name, "\x01$i\x02", $credit);
    $out = [];
    foreach (preg_split('~\s*[/;]\s*|\s+[(\[]?(?:feat|ft|featuring)\b\.?\s+~iu', $credit) ?: [] as $name) {
        $name = preg_replace_callback('/\x01(\d+)\x02/', fn($m) => LIBIMG_WHOLE_NAMES[(int) $m[1]], $name);
        $name = trim($name);
        if (preg_match('/[)\]]$/', $name) && !preg_match('/[(\[]/', $name)) $name = rtrim($name, ')]'); // from "(feat. X)"
        if ($name !== '') $out[libraryImageNorm($name)] ??= $name;
    }
    return array_values($out);
}

/** A song's artists: from its info, else from a file named "Artist - Title". */
function songArtists(string $path, ?array $meta = null): array {
    $credit = ($meta ?? getSongMeta($path))['artist'];
    if ($credit === '') {
        $name = str_replace('_', ' ', pathinfo($path, PATHINFO_FILENAME));
        $name = preg_replace('/^\d{1,3}\s*[-–—.]\s*/u', '', $name); // track number
        if (preg_match('/^(.+?)\s+[-–—]\s+/u', (string) $name, $m)) $credit = $m[1];
    }
    return creditedArtists($credit);
}

/** The album and artists of a song: id => [type, name, artist], the album first. */
function songLibraryGroups(string $path): array {
    $meta    = getSongMeta($path);
    $artists = songArtists($path, $meta);
    $out     = [];
    if ($meta['album'] !== '') {
        $main = $artists[0] ?? '';
        $out[libraryImageId('album', $meta['album'], $main)] = ['type' => 'album', 'name' => $meta['album'], 'artist' => $main];
    }
    foreach ($artists as $name) {
        $out[libraryImageId('artist', $name)] = ['type' => 'artist', 'name' => $name, 'artist' => ''];
    }
    return $out;
}

/* ─────────────────────────────── Storage ──────────────────────────────── */
/** Every image: id => [type, name, artist, file, crop, updated]. Read once per request. */
function libraryImages(bool $reload = false): array {
    static $all = null;
    if ($all === null || $reload) {
        $raw = is_file(LIBIMG_FILE) ? json_decode((string) @file_get_contents(LIBIMG_FILE), true) : null;
        $all = is_array($raw) ? $raw : [];
    }
    return $all;
}

/** An album's or artist's image with its id, path and version, or null. */
function libraryImage(string $id): ?array {
    $img  = libraryImages()[$id] ?? null;
    $file = is_array($img) ? (string) ($img['file'] ?? '') : '';
    if ($file === '' || basename($file) !== $file || !is_file(LIBIMG_DIR . '/' . $file)) return null;
    return ['id' => $id, 'path' => LIBIMG_DIR . '/' . $file, 'version' => substr(pathinfo($file, PATHINFO_FILENAME), 41)] + $img;
}

/** Read-modify-write one entry under a lock (null removes it). */
function libraryImageStore(string $id, ?array $entry): void {
    songEditEnsureDir();
    $fh = @fopen(LIBIMG_FILE, 'c+');
    if (!$fh) apiResponse("error", "Could not save the image.");
    flock($fh, LOCK_EX);
    $all = json_decode((string) stream_get_contents($fh), true);
    $all = is_array($all) ? $all : [];
    if ($entry === null) unset($all[$id]);
    else $all[$id] = $entry;
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, json_encode((object) $all, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    fflush($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    libraryImages(true);
}

/** Delete the files of an image (all but version $keep), and cover.php's copies. */
function libraryImageDeleteFiles(string $id, string $keep = ''): void {
    foreach (array_merge(glob(LIBIMG_DIR . "/$id-*") ?: [], glob(__DIR__ . "/cache/covers/img-$id-*") ?: []) as $f) {
        if ($keep === '' || !str_contains(basename($f), "$id-$keep.")) @unlink($f);
    }
}

/** A file kept beside an image (may not exist): "anim.webp" or "src.<ext>". */
function libraryImageSibling(array $img, string $suffix): string {
    return LIBIMG_DIR . '/' . $img['id'] . '-' . $img['version'] . '.' . $suffix;
}

/* ───────────────────────────── A song's image ─────────────────────────── */
/** The images that apply to a song: ['album' => image|null, 'artist' => image|null].
 *  The artist's is that of the first credited artist who has one. */
function songLibraryImages(string $path): array {
    $out = ['album' => null, 'artist' => null];
    if (!libraryImages()) return $out;
    foreach (songLibraryGroups($path) as $id => $g) {
        $out[$g['type']] ??= libraryImage($id);
    }
    return $out;
}

/** Does the song have a cover of its own, edited or in the file? Remembers files without one. */
function songHasOwnCover(string $path): bool {
    if (songOverrideCoverFile($path)) return true;
    $dir    = __DIR__ . '/cache/covers';
    $marker = $dir . '/' . songMetaCacheKey($path) . '-noembed';
    if (is_file($marker) && filemtime($marker) >= filemtime($path)) return false;
    if (metaHasEmbeddedCover($path)) return true;
    if (is_dir($dir) || @mkdir($dir, 0775, true)) @touch($marker);
    return false;
}

/** The album or artist image a song shows as its cover, or null when it shows
 *  its own, one found online, or none. */
function songFallbackImage(string $path): ?array {
    ['album' => $album, 'artist' => $artist] = songLibraryImages($path);
    if ((!$album && !$artist) || songHasOwnCover($path)) return null;
    return $album ?? (metaCoverFile($path) ? null : $artist);
}

/** cover.php's version for a song (?v=): changes with its own cover and with
 *  the images of its album and artist. */
function songCoverTag(string $path): string {
    $images = array_filter(songLibraryImages($path));
    $tag    = (string) songCoverVersion($path);
    if ($images) $tag .= '-' . substr(sha1(implode('|', array_map(fn($i) => $i['id'] . $i['version'], $images))), 0, 8);
    return $tag;
}

function songCoverUrl(string $key, string $path): string {
    return 'cover.php?file=' . rawurlencode($key) . '&size=sm&v=' . songCoverTag($path);
}

/* ───────────────────────────────── API ────────────────────────────────── */
/** Every album and artist in the library, and those with an image whose songs are
 *  gone: id => [id, type, name, artist, songs, sample, image, crop]. */
function libraryImageEntries(): array {
    $out = $spelled = $most = [];
    foreach (musicLibrary() as $key => $path) {
        foreach (songLibraryGroups($path) as $id => $g) {
            // sample: a song to show the cover of while there is no image
            $out[$id] ??= $g + ['songs' => 0, 'sample' => (string) $key];
            $out[$id]['songs']++;
            // Spelled in more than one way: show the most common one
            $spelling = json_encode([$g['name'], $g['artist']]);
            $spelled[$id][$spelling] = ($spelled[$id][$spelling] ?? 0) + 1;
            if ($spelled[$id][$spelling] > ($most[$id] ?? 0)) {
                $most[$id] = $spelled[$id][$spelling];
                $out[$id]  = $g + $out[$id];
            }
        }
    }
    foreach (libraryImages() as $id => $img) {
        if (!libraryImage($id)) continue;
        $out[$id] ??= ['type' => $img['type'], 'name' => $img['name'], 'artist' => $img['artist'], 'songs' => 0, 'sample' => ''];
    }
    foreach ($out as $id => &$e) {
        $img = libraryImage($id);
        $e = ['id' => $id] + $e + ['image' => $img['version'] ?? null, 'crop' => $img['crop'] ?? null];
    }
    return $out;
}

/** The entries of one song's album and artists, for the song editor. */
function songLibraryEntries(string $path): array {
    return array_values(array_intersect_key(libraryImageEntries(), songLibraryGroups($path)));
}

function libraryImagesList(): void {
    apiResponse("success", "ok", ["entries" => array_values(libraryImageEntries())]);
}

/** Answer after a change: the entry (null when it's gone), and new cover URLs of the songs it applies to. */
function libraryImageResult(string $id, string $message): void {
    $covers = [];
    foreach (musicLibrary() as $key => $path) {
        if (isset(songLibraryGroups($path)[$id])) $covers[(string) $key] = songCoverUrl((string) $key, $path);
    }
    apiResponse("success", $message, ["entry" => libraryImageEntries()[$id] ?? null, "covers" => (object) $covers]);
}

/** Set an image from an upload. $source: from cropSourceUpload(). */
function libraryImageSet($id, array $file, ?array $source): void {
    $entry = libraryImageEntries()[(string) $id] ?? null;
    if ($entry === null) apiResponse("error", "That album or artist isn’t in the library.");
    $id = $entry['id'];
    [$ext, $data] = squareImageUpload($file, LIBIMG_SIZE);
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close(); // animations can take some seconds
    $anim  = $source && $source['ext'] !== 'jpg' ? cropAnimation($source, 512) : null; // cover.php's large size
    $still = $source && $source['ext'] !== 'jpg' && $anim === null;

    songEditEnsureDir(LIBIMG_DIR);
    $version = substr(sha1($data . $anim . ($source['crop'] ?? '')), 0, 10);
    $base    = LIBIMG_DIR . "/$id-$version";
    if (@file_put_contents("$base.$ext", $data, LOCK_EX) === false) {
        apiResponse("error", "The image could not be saved.");
    }
    $kept = $source && @file_put_contents("$base.src.{$source['ext']}", $source['data'], LOCK_EX) !== false;
    if ($anim !== null && @file_put_contents("$base.anim.webp", $anim, LOCK_EX) === false) $still = true;
    libraryImageStore($id, [
        'type' => $entry['type'], 'name' => $entry['name'], 'artist' => $entry['artist'],
        'file' => "$id-$version.$ext", 'crop' => $kept ? $source['crop'] : null, 'updated' => time(),
    ]);
    libraryImageDeleteFiles($id, $version);
    $what = $entry['type'] === 'album' ? 'Album' : 'Artist';
    libraryImageResult($id, $still ? "$what image updated, but the animation could not be kept." : "$what image updated.");
}

function libraryImageRemove($id): void {
    $img = libraryImage((string) $id);
    if (!$img) apiResponse("error", "There is no image to remove.");
    libraryImageStore($img['id'], null);
    libraryImageDeleteFiles($img['id']);
    libraryImageResult($img['id'], $img['type'] === 'album' ? "Album image removed." : "Artist image removed.");
}

/** Send what an image can be adjusted from: the original, else the image itself. */
function libraryImageSource($id): void {
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
    $img = libraryImage((string) $id);
    if (!$img) cropSourceSend(null);
    $path = $img['path'];
    if (!empty($img['crop'])) {
        foreach (CROP_SOURCE_TYPES as $ext) {
            if (is_file($src = libraryImageSibling($img, "src.$ext"))) $path = $src;
        }
    }
    cropSourceSend((string) @file_get_contents($path) ?: null);
}
