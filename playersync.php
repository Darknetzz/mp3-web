<?php

/* ────────────────────────────────────────────────────────────────────────── */
/*                 One player per account, shared by its devices              */
/* ────────────────────────────────────────────────────────────────────────── */
// One of the user's devices is active: it makes the sound (itself or on a
// speaker), keeps the queue and reports its state here. The others show that
// state and send it commands. playersync.js polls playerSync on every device.
// Not the same as a listening session (sessions.php), where every device plays.

const PLAYER_ALIVE_MS       = 45000;      // not heard from for this long: the device is gone
const PLAYER_SEEN_EVERY_MS  = 10000;      // don't write last_seen more often than this
const PLAYER_SPEAKER_MS     = 1800000;    // a speaker whose page is gone may still play (SPEAKER_MS in playersync.js)
const PLAYER_COMMAND_TTL_MS = 15000;      // a device that wakes up later doesn't run it
const PLAYER_COMMAND_KEEP   = 60000;      // ... but the sender can still see it went unanswered
const PLAYER_COMMAND_MAX    = 65536;      // bytes
const PLAYER_DEVICE_TTL_MS  = 2592000000; // forget devices after 30 days
const PLAYER_UPCOMING_MAX   = 20;
const PLAYER_NAME_MAX       = 40;

/** Only for real accounts: with login off, everybody is the same user. */
function playerSyncEnabled(): bool {
    return getConfig("env") !== "demo" && isSignedIn();
}

function playerDeviceId($id): string {
    if (!is_string($id) || preg_match('/^[a-f0-9]{16}$/', $id) !== 1) {
        apiResponse("error", "Invalid device.");
    }
    return $id;
}

function playerText($v): string {
    $v = trim((string) preg_replace('/[\x00-\x1F\x7F]/u', '', is_string($v) ? $v : ''));
    return mb_substr($v, 0, PLAYER_NAME_MAX);
}

/** Sanitize the state the active device reports. */
function playerCleanState($json): array {
    $in = is_string($json) ? json_decode($json, true) : null;
    if (!is_array($in)) apiResponse("error", "Invalid player state.");
    $state = sessionCleanState($in, []);
    unset($state['updated_ms']); // kept in its own column
    $context = is_array($in['context'] ?? null) ? $in['context'] : [];
    $isList  = ($context['type'] ?? '') === 'playlist' && is_string($context['id'] ?? null);
    $state['context'] = [
        "type" => $isList ? "playlist" : "library",
        "id"   => $isList ? mb_substr($context['id'], 0, 100) : null,
        "sort" => playerCleanSort($context['sort'] ?? null),
    ];
    $state['upcoming'] = array_values(array_filter(
        array_slice((array) ($in['upcoming'] ?? []), 0, PLAYER_UPCOMING_MAX),
        function ($s) { return is_string($s) && songPath($s) !== null; }
    ));
    $state['duration'] = max(0, (float) ($in['duration'] ?? 0));
    $state['volume']   = min(1, max(0, (float) ($in['volume'] ?? 1)));
    $state['autoplay'] = !empty($in['autoplay']);
    $state['blocked']  = !empty($in['blocked']); // the browser wants a tap before it plays
    return $state;
}

/** "field:asc", "field:desc", "" (folder order) or null (unknown). */
function playerCleanSort($sort): ?string {
    return is_string($sort) && preg_match('/^([A-Za-z_]{1,30}:(asc|desc))?$/D', $sort) === 1 ? $sort : null;
}

function playerRow(int $user): array {
    $st = db()->prepare('SELECT * FROM player_state WHERE user_id = ?');
    $st->execute([$user]);
    return $st->fetch() ?: ["user_id" => $user, "device_id" => "", "state" => "{}", "version" => 0, "updated_ms" => 0];
}

function playerRowSave(int $user, string $device, array $state, int $now): void {
    db()->prepare('INSERT INTO player_state(user_id, device_id, state, version, updated_ms) VALUES(?, ?, ?, 1, ?)
                   ON CONFLICT(user_id) DO UPDATE SET device_id = excluded.device_id, state = excluded.state,
                   version = version + 1, updated_ms = excluded.updated_ms')
        ->execute([$user, $device, json_encode($state, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), $now]);
}

function playerDevice(int $user, string $device): ?array {
    $st = db()->prepare('SELECT * FROM player_devices WHERE user_id = ? AND device_id = ?');
    $st->execute([$user, $device]);
    return $st->fetch() ?: null;
}

function playerAlive(?array $device, int $now): bool {
    return $device !== null && $now - (int) $device['last_seen_ms'] <= PLAYER_ALIVE_MS;
}

/**
 * When the active device vanished while playing: the last time it was heard
 * from. Nobody knows whether it played on, so the position stops there. Null
 * while it is there, or while a speaker may still be playing without its page.
 */
function playerLostAt(array $row, int $now): ?int {
    $device = playerDevice((int) $row['user_id'], (string) $row['device_id']);
    if (playerAlive($device, $now)) return null;
    $updated = (int) $row['updated_ms'];
    if ($device && $device['cast_name'] !== '' && $now - $updated < PLAYER_SPEAKER_MS) return null;
    return max($updated, (int) ($device['last_seen_ms'] ?? 0));
}

/** The state with the position it has at $now. */
function playerStateAt(array $row, int $now): array {
    $state = json_decode((string) $row['state'], true) ?: [];
    if (!empty($state['playing'])) {
        $state['position'] += ((playerLostAt($row, $now) ?? $now) - (int) $row['updated_ms']) / 1000;
        if (!empty($state['duration'])) $state['position'] = min($state['position'], $state['duration']);
    }
    return $state;
}

/** What a device gets to see. The state only when it is newer than $known. */
function playerView(int $user, string $me, int $known = -1): array {
    $now = sessionNowMs();
    $row = playerRow($user);
    $active = (string) $row['device_id'];
    $st = db()->prepare('SELECT * FROM player_devices WHERE user_id = ? AND (last_seen_ms >= ? OR device_id = ?) ORDER BY name, device_id');
    $st->execute([$user, $now - PLAYER_ALIVE_MS, $active]);
    $devices = [];
    foreach ($st->fetchAll() as $d) {
        $devices[] = [
            "id"    => $d['device_id'],
            "name"  => $d['name'],
            "kind"  => $d['kind'],
            "cast"  => $d['cast_name'],
            "alive" => playerAlive($d, $now),
        ];
    }
    $st = db()->prepare('SELECT id, device_id, command, created_ms FROM player_commands WHERE user_id = ? AND created_ms >= ? ORDER BY id');
    $st->execute([$user, $now - PLAYER_COMMAND_KEEP]);
    $pending = $commands = [];
    foreach ($st->fetchAll() as $c) {
        $pending[] = (int) $c['id'];
        if ($active === $me && $c['device_id'] === $me && $now - (int) $c['created_ms'] <= PLAYER_COMMAND_TTL_MS) {
            $commands[] = ["id" => (int) $c['id']] + (json_decode($c['command'], true) ?: []);
        }
    }
    $version = (int) $row['version'];
    return [
        "active"     => $active,
        "version"    => $version,
        "updated_ms" => (int) $row['updated_ms'],
        "lost_ms"    => playerLostAt($row, $now),
        "state"      => $version !== $known ? (json_decode((string) $row['state'], true) ?: null) : null,
        "devices"    => $devices,
        "commands"   => $commands,
        "pending"    => $pending,
        "server_ms"  => $now,
    ];
}

/** Run $fn while no other request can write. */
function playerLocked(callable $fn) {
    db()->exec('BEGIN IMMEDIATE');
    try {
        $result = $fn();
        db()->exec('COMMIT');
        return $result;
    } catch (Throwable $e) {
        db()->exec('ROLLBACK');
        throw $e;
    }
}

/** Note that a device is there. Writes only when something changed or it was a while ago. */
function playerTouch(int $user, string $device, array $in, int $now): void {
    $old  = playerDevice($user, $device);
    $name = playerText($in['name'] ?? '') ?: "Browser";
    $kind = in_array($in['kind'] ?? '', ['app', 'phone', 'computer'], true) ? $in['kind'] : 'computer';
    $cast = playerText($in['cast'] ?? '');
    if ($old && $old['name'] === $name && $old['kind'] === $kind && $old['cast_name'] === $cast &&
        $now - (int) $old['last_seen_ms'] < PLAYER_SEEN_EVERY_MS) return;
    db()->prepare('INSERT INTO player_devices(user_id, device_id, name, kind, cast_name, last_seen_ms) VALUES(?, ?, ?, ?, ?, ?)
                   ON CONFLICT(user_id, device_id) DO UPDATE SET name = excluded.name, kind = excluded.kind,
                   cast_name = excluded.cast_name, last_seen_ms = excluded.last_seen_ms')
        ->execute([$user, $device, $name, $kind, $cast, $now]);
    if (!$old) {
        db()->prepare('DELETE FROM player_devices WHERE user_id = ? AND last_seen_ms < ?')->execute([$user, $now - PLAYER_DEVICE_TTL_MS]);
    }
}

/** API: every action of this file. */
function playerApi(string $action, array $in): void {
    if (!playerSyncEnabled()) apiResponse("error", "Sign in to share playback between devices.");
    $user = currentUserId();
    $me   = playerDeviceId($in['device'] ?? null);
    session_write_close(); // don't hold up this browser's other requests
    if ($action === 'playerSync')     playerSync($user, $me, $in);
    if ($action === 'playerCommand')  playerCommand($user, $me, $in);
    if ($action === 'playerTransfer') playerTransfer($user, $me, $in);
    if ($action === 'playerBye')      playerBye($user, $me, $in);
}

/**
 * Heartbeat of a device. With `state` it reports as the active one, which it
 * may become with `claim` when there is none. `ack` is the last command it ran,
 * `released` (its last position) means it went quiet after losing the role.
 */
function playerSync(int $user, string $me, array $in): void {
    $now    = sessionNowMs();
    $state  = isset($in['state']) ? playerCleanState($in['state']) : null;
    $ack    = (int) ($in['ack'] ?? 0);
    $denied = false;
    if ($state !== null || $ack > 0 || isset($in['released'])) {
        $denied = playerLocked(function () use ($user, $me, $in, $state, $ack, $now) {
            playerTouch($user, $me, $in, $now);
            $row = playerRow($user);
            if ($ack > 0) {
                db()->prepare('DELETE FROM player_commands WHERE user_id = ? AND ((device_id = ? AND id <= ?) OR created_ms < ?)')
                    ->execute([$user, $me, $ack, $now - PLAYER_COMMAND_KEEP]);
            }
            if (isset($in['released'])) {
                $current = json_decode((string) $row['state'], true) ?: [];
                if (($current['waiting_for'] ?? null) === $me) {
                    unset($current['waiting_for']);
                    $current['position'] = max(0, (float) $in['released']);
                    playerRowSave($user, (string) $row['device_id'], $current, $now);
                }
                return false;
            }
            if ($state === null) return false;
            $active = (string) $row['device_id'];
            $free   = $active === '' || !playerAlive(playerDevice($user, $active), $now);
            if ($active !== $me && !($free && !empty($in['claim']))) return true;
            playerRowSave($user, $me, $state, $now);
            return false;
        });
    } else {
        playerLocked(function () use ($user, $me, $in, $now) {
            // Back after it vanished: go on from where it was last heard from
            $row = playerRow($user);
            if ($row['device_id'] === $me && playerLostAt($row, $now) !== null) {
                $state = playerStateAt($row, $now);
                if (!empty($state['playing'])) playerRowSave($user, $me, $state, $now);
            }
            playerTouch($user, $me, $in, $now);
        });
    }
    $known = $denied ? -1 : (int) ($in['version'] ?? -1);
    apiResponse($denied ? "conflict" : "success", $denied ? "Another device is playing." : "ok", playerView($user, $me, $known));
}

/** Send the active device something to do. */
function playerCommand(int $user, string $me, array $in): void {
    $now     = sessionNowMs();
    $json    = (string) ($in['command'] ?? '');
    $command = strlen($json) <= PLAYER_COMMAND_MAX ? json_decode($json, true) : null;
    if (!is_array($command) || !is_string($command['do'] ?? null)) apiResponse("error", "Invalid command.");
    $active = (string) playerRow($user)['device_id'];
    if ($active === '') apiResponse("error", "No device is playing.", playerView($user, $me));
    unset($command['id']);
    db()->prepare('DELETE FROM player_commands WHERE created_ms < ?')->execute([$now - PLAYER_COMMAND_KEEP]);
    db()->prepare('INSERT INTO player_commands(user_id, device_id, command, created_ms) VALUES(?, ?, ?, ?)')
        ->execute([$user, $active, json_encode($command, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), $now]);
    apiResponse("success", "ok", ["sent" => (int) db()->lastInsertId()]);
}

/**
 * Make `target` the active device (this one, or another that is there). It
 * waits for the old one to go quiet: `waiting_for` in the state, until that
 * device answers with `released`. `playing` overrides whether it plays.
 */
function playerTransfer(int $user, string $me, array $in): void {
    $target = playerDeviceId($in['target'] ?? $me);
    $now    = sessionNowMs();
    $error  = playerLocked(function () use ($user, $me, $target, $in, $now) {
        playerTouch($user, $me, $in, $now);
        if (!playerAlive(playerDevice($user, $target), $now)) return "That device is no longer there.";
        $row = playerRow($user);
        $old = (string) $row['device_id'];
        if ($old === $target) return null;
        $state = playerStateAt($row, $now) ?: playerCleanState('{}');
        if (isset($in['playing'])) $state['playing'] = !empty($state['song']) && $in['playing'] === '1';
        unset($state['waiting_for']);
        if ($old !== '' && playerAlive(playerDevice($user, $old), $now)) $state['waiting_for'] = $old;
        db()->prepare('DELETE FROM player_commands WHERE user_id = ?')->execute([$user]); // meant for the old one
        playerRowSave($user, $target, $state, $now);
        return null;
    });
    if ($error !== null) apiResponse("error", $error, playerView($user, $me));
    apiResponse("success", "ok", playerView($user, $me));
}

/** The page closes, or with `leave` goes separate. A speaker plays on without its page. */
function playerBye(int $user, string $me, array $in): void {
    $now = sessionNowMs();
    playerLocked(function () use ($user, $me, $in, $now) {
        $device = playerDevice($user, $me);
        if (!$device) return;
        $row = playerRow($user);
        if ($row['device_id'] === $me && ($device['cast_name'] === '' || !empty($in['leave']))) {
            $state = playerStateAt($row, $now);
            if (isset($in['position'])) $state['position'] = max(0, (float) $in['position']);
            $state['playing'] = false;
            playerRowSave($user, $me, $state, $now);
        }
        db()->prepare('UPDATE player_devices SET last_seen_ms = ? WHERE user_id = ? AND device_id = ?')
            ->execute([$now - PLAYER_ALIVE_MS - 1, $user, $me]);
    });
    apiResponse("success", "ok");
}
