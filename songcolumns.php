<?php
/* ──────────────────────────────────────────────────────────────────────────
 * Columns of the song table (index.php, songtable.js) and each user's layout:
 * which columns are shown, their order and how the library is sorted. The
 * layout is stored under "table" in the user's prefs:
 *   order: [field, …]   visible: {field: bool, …}   sort: "field:asc|desc" or ""
 * A missing key, or a field missing from one, means the default.
 * ────────────────────────────────────────────────────────────────────────── */

/** Every column, in the default order. `switchable` ones can be hidden. */
function songTableColumns(): array {
    return [
        "cover" => [
            "class"    => "coverCell",
            "name"       => "",
            "field"      => "cover",
            "visible"    => true,
            "align"      => "center",
            "switchable" => false,
            "width"      => 48,
            "formatter" => "coverFormatter",
        ],
        "id" => [
            "class"    => "text-muted",
            "name"     => "#",
            "sortable" => true,
            "sort"     => "number",
            "field"    => "id",
            "visible"  => false,
            "align"    => null,
        ],
        "name" => [
            "class"    => "cursor-pointer",
            "name"          => "Name",
            "sortable"      => true,
            "field"         => "name",
            "visible"       => false,
            "align"         => null,
            "formatter" => "nameFormatter",
        ],
        "filename" => [
            "name"     => "Filename",
            "sortable" => true,
            "field"    => "filename",
            "visible"  => false,
            "align"    => null,
        ],
        "folder" => [
            "name"     => "Folder",
            "sortable" => true,
            "field"    => "folder",
            "visible"  => false,
            "align"    => null,
        ],
        "title" => [
            "class"    => "cursor-pointer",
            "name"     => "Title",
            "sortable" => true,
            "field"    => "title",
            "visible"  => true,
            "align"    => null,
            "formatter" => "nameFormatter",
        ],
        "artist" => [
            "name"     => "Artist",
            "sortable" => true,
            "field"    => "artist",
            "visible"  => false,
            "align"    => null,
        ],
        "album" => [
            "name"     => "Album",
            "sortable" => true,
            "field"    => "album",
            "visible"  => false,
            "align"    => null,
        ],
        "year" => [
            "name"     => "Year",
            "sortable" => true,
            "field"    => "year",
            "visible"  => false,
            "align"    => null,
        ],
        "duration" => [
            "class"    => "durationCol",
            "name"     => "Duration",
            "sortable" => true,
            "field"    => "duration",
            "sort"     => "duration",
            "visible"  => true,
            "align"    => null,
        ],
        "lyrics" => [
            "class"     => "lyricsCol",
            "name"      => "Lyrics",
            "sortable"  => true,
            "field"     => "lyrics",
            "sort"      => "lyrics",
            "visible"   => true,
            "align"     => "center",
            "formatter" => "lyricsFormatter",
        ],
        "size" => [
            "class"    => "sizeCol",
            "name"     => "Size",
            "sortable" => true,
            "field"    => "size",
            "sort"     => "number",
            "visible"  => false,
            "align"    => null,
        ],
        "date" => [
            "class"    => "dateCol",
            "name"     => "Date",
            "sortable" => true,
            "field"    => "date",
            "visible"  => false,
            "align"    => null,
            "formatter" => "dateFormatter",
        ],
        "favorite" => [
            "name"      => "",
            "field"     => "favorite",
            "visible"   => true,
            "align"     => "center",
            "formatter" => "favoriteFormatter",
            "switchable" => false,
            "width"      => 44,
        ],
        "queue" => [
            "class"   => "action",
            "name"    => "Queue",
            "field"   => "queue",
            "visible" => true,
            "align"   => "center",
        ],
        "more" => [
            "name"      => "",
            "field"     => "more",
            "visible"   => true,
            "align"     => "center",
            "formatter" => "moreFormatter",
            "switchable" => false,
            "width"      => 44,
        ],
        "download" => [
            "class"   => "action",
            "name"    => "Download",
            "field"   => "download",
            "visible" => false,
            "align"   => "center",
        ],
        "delete" => [
            "class"   => "action",
            "name"    => "Delete",
            "field"   => "delete",
            "visible" => false,
            "align"   => "center",
        ],
    ];
}

/** The default columns: default order, and shown as in `default_table_cols`. */
function songTableDefaults(): array {
    $columns = songTableColumns();
    if (!isAdmin()) unset($columns['delete']); // only admins delete songs
    $shown = array_map(fn($c) => $c === '#' ? 'id' : $c, (array) getConfig('default_table_cols'));
    foreach ($columns as $field => &$column) {
        if ($column['switchable'] ?? true) $column['visible'] = in_array($field, $shown, true);
    }
    return $columns;
}

/** Columns with a user's layout applied. The cover always comes first. */
function songTableLayout(array $columns, array $prefs): array {
    foreach ($prefs['visible'] ?? [] as $field => $on) {
        if (isset($columns[$field])) $columns[$field]['visible'] = $on;
    }
    if (empty($prefs['order'])) return $columns;

    $order = array_values(array_intersect($prefs['order'], array_keys($columns)));
    $previous = null;
    foreach (array_keys($columns) as $field) {
        // Added since the order was saved: goes after the column it follows by default
        if (!in_array($field, $order, true)) {
            $at = $previous === null ? 0 : array_search($previous, $order, true) + 1;
            array_splice($order, $at, 0, [$field]);
        }
        $previous = $field;
    }
    $order = array_merge(['cover'], array_diff($order, ['cover']));
    return array_replace(array_flip($order), $columns);
}

/** Sanitize a layout. Keys that are null are kept: they clear what was saved. */
function tablePrefsClean($prefs): array {
    $clean = [];
    if (!is_array($prefs)) return $clean;
    $columns = songTableColumns();
    foreach (['order', 'visible', 'sort'] as $key) {
        if (array_key_exists($key, $prefs) && $prefs[$key] === null) $clean[$key] = null;
    }
    if (is_array($prefs['order'] ?? null)) {
        $fields = array_filter($prefs['order'], fn($f) => is_string($f) && isset($columns[$f]));
        $clean['order'] = array_values(array_unique($fields));
    }
    if (is_array($prefs['visible'] ?? null)) {
        $clean['visible'] = [];
        foreach ($prefs['visible'] as $field => $on) {
            if (isset($columns[$field]) && ($columns[$field]['switchable'] ?? true)) $clean['visible'][$field] = $on === true;
        }
    }
    if (is_string($prefs['sort'] ?? null)) {
        [$field, $dir] = explode(':', $prefs['sort'], 2) + ['', ''];
        if ($prefs['sort'] === '' || (!empty($columns[$field]['sortable']) && in_array($dir, ['asc', 'desc'], true))) {
            $clean['sort'] = $prefs['sort'];
        }
    }
    return $clean;
}

/** The current user's saved layout ([] without an account: then the browser keeps it). */
function tablePrefs(): array {
    if (currentUserId() <= 0) return [];
    return array_filter(tablePrefsClean(userJson(currentUser(), 'prefs')['table'] ?? null), fn($v) => $v !== null);
}

/** API: save parts of the layout (JSON object). Keys that aren't sent stay as they are. */
function setTablePrefs($prefs): void {
    $prefs = is_string($prefs) ? json_decode($prefs, true) : $prefs;
    if (!is_array($prefs)) apiResponse("error", "Invalid table layout.");
    if (currentUserId() <= 0) apiResponse("error", "There is no account to save this to.");
    $all = userJson(currentUser(), 'prefs');
    $all['table'] = array_filter(array_merge(tablePrefs(), tablePrefsClean($prefs)), fn($v) => $v !== null);
    userUpdate(currentUserId(), ['prefs' => json_encode($all)]);
    apiResponse("success", "Table layout saved.", ["table" => $all['table']]);
}
