<?php

/* ────────────────────────────────────────────────────────────────────────── */
/*                 Spotify: sign-in and reading playlists                     */
/* ────────────────────────────────────────────────────────────────────────── */
// For importing playlists (spotify.js, playlistImportItems()). Each user signs
// in with their own Spotify account: Authorization Code with PKCE, so there is
// no client secret. spotify.php is the page Spotify sends the browser back to.
// Tokens stay in the database: never in an answer, an error message or a log.

const SPOTIFY_SCOPES    = 'playlist-read-private playlist-read-collaborative';
const SPOTIFY_PAGE      = 100;          // songs per request, Spotify's maximum
const SPOTIFY_AUTH_SECS = 600;          // time to finish signing in
const SPOTIFY_LIFETIME  = 180 * 86400;  // a sign-in ends this long after it was made
const SPOTIFY_MAX_WAIT  = 10;           // seconds to wait out a rate limit in a request

/** Base URL for sign-in ("accounts") or the Web API ("api"). Tests use their own server. */
function spotifyBase(string $what): string {
    $test = ENV['ENV'] === 'dev' ? (string) envValue('SPOTIFY_TEST_URL', '') : '';
    return $test !== '' ? "$test/$what" : "https://$what.spotify.com";
}

function spotifyClientId(): string {
    $id = trim((string) (GLOBAL_CONFIG['spotify_client_id']['value'] ?? ''));
    return preg_match('/^[a-z0-9]{32}$/iD', $id) ? $id : '';
}

function spotifyAccount(int $userId): ?array {
    $st = db()->prepare('SELECT * FROM spotify_accounts WHERE user_id = ?');
    $st->execute([$userId]);
    return $st->fetch() ?: null;
}

function spotifyForget(int $userId): void {
    db()->prepare('DELETE FROM spotify_accounts WHERE user_id = ?')->execute([$userId]);
}

/** The signed-in user's id; stops when importing isn't set up. */
function spotifyRequire(): int {
    $u = authRequireRealUser();
    if (spotifyClientId() === '') apiResponse("error", "Spotify import isn't set up. An admin adds the Client ID in Settings → Library.");
    return (int) $u['id'];
}

/* ─────────────────────────────── Requests ───────────────────────────────── */
/** Returns [http code, decoded JSON, seconds to wait after a 429]. */
function spotifyHttp(string $url, array $headers, ?array $form = null): array {
    $wait = 0;
    $opts = [
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_FOLLOWLOCATION => false, // tokens go to Spotify only
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$wait) {
            if (preg_match('/^retry-after:\s*(\d+)/i', $line, $m)) $wait = (int) $m[1];
            return strlen($line);
        },
    ];
    if ($form !== null) $opts[CURLOPT_POSTFIELDS] = http_build_query($form);
    [$code, $body] = metaHttp($url, $opts);
    $json = json_decode($body, true);
    return [$code, is_array($json) ? $json : [], $wait];
}

/** An error the browser answers with "Connect again". */
function spotifyReconnect(string $message): never {
    apiResponse("error", $message, ["reconnect" => true]);
    exit;
}

/** A working access token. $rejected: the one Spotify just refused. */
function spotifyToken(int $userId, string $rejected = ''): string {
    // One refresh at a time: Spotify may replace the refresh token, and the old
    // one stops working. A file, because a database lock would stop everyone.
    $lock = @fopen(dataDir() . "/spotify-$userId.lock", 'c');
    if ($lock) flock($lock, LOCK_EX);
    $acc = spotifyAccount($userId);
    if (!$acc) spotifyReconnect("Connect your Spotify account first.");
    if ($acc['expires'] > time() + 30 && $acc['access_token'] !== $rejected) return $acc['access_token'];

    [$code, $res] = spotifyHttp(spotifyBase('accounts') . '/api/token', [], [
        'grant_type' => 'refresh_token', 'refresh_token' => $acc['refresh_token'], 'client_id' => spotifyClientId(),
    ]);
    if ($code === 200 && is_string($res['access_token'] ?? null)) {
        db()->prepare('UPDATE spotify_accounts SET access_token = ?, refresh_token = ?, expires = ? WHERE user_id = ?')
            ->execute([$res['access_token'], $res['refresh_token'] ?? $acc['refresh_token'], time() + (int) ($res['expires_in'] ?? 3600), $userId]);
        return $res['access_token'];
    }
    if (($res['error'] ?? '') === 'invalid_grant') {
        spotifyForget($userId);
        spotifyReconnect("Your Spotify sign-in has ended. Connect again.");
    }
    if (($res['error'] ?? '') === 'invalid_client') {
        apiResponse("error", "Spotify doesn't accept the Client ID. An admin can check it in Settings → Library.");
    }
    apiResponse("error", "Could not reach Spotify. Try again later.");
}

/** GET from the Web API. Stops with a message when that fails. */
function spotifyGet(int $userId, string $path, array $query = []): array {
    $url   = spotifyBase('api') . '/v1/' . $path . ($query ? '?' . http_build_query($query) : '');
    $token = spotifyToken($userId);
    $fresh = $waited = false;
    while (true) {
        [$code, $res, $wait] = spotifyHttp($url, ['Accept: application/json', 'Authorization: Bearer ' . $token]);
        if ($code === 200) return $res;
        if ($code === 401 && !$fresh) {
            $fresh = true;
            $token = spotifyToken($userId, $token);
            continue;
        }
        if ($code === 429) {
            if (($res['error']['reason'] ?? $res['reason'] ?? '') === 'QUOTA_EXCEEDED') {
                apiResponse("error", "This Spotify app has used up its quota. Try again later.");
            }
            if (!$waited && $wait <= SPOTIFY_MAX_WAIT) {
                $waited = true;
                sleep(max(1, $wait));
                continue;
            }
            apiResponse("error", "Spotify is getting too many requests. Try again in " . ($wait > 90 ? ceil($wait / 60) . " minutes." : "a minute."));
        }
        if ($code === 401) spotifyReconnect("Spotify refused the sign-in. Connect again.");
        if ($code === 403 || $code === 404) {
            apiResponse("error", str_starts_with($path, 'playlists/')
                ? "Spotify doesn't let this account read that playlist. Copy its songs to a playlist of your own in Spotify, then import that one."
                : "Spotify doesn't have that song, or this account can't see it.");
        }
        apiResponse("error", "Could not reach Spotify. Try again later.");
    }
}

/* ─────────────────────────────── Sign-in ────────────────────────────────── */
/** API: is importing set up, and is this user connected? */
function spotifyStatus(): void {
    $uid = currentUserId();
    $acc = $uid > 0 ? spotifyAccount($uid) : null;
    apiResponse("success", "ok", [
        "configured" => $uid > 0 && spotifyClientId() !== '',
        "connected"  => $acc !== null,
        "name"       => $acc['name'] ?? '',
        "until"      => $acc ? (int) $acc['authorized_at'] + SPOTIFY_LIFETIME : null,
    ]);
}

/** spotify.php's address, as the browser sees it (a proxy may hide that from PHP), or null. */
function spotifyRedirectUri($uri): ?string {
    if (!is_string($uri) || strlen($uri) > 500 || !preg_match('~^(https?)://([^/?#@\s]+)(/[^?#\s]*)$~iD', $uri, $m)) return null;
    if (basename($m[3]) !== 'spotify.php') return null;
    $local = preg_match('/^(?:127\.0\.0\.1|\[::1\]):\d+$/D', $m[2]);
    return strtolower($m[1]) === 'https' || $local ? $uri : null;
}

/** API: start signing in. Answers with the Spotify page to open. */
function spotifyConnect($redirect): void {
    $uid = spotifyRequire();
    $redirect = spotifyRedirectUri($redirect);
    if ($redirect === null) apiResponse("error", "Spotify only works over HTTPS. Open this site with an https:// address (http://127.0.0.1 with a port also works).");
    $random   = fn(int $bytes) => rtrim(strtr(base64_encode(random_bytes($bytes)), '+/', '-_'), '=');
    $state    = $random(24);
    $verifier = $random(64);
    $_SESSION['spotify_auth'] = ['state' => $state, 'verifier' => $verifier, 'redirect' => $redirect, 'user' => $uid, 'at' => time()];
    apiResponse("success", "ok", ["url" => spotifyBase('accounts') . '/authorize?' . http_build_query([
        'response_type'         => 'code',
        'client_id'             => spotifyClientId(),
        'scope'                 => SPOTIFY_SCOPES,
        'redirect_uri'          => $redirect,
        'state'                 => $state,
        'code_challenge_method' => 'S256',
        'code_challenge'        => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
    ])]);
}

/** spotify.php: Spotify sent the browser back. Returns "connected", "denied" or "failed". */
function spotifyCallback(array $get): string {
    $auth = $_SESSION['spotify_auth'] ?? null;
    unset($_SESSION['spotify_auth']); // works once
    session_write_close();
    $state = is_string($get['state'] ?? null) ? $get['state'] : '';
    if (!is_array($auth) || $auth['user'] !== currentUserId() || time() - $auth['at'] > SPOTIFY_AUTH_SECS
        || !hash_equals($auth['state'], $state)) return 'failed';
    if (isset($get['error'])) return $get['error'] === 'access_denied' ? 'denied' : 'failed';
    if (!is_string($get['code'] ?? null)) return 'failed';

    [$code, $res] = spotifyHttp(spotifyBase('accounts') . '/api/token', [], [
        'grant_type' => 'authorization_code', 'code' => $get['code'], 'redirect_uri' => $auth['redirect'],
        'client_id'  => spotifyClientId(), 'code_verifier' => $auth['verifier'],
    ]);
    if ($code !== 200 || !is_string($res['access_token'] ?? null) || !is_string($res['refresh_token'] ?? null)) return 'failed';
    [, $me] = spotifyHttp(spotifyBase('api') . '/v1/me', ['Authorization: Bearer ' . $res['access_token']]);
    $name = is_string($me['display_name'] ?? null) ? $me['display_name'] : (string) ($me['id'] ?? '');
    db()->prepare('INSERT OR REPLACE INTO spotify_accounts(user_id, refresh_token, access_token, expires, authorized_at, name) VALUES(?, ?, ?, ?, ?, ?)')
        ->execute([$auth['user'], $res['refresh_token'], $res['access_token'], time() + (int) ($res['expires_in'] ?? 3600), time(), mb_substr($name, 0, 100)]);
    return 'connected';
}

/** API: forget the user's Spotify sign-in. */
function spotifyDisconnect(): void {
    spotifyForget((int) authRequireRealUser()['id']);
    apiResponse("success", "Spotify is disconnected. Imported playlists stay.");
}

/* ─────────────────────────────── Reading ────────────────────────────────── */
/** ["playlist" or "track", id] from a Spotify link or URI, or null. The link itself is never opened. */
function spotifyParseLink($link): ?array {
    if (!is_string($link)) return null;
    $id = '([A-Za-z0-9]{22})';
    if (preg_match("~^(?:https?://)?open\.spotify\.com/(?:intl-[a-z-]+/)?(?:user/[^/?#]+/)?(playlist|track)/$id/?(?:[?#].*)?$~D", trim($link), $m)
        || preg_match("~^spotify:(?:user:[^:]+:)?(playlist|track):$id$~D", trim($link), $m)) return [$m[1], $m[2]];
    return null;
}

/** API: one page of the user's own and followed playlists. */
function spotifyPlaylists($offset): void {
    $uid = spotifyRequire();
    session_write_close();
    $offset = max(0, (int) $offset);
    $res = spotifyGet($uid, 'me/playlists', ['limit' => 50, 'offset' => $offset]);
    $list = [];
    foreach ((array) ($res['items'] ?? []) as $p) {
        if (!is_array($p) || !spotifyParseLink('spotify:playlist:' . ($p['id'] ?? ''))) continue;
        $list[] = [
            "id"    => $p['id'],
            "name"  => (string) ($p['name'] ?? ''),
            "owner" => (string) ($p['owner']['display_name'] ?? ''),
            "count" => (int) ($p['items']['total'] ?? $p['tracks']['total'] ?? 0),
        ];
    }
    apiResponse("success", "ok", ["playlists" => $list, "next" => !empty($res['next']) ? $offset + 50 : null]);
}

/** A Spotify track with the library songs that match it, or null for a podcast or a removed song. */
function spotifySong($t): ?array {
    if (!is_array($t) || ($t['type'] ?? 'track') !== 'track' || trim((string) ($t['name'] ?? '')) === '') return null;
    $title   = (string) $t['name'];
    $artists = array_values(array_filter(array_map(fn($a) => (string) ($a['name'] ?? ''), (array) ($t['artists'] ?? [])), fn($a) => $a !== ''));
    $seconds = (int) round((int) ($t['duration_ms'] ?? 0) / 1000);
    $id      = is_string($t['id'] ?? null) && $t['id'] !== '' ? $t['id'] : 'local-' . substr(sha1($title . "\n" . implode("\n", $artists)), 0, 16);
    return ["id" => $id, "title" => $title, "artists" => $artists, "seconds" => $seconds] + songMatch($title, $artists, $seconds);
}

/** API: the songs of a playlist or song link from $offset on, matched with the library. */
function spotifyPage($link, $offset): void {
    $uid = spotifyRequire();
    session_write_close();
    $parsed = spotifyParseLink($link);
    if ($parsed === null) apiResponse("error", "That isn't a link to a Spotify playlist or song.");
    [$type, $id] = $parsed;
    if ($type === 'track') {
        $song = spotifySong(spotifyGet($uid, "tracks/$id"));
        apiResponse("success", "ok", ["type" => $type, "name" => $song['title'] ?? '', "total" => 1, "songs" => $song ? [$song] : [], "next" => null]);
    }
    $offset = max(0, (int) $offset);
    $name   = $offset === 0 ? (string) (spotifyGet($uid, "playlists/$id", ['fields' => 'name'])['name'] ?? '') : null;
    $res    = spotifyGet($uid, "playlists/$id/items", ['limit' => SPOTIFY_PAGE, 'offset' => $offset]);
    $songs  = [];
    foreach ((array) ($res['items'] ?? []) as $row) {
        $song = spotifySong($row['item'] ?? $row['track'] ?? null); // "track" is the old name
        if ($song) $songs[] = $song;
    }
    apiResponse("success", "ok", [
        "type" => $type, "name" => $name, "total" => (int) ($res['total'] ?? 0), "songs" => $songs,
        "next" => !empty($res['next']) ? $offset + SPOTIFY_PAGE : null,
    ]);
}
