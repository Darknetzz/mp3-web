<?php
/* ──────────────────────────────────────────────────────────────────────────
 * Finds a song from elsewhere (title, artists, length) in the library.
 *
 *   sure       title and artist match, within SONGMATCH_MAX_DIFF seconds
 *   uncertain  title and artist match but the length differs or is unknown; or title
 *              and length match and there is no artist to compare; or it's another
 *              version (remix, live, remaster…); or two songs match equally well
 *   missing    anything else, also the same title by another artist
 *
 * The library side comes from the tags (or edits) and from the file name.
 *
 * One title gives several "readings", so differently written titles can meet:
 *   "Song (Live)"  → song {live} and songlive {}
 *   "Song X Remix" → songxremix {}, song {remix: x} and songx {remix}
 * ────────────────────────────────────────────────────────────────────────── */

const SONGMATCH_MAX_DIFF   = 3;  // seconds
const SONGMATCH_CANDIDATES = 3;

// What makes it another recording: type => words. Only the types in SONGMATCH_NAMED
// have a name of their own ("X Remix", "Live at Y", "Part 2").
const SONGMATCH_VERSIONS = [
    'remix'        => 'remix|remixed|rmx|mix|edit|bootleg|rework|mashup|dub|vip',
    'live'         => 'live',
    'remaster'     => 'remaster|remastered',
    'part'         => 'pt',
    'acoustic'     => 'acoustic|unplugged',
    'instrumental' => 'instrumental|karaoke',
    'demo'         => 'demo',
    'extended'     => 'extended',
    'speed'        => 'sped|slowed|nightcore',
];
const SONGMATCH_NAMED = ['remix', 'live', 'part'];
// Says nothing about which recording it is
const SONGMATCH_NOISE = '(?:radio|single|album|original)\s+(?:edit|mix|version)|(?:mono|stereo)(?:\s+(?:mix|version))?|explicit|bonus\s+track|free\s+download'
    . '|(?:official|offisiell)(?:\s+(?:music|lyrics?|hd|4k))*\s+(?:video|audio|visuali[sz]er)|lyrics?\s+video';

/* ─────────────────────────────── Comparing ─────────────────────────────── */
/** Loose key: letters and digits without case or accents (å = a, é = e). */
function songMatchNorm(string $s): string {
    $plain = class_exists('Normalizer') ? (Normalizer::normalize($s, Normalizer::FORM_D) ?: $s) : $s;
    $norm  = lyricsNorm($plain);
    return $norm !== '' ? $norm : trim(mb_strtolower($s)); // "÷"
}

/** What is left of a text in a file name that lost its letters: "Søndag" → "sndag", as
 *  "S__ndag" gives. Null when no letter would be lost, or too little is left to compare. */
function songMatchMask(string $s): ?string {
    if (!preg_match('/[^\x00-\x7f]/', $s)) return null;
    $mask = strtolower(preg_replace('/[^A-Za-z0-9]+/', '', $s));
    return strlen($mask) >= 2 ? $mask : null;
}

/** The versions a text names: type => its name, normalized ("" = none). */
function songMatchVersions(string $text): array {
    $text = preg_replace('/\b(?:' . SONGMATCH_NOISE . ')\b/iu', ' ', $text);
    $out  = [];
    foreach (SONGMATCH_VERSIONS as $type => $words) {
        if (!preg_match($type === 'part' ? '/\bpt (\w+)/iu' : '/\b(?:' . $words . ')\b/iu', $text, $m)) continue;
        $out[$type] = '';
        if ($type === 'part') {
            $out[$type] = songMatchNorm($m[1]);
        } elseif (in_array($type, SONGMATCH_NAMED, true)) {
            $rest = preg_replace('/\b(?:' . implode('|', SONGMATCH_VERSIONS) . '|version|recorded|at|in|from|by|the|fra|på|i|\d{4})\b/iu', ' ', $text);
            $out[$type] = lyricsNorm($rest);
        }
    }
    return $out;
}

/** Do two readings name the same version? 0 no, 1 maybe not (one lacks the name), 2 yes. */
function songMatchAgree(array $a, array $b): int {
    if (array_diff_key($a, $b) || array_diff_key($b, $a)) return 0;
    $agree = 2;
    foreach ($a as $type => $name) {
        if ($name === $b[$type]) continue;
        if ($name !== '' && $b[$type] !== '') return 0;
        $agree = 1;
    }
    return $agree;
}

/** Add versions to a reading, keeping the names already known. */
function songMatchAddVersions(array &$reading, array $versions): void {
    foreach ($versions as $type => $name) {
        if (($reading[$type] ?? '') === '') $reading[$type] = $name;
    }
}

/** The readings of a title: [[text, versions], …]. $loose also reads versions written
 *  without brackets or a dash, as in file names ("Song X Remix"). */
function songMatchReadings(string $title, bool $loose = false): array {
    if (class_exists('Normalizer')) $title = Normalizer::normalize($title, Normalizer::FORM_C) ?: $title;
    $title = preg_replace('/\.(?:' . implode('|', AUDIO_WHITELIST) . ')$/iu', '', trim($title));
    $title = preg_replace('/\s+&\s+/u', ' and ', $title);
    $title = preg_replace('/\b(?:part|pt)\b\.?\s*(?=(?:\d+|[ivx]+|one|two|three)\b)/iu', 'pt ', $title);
    $title = preg_replace('/\s*[(\[]\s*(?:' . SONGMATCH_NOISE . ')\s*[)\]]|\s+[-–—]\s+(?:' . SONGMATCH_NOISE . ')\s*$/iu', '', $title);

    // Brackets first: lyricsCleanTitle() drops them
    $versions = [];
    $credit   = '(?:feat|ft|featuring|with|prod|produced)\b';
    preg_match_all('/[(\[]([^)\]]*)[)\]]/u', $title, $m);
    foreach ($m[1] as $extra) {
        if (!preg_match('/^\s*' . $credit . '/iu', $extra)) songMatchAddVersions($versions, songMatchVersions($extra));
    }
    $whole = preg_replace('/\s*[(\[]\s*' . $credit . '[^)\]]*[)\]]/iu', '', $title);

    // "Song - Live - 2011 Remaster": one part at a time, from the end
    $base = trim(preg_replace('/\s*[(\[][^)\]]*[)\]]/u', '', $title));
    while (preg_match('/^(.+)\s[-–—]\s+(.+)$/u', $base, $m)) {
        $found = songMatchVersions($m[2]);
        if (!$found && !preg_match('/^(?:from\b|' . SONGMATCH_NOISE . ')/iu', $m[2])) break;
        songMatchAddVersions($versions, $found);
        $base = trim($m[1]);
    }
    // "Song ft. Someone X Remix": the version is in what lyricsCleanTitle() cuts off
    if (preg_match('/\s(?:ft\.?|feat\.?|featuring)\s+(.*)$/iu', $base, $m)) {
        songMatchAddVersions($versions, songMatchVersions($m[1]));
    }

    $clean = lyricsCleanTitle($base);
    $out   = [];
    if ($clean !== '') $out[] = [$clean, $versions];
    // With the brackets, for "(I Can't Get No) Satisfaction". A feat. would hide a version.
    if (!preg_match('/\s(?:ft\.?|feat\.?|featuring)\s/iu', $whole)) $out[] = [$whole, []];

    if ($loose && $clean !== '') {
        $words = explode(' ', $clean);
        $all   = '/^(?:' . implode('|', SONGMATCH_VERSIONS) . ')$/iu';
        foreach ($words as $i => $word) {
            if ($i === 0 || !preg_match($all, $word)) continue;
            for ($n = 1; $n <= $i; $n++) {
                $found = $versions;
                songMatchAddVersions($found, songMatchVersions(implode(' ', array_slice($words, $n))));
                $out[] = [implode(' ', array_slice($words, 0, $n)), $found];
            }
            break;
        }
        if (preg_match('/^(.+?)\s+(?:' . SONGMATCH_NOISE . ')$/iu', $clean, $m)) $out[] = [$m[1], $versions];
    }
    return $out;
}

/** The names in an artist credit as a set of keys: the whole credit and each artist. */
function songMatchArtists(string $credit): array {
    $out   = [];
    $names = [$credit, lyricsFirstArtist($credit)];
    foreach (creditedArtists($credit) as $name) {
        array_push($names, $name, lyricsFirstArtist($name), ...preg_split('/\s*(?:,|&|\bx\b|\band\b|\bog\b|\bvs\b\.?)\s*/iu', $name));
    }
    foreach ($names as $name) {
        if (trim($name) !== '') $out[songMatchArtistKey($name)] = true;
    }
    return $out;
}

/** "The Band" = "Band". */
function songMatchArtistKey(string $name): string {
    return songMatchNorm(preg_replace('/^\s*the\s+(?=\S)/iu', '', $name));
}

/** Is an artist in the artist part of a file name, where each odd character became "_"?
 *  "Bad_Spit__H__kkertfolket" has Bad Spit and Høkkertfolket. */
function songMatchInFileName(string $artist, string $part): bool {
    if (class_exists('Normalizer')) $artist = Normalizer::normalize($artist, Normalizer::FORM_C) ?: $artist;
    foreach (array_unique([songOldCleanFileName($artist), songCleanFileName($artist)]) as $mask) {
        if (preg_match_all('/[\p{L}\p{N}]/u', $mask) < 2) continue;
        if (preg_match('/(?:^|__)' . preg_quote($mask, '/') . '(?=$|__|_(?:feat|ft|x|og|and)[._])/iu', $part)) return true;
    }
    return false;
}

/* ───────────────────────────────── Index ───────────────────────────────── */
/** Seconds from "m:ss" (getSongMeta), 0 when unknown. */
function songMatchSeconds(string $duration): int {
    $seconds = 0;
    foreach (explode(':', $duration) as $part) $seconds = $seconds * 60 + (int) $part;
    return $seconds;
}

/** One library song, read from its tags and file name. */
function songMatchEntry(string $key, string $path): array {
    $meta = getSongMeta($path);
    // Tags may be missing; the file name is split as in lyricsCandidates(), but "_" is
    // kept in the artist part, where it stands for lost characters.
    $raw     = mb_scrub(pathinfo(basename(str_replace('\\', '/', $key)), PATHINFO_FILENAME), 'UTF-8');
    $garbled = str_contains($raw, '__') && !preg_match('/[^\x00-\x7f]/', $raw);
    $spaced  = fn(string $s): string => trim(preg_replace('/[\s_]+/u', ' ', $s));

    $fileTitles  = [];
    $fileArtists = [];
    $hasArtist   = $meta['artist'] !== '';
    // Also with the number: "01 Song", but "7 Years" and "50 Cent - Song" too
    foreach (array_unique([preg_replace('/^[\s_]*\d{1,3}[\s_]*[.\-)]?[\s_]+/u', '', $raw), $raw]) as $name) {
        $fileTitles[] = $spaced($name);
        if (preg_match('/^(.+?)[\s_][-–—][\s_](.+)$/u', $name, $m)) {
            $fileTitles[] = $spaced($m[2]);
            $fileArtists[] = $m[1];
            // "Song - Live" and "01 - Song" have no artist
            $last = songMatchReadings('x - ' . $spaced($m[2]))[0][0] === 'x';
            if (!$last && !preg_match('/^[\s_\d]+$/', $m[1])) $hasArtist = true;
        } elseif (preg_match('/^(.+?)-(.+)$/u', $name, $m)) { // "BassHunter-Tetris", but also "Anti-Hero"
            $fileTitles[]  = $spaced($m[2]);
            $fileArtists[] = $m[1];
        }
    }

    $artists = songMatchArtists($meta['artist']);
    foreach ($fileArtists as $artist) $artists += songMatchArtists($spaced($artist));

    $titles = [];   // normalized title => versions
    $masks  = [];   // the same for a file name that lost letters
    $byMask = [];   // mask of a tag title => normalized titles
    $tagTitles = $meta['title'] !== '' ? [$meta['title']] : [];
    if (preg_match('/^(.+?)\s[-–—]\s+(.+)$/u', $meta['title'], $m)) { // "Artist - Song" as the title
        $tagTitles[] = $m[2];
        $artists += songMatchArtists($m[1]);
    }
    foreach ($tagTitles as $title) {
        foreach (songMatchReadings($title, true) as [$text, $versions]) {
            $norm = songMatchNorm($text);
            $titles[$norm] ??= [];
            songMatchAddVersions($titles[$norm], $versions);
            if (($mask = songMatchMask($text)) !== null) $byMask[$mask][$norm] = true;
        }
    }
    foreach ($fileTitles as $title) {
        foreach (songMatchReadings($title, true) as [$text, $versions]) {
            $norm = songMatchNorm($text);
            $titles[$norm] ??= [];
            songMatchAddVersions($titles[$norm], $versions);
            if (!$garbled) continue;
            // The tags know the letters; the file name can still say which version it is
            foreach ($byMask[$norm] ?? [] as $tagNorm => $_) songMatchAddVersions($titles[$tagNorm], $versions);
            if ($meta['title'] === '') {
                $masks[$norm] ??= [];
                songMatchAddVersions($masks[$norm], $versions);
            }
        }
    }
    unset($titles['']);

    return [
        'song'       => $key,
        'title'      => $meta['title'] !== '' ? $meta['title'] : $spaced($raw),
        'artist'     => $meta['artist'],
        'seconds'    => songMatchSeconds($meta['duration']),
        'titles'     => $titles,
        'masks'      => $masks,
        'artists'    => $artists,
        'nameParts'  => $fileArtists,
        'hasArtist'  => $hasArtist,
    ];
}

/** The library, indexed by title. Built once per request.
 *  songs: entries; titles and masks: normalized title => entry numbers. */
function songMatchIndex(): array {
    static $index = null;
    if ($index !== null) return $index;
    $index = ['songs' => [], 'titles' => [], 'masks' => []];
    foreach (musicLibrary() as $key => $path) {
        $entry = songMatchEntry((string) $key, $path);
        $i     = count($index['songs']);
        $index['songs'][] = $entry;
        foreach (['titles', 'masks'] as $by) {
            foreach ($entry[$by] as $title => $_) $index[$by][$title][] = $i;
        }
    }
    return $index;
}

/* ───────────────────────────────── Match ───────────────────────────────── */
/**
 * Find a song in the library. $artists is a list of names, or one credit ("A, B feat. C").
 *
 * Returns [status, song, candidates]: status is "sure", "uncertain" or "missing"; song is
 * the library key when sure, else null; candidates are [song, title, artist, seconds],
 * best first (the song itself when sure, none when missing; seconds 0 = unknown).
 */
function songMatch(string $title, array|string $artists, int|float|null $seconds): array {
    $index = songMatchIndex();
    $names = is_array($artists) ? $artists : [$artists, lyricsFirstArtist($artists), ...creditedArtists($artists)];
    $names = array_values(array_filter(array_map(fn($a) => trim((string) $a), $names), fn($a) => $a !== ''));
    $wanted = is_array($artists) ? [] : songMatchArtists($artists);
    foreach ($names as $name) $wanted[songMatchArtistKey($name)] = true;

    // Songs with this title, and how well the version agrees
    $agree = [];
    foreach (songMatchReadings($title) as [$text, $versions]) {
        foreach (['titles' => songMatchNorm($text), 'masks' => songMatchMask($text)] as $by => $key) {
            if ($key === null || $key === '') continue;
            foreach ($index[$by][$key] ?? [] as $i) {
                $agree[$i] = max($agree[$i] ?? 0, songMatchAgree($versions, $index['songs'][$i][$by][$key]));
            }
        }
    }

    $hits = [];
    foreach ($agree as $i => $version) {
        $s      = $index['songs'][$i];
        $diff   = $seconds > 0 && $s['seconds'] > 0 ? abs($s['seconds'] - $seconds) : INF;
        $near   = $diff <= SONGMATCH_MAX_DIFF;
        $artist = (bool) array_intersect_key($wanted, $s['artists']);
        foreach ($artist ? [] : $s['nameParts'] as $part) {
            foreach ($names as $name) $artist = $artist || songMatchInFileName($name, $part);
        }
        if (!$artist && (!$near || ($names && $s['hasArtist']))) continue;
        $hits[] = ['sure' => $artist && $near && $version > 0, 'artist' => $artist, 'version' => $version, 'diff' => $diff, 'entry' => $s];
    }
    if (!$hits) return ['status' => 'missing', 'song' => null, 'candidates' => []];

    usort($hits, fn($a, $b) => [$b['sure'], $b['artist'], $b['version'], $a['diff'], $a['entry']['song']]
                           <=> [$a['sure'], $a['artist'], $a['version'], $b['diff'], $b['entry']['song']]);
    // Lengths are whole seconds, so a second more or less doesn't make one better
    $sure = $hits[0]['sure'];
    foreach (array_slice($hits, 1) as $h) {
        if ($h['sure'] && $h['version'] === $hits[0]['version'] && $h['diff'] - $hits[0]['diff'] <= 1) $sure = false;
    }
    $candidates = array_map(
        fn($h) => array_intersect_key($h['entry'], ['song' => 1, 'title' => 1, 'artist' => 1, 'seconds' => 1]),
        array_slice($hits, 0, $sure ? 1 : SONGMATCH_CANDIDATES)
    );
    return ['status' => $sure ? 'sure' : 'uncertain', 'song' => $sure ? $candidates[0]['song'] : null, 'candidates' => $candidates];
}
