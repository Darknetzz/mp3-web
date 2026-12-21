<?php
/**
 * changelog.php — CHANGELOG.md as HTML, for the "What's new" dialog.
 *
 * Handles the subset of Markdown the changelog uses: version headings, section
 * headings, paragraphs, bullet lists (with wrapped lines), **bold**, `code`
 * and [links](url) / [reference] links. Everything else is escaped text.
 */
require_once('_includes.php');
requireLogin();
session_write_close();

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: private, max-age=300');

$path = __DIR__ . '/CHANGELOG.md';
if (!is_readable($path)) {
    http_response_code(404);
    exit('<p class="text-secondary">No changelog found.</p>');
}
echo changelogHtml((string) file_get_contents($path));

function changelogHtml(string $md): string {
    $lines = preg_split('/\R/', $md);

    // Reference links: "[2.0.0]: https://..."
    $refs = [];
    foreach ($lines as $i => $line) {
        if (preg_match('/^\[([^\]]+)\]:\s*(\S+)\s*$/', $line, $m)) {
            $refs[strtolower($m[1])] = $m[2];
            unset($lines[$i]);
        }
    }

    $html  = '';
    $para  = [];   // lines of the open paragraph
    $items = [];   // bullets of the open list
    $flush = function () use (&$html, &$para, &$items, $refs) {
        if ($para) {
            $html .= '<p>' . changelogInline(implode(' ', $para), $refs) . '</p>';
            $para = [];
        }
        if ($items) {
            $html .= '<ul>';
            foreach ($items as $item) $html .= '<li>' . changelogInline($item, $refs) . '</li>';
            $html .= '</ul>';
            $items = [];
        }
    };

    $started = false; // skip the title and intro: start at the first version
    foreach ($lines as $line) {
        if (preg_match('/^##\s+(.*)$/', $line, $m) && !str_starts_with($line, '###')) {
            $flush();
            $started = true;
            $html .= '<h3 class="changelogVersion">' . preg_replace('/\d{4}-\d{2}-\d{2}$/', '<time class="relTime" datetime="$0">$0</time>', changelogInline(trim($m[1]), $refs)) . '</h3>';
            continue;
        }
        if (!$started) continue;
        if (preg_match('/^###\s+(.*)$/', $line, $m)) {
            $flush();
            $html .= '<h4 class="changelogSection">' . changelogInline(trim($m[1]), $refs) . '</h4>';
        } elseif (preg_match('/^[-*]\s+(.*)$/', $line, $m)) {
            if ($para) {
                $html .= '<p>' . changelogInline(implode(' ', $para), $refs) . '</p>';
                $para = [];
            }
            $items[] = $m[1];
        } elseif (trim($line) === '') {
            $flush();
        } elseif ($items && preg_match('/^\s+\S/', $line)) {
            $items[count($items) - 1] .= ' ' . trim($line); // wrapped bullet
        } else {
            if ($items) $flush();
            $para[] = trim($line);
        }
    }
    $flush();
    return $html;
}

function changelogInline(string $text, array $refs): string {
    $out = htmlspecialchars($text, ENT_QUOTES, 'UTF-8');
    $out = preg_replace('/`([^`]+)`/', '<code>$1</code>', $out);
    $out = preg_replace('/\*\*(.+?)\*\*/', '<strong>$1</strong>', $out);
    $link = function (string $label, string $url): string {
        if (!preg_match('#^https?://#i', html_entity_decode($url))) return $label;
        return '<a href="' . $url . '" target="_blank" rel="noopener">' . $label . '</a>';
    };
    $out = preg_replace_callback('/\[([^\]]+)\]\(([^)\s]+)\)/', fn($m) => $link($m[1], $m[2]), $out);
    // "[2.0.0]" with a reference definition
    $out = preg_replace_callback('/\[([^\]]+)\](?!\()/', function ($m) use ($refs, $link) {
        $url = $refs[strtolower(html_entity_decode($m[1]))] ?? null;
        return $url === null ? $m[0] : $link($m[1], htmlspecialchars($url, ENT_QUOTES, 'UTF-8'));
    }, $out);
    return $out;
}
