/* What changed in each version, newest first. Shown in Settings → System →
   Changelog, and as What's new the first time an update opens. Add an entry
   here with every release.

   An entry has either `notes` (a plain list) or `sections`: headed groups
   (New, Changed, Fixed) whose items are a string, or { lead, text, sub }
   where `lead` is set in bold before the text and `sub` is an indented list. */

export const CHANGELOG = [
  {
    version: '0.1.6',
    date: '2026-12-23',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'New Releases', text: 'Rebuilt around cover art, with rows for Albums, Singles and EPs, and Coming Soon. Generally works the same, just a new coat of paint.' },
          { lead: 'Playlist Pages', text: 'Retired the old playlist look for a more common one seen in other apps. Still unsure if this will be the final design, i am extremely indecisive.' },
          { lead: 'Auto Sync', text: 'Songs you add on Spotify to a playlist you imported to Studio, now show up in Studio by themselves.', sub: [
            'Studio checks when it opens, every half hour, and when you open a playlist. A message says which songs came in and where. Songs added get a temporary NEW tag so you know which ones were added. Pick and choose which songs get added will come at a later date.',
            'You can auto sync whenever inside your playlist under the ‘...’ menu.',
          ] },
          { lead: 'Animated Reactions', text: 'Joycon Animated Emoji’s were added for songs you send to your friends. Try it out or don’t, idrc.' },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Player Buttons', text: 'The buttons in the Now Playing bar are bigger and clearer, with new Shuffle and Repeat icons.' },
          { lead: 'Listen Along', text: 'Listen Along is turned off for now. I’m not happy with the UI design or how it works currently. This will return at a later date.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed setup showing again after an update, with your theme and other settings back to the start. Updating now saves everything before Studio restarts, and Studio keeps a copy of your settings that it puts back if they’re ever lost.',
          'Fixed “Spotify isn’t letting it play on this account right now” staying under Spotify Player in Settings after switching to another Spotify account. It now clears once Studio’s player plays a song or a different account signs in.',
        ],
      },
    ],
  },
  {
    version: '0.1.5',
    date: '2026-12-08',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Soloist', text: 'If Spotify won’t let Studio play songs on your account, Studio now plays them through Soloist, Spotify’s own player.', sub: [
            'A short guide opens the first time Spotify refuses a song. It shows where to make your Soloist key, downloads Soloist from Spotify, and has you pick Studio once in a Spotify app.',
            'Studio starts Soloist when it opens, closes it when you quit, and keeps it up to date by itself.',
            'Soloist accounts get Spotify Quality in Settings under Playback, up to Lossless.',
            'Autoplay is in Settings under Playback too. It follows Spotify’s own Autoplay setting, so if you don’t like Autoplay, turn it off in your Spotify settings in the Spotify app or web player.',
            'Switch between Studio’s player and Soloist any time in Settings under Playback, Spotify Player. The song keeps playing from the same spot.',
            'Your key, Restart and Remove are in Settings under Accounts.',
          ] },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Settings', text: 'Settings has been redesigned. Six sections down the side (Look, Playback, Library, Social, Accounts and About), and inside each one, settings in tidy groups with one control per row.', sub: [
            'Find a Setting at the top finds any setting by name and takes you straight to it.',
            'Pick a theme in one click: Cover Colors, Dark, Immerse, or Custom. Custom’s Fine-Tune opens right below it to choose the color behind each part of the app.',
            'Longer choices are drop-down menus, and what each group does is said once, under it.',
            'Settings that came in pairs are one row now: Volume Normalization and its level, Playing From and where it shows, Rich Presence and hiding it while paused, and copied Spotify links and their card.',
            'Font is one row. Its menu shows every font in its own face, with a search and Add Font Files.',
            'Accounts are one row each, with what they need right there. Developer Keys sit in Spotify’s group, open.',
            'The Date Added and Plays columns are check boxes under Library, and Compact Mode’s options sit right under Window Layout while Compact is on.',
            'Active Tab Marker is gone. The sidebar marks your tab the same way for everyone.',
          ] },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed Settings showing “Signed In” instead of your Spotify account when Spotify was busy as you signed in. Studio now shows your name, your plan and your profile picture, and fills them in by itself if they’re missing.',
        ],
      },
    ],
  },
  {
    version: '0.1.4',
    date: '2026-12-08',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Profiles and Friends', text: 'Make a profile, add friends, and see what they’re listening to. Click your picture at the top right to start.', sub: [
            'Sign in with Discord. Studio only asks Discord who you are. Your name, handle, picture and banner start from Discord and are yours to change.',
            'Your profile has a picture and a banner (GIFs work too), an about line, one colour or two, three pinned records, and your top songs this month. Edit Profile in your card’s menu turns the card itself into the editor.',
            'Click the friends button beside the moon to see your friends, grouped by who’s listening, online and offline. Add someone by their handle or friend code.',
            'Click a friend to see their card: what they’re playing right now, how far in, and a button to join their Listen Along session if they’re in one.',
            'Choose Online, Away (set on its own after 10 minutes away), Do Not Disturb or Invisible, turn Share What I’m Playing on or off, and set a custom status that clears when you want.',
            'Message friends right in the friends list, and send them songs. A song you’re sent has Play and Queue in the chat.',
            'Send to Friend is in every song’s menu, with the friends you talk to most right there. One click sends it.',
            'Friends, chats and profile cards all open in one spot at the top right of the page, and never cover Lyrics or the Queue.',
            'A little sound plays when a friend sends you something: Chime or Sparkle, or off, in Settings under Layout. Quiet on Do Not Disturb.',
            'Each computer signs in with its own key, kept encrypted on that computer. Account and Security lists every computer signed in, and removes any of them at once.',
            'Signing in also turns on Discord Rich Presence, with no Application ID to set up.',
          ] },
          { lead: 'Setup', text: 'First launch has been redesigned, with one step per screen.', sub: [
            'Connect Spotify and see your account come through, then pick which of your playlists to bring over.',
            'Pick Cover Colors, Dark or Immerse, and the window changes to show you each one.',
            'Sign in with Discord to make your profile, and choose whether Discord shows what you’re playing.',
            'Soulseek, Backup Search and Twitch Requests can be set up right there, or skipped.',
            'Finishing takes you straight to your music instead of Settings.',
          ] },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Search', text: 'Search has been rebuilt to find what you mean without having to type it exactly, and still put the right thing first.', sub: [
            'Symbols, accents and apostrophes no longer matter: “me and you” finds “Me & You”, “dont” finds “Don’t”, “beyonce” finds “Beyoncé”, “asap rocky” finds “A$AP Rocky” and “maad city” finds “m.A.A.d city”.',
            'Shorthand works both ways: “nothing compares to you” finds “Nothing Compares 2 U”, and “seven nation army” finds “7 Nation Army”.',
            'Type it however you’d say it: “starboy by the weeknd”, “weeknd starboy” and “drake future” all find the song.',
            'Small typos are forgiven, like “blinding ligths” or “marow”, but only when nothing matches exactly, so look-alike names don’t crowd the real result.',
            'Words spaced differently still match, like “acdc” for “AC/DC” or “slowmo” for “Slow-Mo”.',
            'Searching a song finds the original first, with its remix, live or sped up versions just below. Add “remix” or “live” to get that version first.',
            'Searching a name that’s both an artist and an album or song shows the album and song with that exact name too, not only the artist’s releases.',
            'Spotify’s own top three results always come first in each section, in Spotify’s order, with everything else ranked under them.',
            'The search boxes on Songs, Albums, Artists and playlists work the same way.',
          ] },
          { lead: 'Compact Mode', text: 'The top bar now stays put in compact mode, so search, friends and your profile are always one click away. Only the library tucks away, and comes back when you move to the left edge.', sub: [
            'To hide the top bar too, set Top Bar to Show on Hover in Settings under Layout. It comes down when you move to the top edge, and the page moves down to make room instead of being covered.',
          ] },
          { lead: 'Discord', text: 'Rich Presence no longer needs an Application ID or an imgbb key. Turn it on and it works. Covers you set yourself show on Discord while you’re signed in.' },
          { lead: 'Settings', text: 'Layout has its own Compact Mode and Notifications sections, and every setting is named the same way.' },
          { lead: 'Cover Colors', text: 'Pages that take their color from the cover now use all of it, top to bottom, instead of a fade across the top. Library Pages in Settings is now Cover Art or Color, and the album view in search and artist pages match.' },
          { lead: 'Equalizer', text: 'The Equalizer has been removed.' },
          { lead: 'Fullscreen', text: 'Fullscreen Now Playing has been removed for now. Lyrics, the Queue and Info are all in the side panel.' },
          { lead: 'Search Footer', text: 'The Fast and Best switch has been removed. Search always uses Fast. To look for lossless copies, switch the search box to Soulseek.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed artist banners changing two or three times as an artist page opened. Studio now picks one banner, shows it once, and remembers it, so the next visit shows it straight away.',
          'Fixed searches matching words inside other words, like “love” finding “Glove”.',
          'Fixed fonts you add in Settings → Font splitting into one font per file, all at regular weight, when the file names had extra codes in them. Studio now reads each file’s font name and weight from the file itself.',
          'Fixed Spotify songs playing with no sound after Studio sat open for a while, with the lyrics still scrolling after you paused. When the sound device sleeps or changes, Studio now reopens it and keeps playing, and pausing stops the lyrics at once. Run npm run setup:spotify once to get the fix.',
          'Fixed the empty space under the last song when you scroll to the bottom of your library.',
        ],
      },
    ],
  },
  {
    version: '0.1.3',
    date: '2026-11-30',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Listen Along', text: 'Listen to music with friends, in perfect sync, wherever they are.', sub: [
            'Click the Listen Along button in the Now Playing bar, then Start. Whatever you’re playing keeps going.',
            'Friends join by typing the six-character code you send them. It joins as soon as all six are in.',
            'Everyone hears the same moment of the same song, kept in sync the whole way through.',
            'Anyone can add songs to Up Next, drag them into a new order or remove them.',
            'Each song plays from Spotify or from your own copy, whichever you have.',
            'Recent Sessions lets you rejoin a session you were in, with what’s playing and how many are listening.',
          ] },
          { lead: 'The Hangout', text: 'Open a session big, with everyone and everything in one place.', sub: [
            'The song playing, its cover and its lyrics, synced, on the left.',
            'Chat, Up Next and People on the right.',
            'Send reactions that pop up for everyone.',
            'Shrink it back to a small panel that you can drag anywhere, so the rest of Studio stays usable.',
          ] },
          { lead: 'Session Bar', text: 'While you’re in a session, a bar above the Now Playing bar shows who you’re with.', sub: [
            'The latest chat message shows there for a moment, then the song and who added it.',
            'Open Hangout opens the session, with a count of messages you haven’t read.',
            'Studio tells you when someone joins or leaves.',
          ] },
          { lead: 'Host Controls', text: 'The host decides who can add songs and who can pause and skip.', sub: [
            'Find them behind the gear at the top of the session.',
            'Make someone else host or remove them from People.',
            'Leave hands the session to someone else. End Session ends it for everyone.',
          ] },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Now Playing Menu', text: 'The menu is now only about the song. Fullscreen, Dark Mode, Immerse, Change Colors and Compact Mode moved into a Display option that opens beside it.' },
          { lead: 'Album View', text: 'Auto, Dark, Color, Full Color and Immerse are now in one Look button at the top.', sub: [
            'An album you already have all of no longer shows the download Quality or Sources.',
          ] },
          { lead: 'Artists', text: 'Artists without a photo now show their album cover instead of their initials.', sub: [
            'Play counts only show once you’ve played an artist.',
          ] },
          { lead: 'Songs', text: 'When the list gets narrow, like in a small window with the side panel open, the artist moves under the title and the song length stays in view.', sub: [
            'The A to Z letters along the side show every other letter in a short list, so they no longer run into each other.',
          ] },
          { lead: 'Buttons', text: 'The last few round buttons, like Follow, Connect Spotify and the cover buttons in Edit Info, now match the rest of Studio.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed music pausing and staying paused after Studio reconnected to Spotify, most often partway through a long playlist with Studio minimized.',
          'Fixed Spotify songs not picking back up after the Spotify helper restarted.',
          'Fixed countdown albums keeping their hidden “Track 1”, “Track 2”… names after they came out. The real names now show the moment the album is out, and albums and saved songs that were stuck fix themselves.',
          'Fixed albums counting as out the evening before their release day in the Americas.',
        ],
      },
    ],
  },
  {
    version: '0.1.2',
    date: '2026-11-04',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Pop Out Playlists', text: 'Pop a playlist out of Studio into a window of its own.', sub: [
            'Click Pop Out at the top of any playlist.',
            'Put it on another monitor and size it however you like. It opens where you left it next time.',
            'It keeps the playlist’s design, Dark or Immerse included, with the song playing along the bottom.',
            'Its cover and name sit in the top bar, with play, shuffle, edit, a search box for its songs and a Sort menu in one row below.',
            'Keep on Top holds it above your other windows, including games running in a window.',
            'Play, skip, edit and reorder right from it. Return to App puts it back.',
          ] },
          { lead: 'Playlist Lyrics', text: 'See the playing song’s lyrics right in a playlist, popped out or not.', sub: [
            'Click the lyrics button beside the volume at the bottom.',
            'They show in a card over the songs, scrolling along with the line being sung in the middle.',
            'Drag the card by its top to put it anywhere. It stays where you leave it.',
            'Click a line to jump to it.',
          ] },
          { lead: 'Sort Playlists', text: 'Sort a playlist by title, artist, album or length.', sub: [
            'Click a column heading. Click it again to reverse the order, and a third time to go back to the playlist’s own order.',
            'A sorted playlist plays in the order it shows.',
            'Each playlist remembers how it’s sorted.',
          ] },
          { lead: 'Soulseek Search', text: 'Search Soulseek on its own, right from the search box.', sub: [
            'Switch the search box from Spotify to Soulseek at the top right.',
            'Results show up as people answer instead of after a long wait, as albums and songs.',
            'Only results that actually match your search are shown.',
            'Artists whose names are blocked on Soulseek still turn up, by searching their album or song name for you too.',
          ] },
          { lead: 'Soulseek Folders', text: 'Click any Soulseek folder to see every song in it before you download.', sub: [
            'It asks that person for the whole folder, not only the songs your search matched.',
            'See every song with its length, and the album cover when there is one.',
            'Download the whole folder, click songs to pick a few, or grab one at a time, with progress on each song.',
            'Other Copies lets you get the same album from someone else.',
            'Folders in Best results open the same way.',
          ] },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Playlist View', text: 'Immerse now always takes its colors from the song playing, and fades smoothly from one song to the next.', sub: [
            'The Mostly line under a playlist’s name has been removed.',
          ] },
          { lead: 'Progress Bar', text: 'The progress bar in the Now Playing bar, fullscreen and playlists now moves smoothly instead of in small steps.' },
          { lead: 'Search', text: 'The start screen is simpler and says what search covers. The switch at the top picks Spotify or Soulseek.' },
          { lead: 'Now Playing Menu', text: 'The menu in the Now Playing bar now has Remove from Library, for the song playing.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed MP3s from Soulseek showing no bitrate, so a 320 ranked the same as a copy of unknown quality.',
          'Fixed Soulseek searches always taking ten seconds or more, even when people answered right away.',
          'Fixed Best finding only some of an album’s songs on Soulseek.',
          'Fixed clicking a Soulseek folder in Best results downloading only the few songs your search matched, without showing what was in it.',
        ],
      },
    ],
  },
  {
    version: '0.1.1',
    date: '2026-10-23',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Volume Normalization', text: 'Songs mastered much louder than the rest are turned down to match, for Spotify songs and your own files.', sub: [
            'Quiet songs are left as they are.',
            'Choose Quiet, Normal or Loud. Normal matches Spotify and is on by default.',
            'Find it in Settings → Audio.',
          ] },
          { lead: 'Equalizer', text: 'Ten bands with presets, for local files and Spotify songs alike.', sub: [
            'Raising a band lowers everything else a little, so nothing distorts.',
            'Find it in Settings → Audio.',
          ] },
          { lead: 'Spotify Lyrics', text: 'Lyrics now come from Spotify first when you’re signed in.', sub: [
            'Synced to the exact version playing, so clean and explicit songs each get the right words.',
            'The next song’s lyrics are fetched ahead, so they show as it starts.',
          ] },
          { lead: 'Playlist View', text: 'Your playlists open in the same pop-out as albums, with a design of their own.', sub: [
            'See how long a playlist runs, who’s mostly on it and the album each song is from.',
            'The song playing sits along the bottom with its controls and volume.',
            'Edit Playlist works right there: rename it, change its cover, drag songs into a new order, remove songs or delete the playlist.',
            'Playlists from Spotify, Liked Songs and mixes get the same look.',
            'Choose Dark or Immerse at the top, and whether Immerse takes its colors from the song playing or the playlist’s cover.',
          ] },
          { lead: 'Scroll for Volume', text: 'Scroll over the volume slider to change it. Steps get smaller near the bottom.' },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Volume', text: 'The middle of the volume slider is a little quieter. Full volume is the same.' },
          { lead: 'Spotify Sound', text: 'Spotify songs are converted to your sound card’s rate with a higher quality resampler, so the highs come through cleaner.' },
          { lead: 'Lyrics Browser', text: 'Redesigned to make picking the right lyrics easier.', sub: [
            'Versions with the same words are one row, each marked Synced or Plain and Explicit or Clean.',
            'Other songs are kept apart under Other Results.',
            'The preview shows which lines differ from the lyrics showing now.',
          ] },
          { lead: 'Settings', text: 'A new Audio page holds Gapless Playback, Volume Normalization and the Equalizer.' },
          { lead: 'Playing From', text: 'Now works wherever you play from, including your own albums and playlists.', sub: [
            'Anywhere else it shows the album the song is on.',
            'Show it beside the artist or on its own line, or turn it off, in Settings → Layout.',
            'A playlist always gets its own line.',
          ] },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed songs sometimes playing quieter than the volume slider until you moved it.',
          'Fixed volume disappearing from the Now Playing bar when the window was narrow. It now folds into a speaker button that opens it, and scrolling over the button changes it too.',
          'Fixed the Windows volume mixer doing nothing to Spotify songs. Studio’s entry now controls everything it plays.',
          'Fixed WMA and Apple Lossless files importing but never playing. They’re now converted to FLAC as you import them, with nothing lost.',
          'Fixed search showing only one artist, or none, for a word that’s also a song title.',
          'Fixed search listing the same artist more than once, and searching an artist’s name showing only some of their albums.',
          'Fixed search closing when you opened the album of a song you have from it.',
          'Fixed Genius lyrics showing instead of synced lyrics that were available.',
          'Fixed synced lyrics and the progress bar running ahead of what you hear on Spotify songs.',
          'Fixed synced lyrics on Spotify songs sometimes falling behind or stopping, then skipping lines to catch up.',
          'Fixed a lyrics version you picked not sticking when the song played from Spotify one time and from your file another.',
          'Fixed the lyrics browser listing other songs among a song’s versions, and finding more when you searched than when it opened.',
          'Fixed rows in search and in the album and playlist pop-out staying highlighted after the pointer left them, along with a few cards and buttons elsewhere that could stay lit the same way.',
        ],
      },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-10-20',
    sections: [
      {
        heading: 'Important Note',
        items: [
          { lead: 'What’s Next', text: 'For the next couple of updates, they will heavily focus on bug fixes, UI polish and smaller refinements to make Studio more consistent and reliable. Bigger features will follow once these foundations are in a great place.' },
        ],
      },
      {
        heading: 'New',
        items: [
          { lead: 'One Album View', text: 'Every album opens in the same view as search, yours or Spotify’s. That includes the Albums tab, Home, Spotify links, countdowns and Go to Album. Choose Dark, Color, Full Color or Immerse right in the view. Auto follows your settings. Album & Playlist layouts have been removed.' },
          { lead: 'Playing From', text: 'The playlist or album you’re playing (through Search or the Home Page) appears beside the artist in the Now Playing bar. Click it to reopen the source with the current song selected. It’s also available from the … menu. This is a work in progress and will be improved over time to work in other areas.' },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Undo', text: 'Deleting a playlist, removing a song from a playlist or removing a song from the queue now happens immediately without needing confirmation, with Undo available to restore it. Only Clear Library and Delete Everything require confirmation.' },
          { lead: 'Empty Lists', text: 'Empty lists and searches with no matches now share a consistent layout.' },
          { lead: 'Fullscreen', text: 'The tabs now follow the same order as the side panel: Queue, Lyrics, Info.' },
          { lead: 'New Releases', text: 'One-song releases can be played from their row and saved with the button at the end without needing to open them first.' },
          { lead: 'Settings', text: 'Spotify Links and Link Card are now under the Connections tab.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed a playlist song’s menu offering to remove its whole album from your library.',
          'Fixed searching on the Albums page not filtering the albums.',
          'Fixed monthly listeners showing twice on artist pages.',
          'Fixed A LOT more UI inconsistencies and bugs across the entire app, including but not limited to: page views, layouts, buttons, text, menus and more.',
          'Removed unused code in multiple areas.',
        ],
      },
    ],
  },
  {
    version: '0.0.9',
    date: '2026-10-18',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Record Colors', text: 'Studio colors the Now Playing bar, side panel and library pages to match the cover of the song playing. Now you can choose that color yourself, one record at a time.', sub: [
            'Hover the song in the Now Playing bar to see six colors from its cover.',
            'Pick one or choose any color you like with the color wheel.',
            'Your pick is saved for that record and used every time it plays.',
            'Auto goes back to the color Studio picks.',
            'Also in the bar’s … menu. Turn off the hover in Settings → Color.',
          ] },
          { lead: 'Keyboard Shortcuts', text: 'Control playback and the Now Playing bar from your keyboard.', sub: [
            'Press ? to see every shortcut.',
            'Also in Settings → System and next to each item in the … menu.',
          ] },
          { lead: 'Clear Queue', text: 'Empty everything up next in one click from the queue panel. Undo puts the songs back.' },
          { lead: 'Favorites', text: 'Hearting a song plays a little burst of hearts.' },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Settings', text: 'Clearer and shorter descriptions. Immerse now sits below Dark mode.' },
          { lead: 'Search', text: 'A cleaner start screen. Songs now show up once instead of once per release. Recent searches are hidden for now and will return in a later update.' },
          { lead: 'Dark Mode', text: 'Search, menus and windows now use the same color as the rest of the app.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed local songs skipping to the next song partway through.',
          'Fixed library page colors not matching the Now Playing bar.',
          'Fixed some covers turning the app gray.',
          'Fixed Auto picking yellow, gray or skin tones over a cover’s real color.',
          'Fixed search showing a song from a compilation instead of the artist’s own release.',
          'Fixed the side panel showing two shades when set to Match bar.',
        ],
      },
    ],
  },
  {
    version: '0.0.8',
    date: '2026-10-17',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Blocked Songs', text: 'Keep songs off your stream. Block a song or every song by an artist and chat can’t request it.', sub: [
            'Clean, remix and remastered versions of a blocked song are blocked too.',
            'Manage them in Settings → Connections → Twitch.',
          ] },
          { lead: 'Media Keys', text: 'Play, pause and skip with your keyboard’s media keys. Added Windows media support as well.' },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Song Requests', text: 'Requests now play in the order they came in.', sub: [
            'Your own Play next still goes first.',
            'Requests stay in line when you play another album or turn on shuffle.',
            'A song that’s already playing or waiting can’t be requested again.',
          ] },
          { lead: 'Performance', text: 'Studio is faster and lighter across the board.', sub: [
            'Immerse is much easier on your graphics card, especially with a game open.',
            'Big libraries and long playlists scroll smoothly.',
            'Covers and artist photos load faster while using less memory.',
            'Search keeps up as you type, even in big libraries.',
            'Local songs start playing sooner.',
          ] },
          { lead: 'Smoother Colors', text: 'Changing the background of the Now Playing bar, side panel or library pages now fades instead of cutting.' },
          { lead: 'Search', text: 'Improved Dark Mode UI.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed Auto colors changing after a restart and songs from the same album getting different colors.',
        ],
      },
    ],
  },
  {
    version: '0.0.7',
    date: '2026-10-15',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Streamer Mode', text: 'Let your Twitch chat pick the music! Viewers type !sr with a song name or a Spotify link, and it plays next.', sub: [
            'Each request pops up as a card showing the song and who asked for it.',
            'Choose who can request and how long viewers wait between requests.',
            'Turn it on in Settings → Connections → Twitch. No Twitch sign-in needed.',
          ] },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Discord Covers', text: 'Covers of saved Spotify songs now reach Discord faster and no longer need an imgbb key.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed Discord showing the original cover after you changed a song’s cover.',
        ],
      },
    ],
  },
  {
    version: '0.0.6',
    date: '2026-10-13',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Dark Mode', text: 'We heard you like dark mode... Try it out by clicking the "Moon" icon in the top bar!' },
          { lead: 'Immerse', text: 'Now also flows behind the Songs, Albums and Artists pages as one gradient across the whole window. It also moves more smoothly and fades in and out instead of cutting to the next.' },
          { lead: 'Poster Layout', text: 'Rebuilt so covers look their best.', sub: [
            'Covers from Spotify are now saved in HD, so they stay sharp at any size.',
            'The cover is placed to keep its subject in view. Drag it to move it, double-click to reset.',
            'Titles stay readable on bright or busy covers.',
          ] },
          { lead: 'Lyric Highlight', text: 'Color the playing line with your accent color. Turn it on from the Lyrics tab.' },
          { lead: 'Playlist Layout', text: 'Playlists can have their own layout, separate from albums. Find it in Settings → Layout.' },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Smoother', text: 'Starting a song, opening the side panel and switching to compact mode are now animated and no longer stutter.' },
          { lead: 'Layouts', text: 'Cleaned up inconsistencies and removed some layouts.' },
          { lead: 'Discord', text: 'Covers reach Discord faster and arrive together with the song.' },
          { lead: 'Window Moving', text: 'Grab any empty space in the top bar to move the window.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed lyrics bouncing as the line changed.',
          'Fixed the … menu getting cut off and not closing when clicking elsewhere.',
          'Fixed faint bands behind the cover in fullscreen.',
          'Fixed the visualizer flickering when opening search.',
          'Fixed many more UI inconsistencies.',
        ],
      },
    ],
  },
  {
    version: '0.0.5',
    date: '2026-10-12',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Playing Indicator', text: 'Choose how the playing song is marked in every list: Bars, Beacon or Signal. Find it in Settings → Layout.' },
          { lead: 'Discord Setup', text: 'Setup now walks you through connecting Discord, step by step.' },
          { lead: 'Artist Links', text: 'Click an artist’s name in the Now Playing bar or on Home to open their page.' },
          { lead: 'Scrolling Titles', text: 'Long song titles scroll in the Now Playing bar.' },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Page Headers', text: 'Every tab now shares one clean header, with less empty space above it.' },
          { lead: 'Spotify Links', text: 'Copied links now show up in Studio almost instantly.' },
          { lead: 'Discord Settings', text: 'Moved to Settings → Connections.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed the playing song not being marked in My Spotify, on artist pages and in search.',
          'Fixed extra space between the controls and Popular on artist pages.',
        ],
      },
    ],
  },
  {
    version: '0.0.4',
    date: '2026-10-09',
    sections: [
      {
        heading: 'New',
        items: [
          { lead: 'Playback', text: 'Songs on artist pages and in search can now be played without being saved to your library.' },
          { lead: 'Unreleased Songs', text: 'Songs that aren’t out yet are shown but locked. They can’t be played or saved until their release date.' },
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Artist Pages and Albums', text: 'Slightly redesigned to match the rest of Studio.' },
          { lead: 'Previews', text: 'Song previews have been removed. Songs now play in full.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed Genius lyrics taking priority over synced lyrics from LRCLIB (i hope).',
          'Fixed slow Discord status updates and custom covers not loading.',
          'Fixed Discord covers that failed to upload never being retried.',
          'Fixed songs pausing for long stretches with a "slowing playback" notice. Studio now reconnects to Spotify right away.',
          'Fixed songs with the same title on different albums, such as live versions, being marked as saved. Search now shows both versions instead of one.',
          'Fixed artist pages stuttering when you start to scroll.',
          'Fixed many more UI inconsistencies.',
        ],
      },
    ],
  },
  {
    version: '0.0.3',
    date: '2026-10-07',
    sections: [
      {
        heading: 'New',
        items: [
          {
            lead: 'Open Spotify links in Studio',
            text: 'You can now COPY a Spotify link from anywhere (Discord, your browser, a message) and a card will pop up in Studio automatically showing the cover, title and artist, with buttons to play it or save it to your library. It works for songs, albums, playlists and artists.',
            sub: [
              'Clicking a link still opens it in your browser or the Spotify app. Studio only picks up links you copy.',
              'You can also paste the link in the search bar for instant results.',
              'Choose how the card looks or turn this off in Settings → Library → Spotify Links.',
            ],
          },
          'Playlists now have buttons to jump to the top and/or bottoms of the playlists.',
        ],
      },
      {
        heading: 'Changed',
        items: [
          { lead: 'Moved Spotify Imports', text: 'Bringing over your Spotify playlists and Liked Songs now live in the + next to Playlists in the sidebar.' },
        ],
      },
      {
        heading: 'Fixed',
        items: [
          'Fixed numerous UI inconsistencies.',
          'Fixed numerous notification bugs.',
        ],
      },
    ],
  },
  {
    version: '0.0.2',
    date: '2026-10-05',
    notes: [
      'Removed Import song cap of 300 for Playlists and Liked Songs',
      'Imports Save Faster',
    ],
  },
  {
    version: '0.0.1',
    date: '2026-10-05',
    title: 'First release',
    notes: [
      'Your own music and your Spotify account in one library',
      'Synced lyrics, with a built-in editor for timing them yourself',
      'New releases and album countdowns for the artists you follow',
      'Bring your Spotify playlists over in a couple of clicks',
      'Lots of ways to make it look how you want: layouts, colors, fonts',
      'Studio now updates itself when a new version is out',
    ],
  },
];

const parts = (v) => String(v || '').replace(/^v/i, '').split(/[-+]/)[0].split('.').map((n) => parseInt(n, 10) || 0);
const compare = (a, b) => {
  const x = parts(a); const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  }
  return 0;
};

/** The versions What's new shows: newer than `seen`, up to `current`.
 *  Nothing seen yet means just `current`. */
export function changelogSince(seen, current) {
  return CHANGELOG
    .filter((v) => compare(v.version, current) <= 0 && (seen ? compare(v.version, seen) > 0 : compare(v.version, current) === 0))
    .map((v) => v.version);
}
