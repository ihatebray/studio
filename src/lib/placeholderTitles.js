/* Spotify's stand-in names for the songs it's still hiding on an album that
   is counting down: "Track 1", "Track 2"… They're swapped for the real
   titles when the album comes out. */

export const isPlaceholderTitle = (s) => /^track\s*\d{1,3}$/i.test(String(s || '').trim());

export const hasPlaceholderTitles = (tracks) => (tracks || []).some((t) => isPlaceholderTitle(t?.title ?? t?.name));
