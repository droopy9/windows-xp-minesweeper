import type { IconName } from '../art/icons'
import type { AppId } from './manifest'

/* ------------------------------------------------------------------ *
 * A small read-only filesystem
 *
 * Enough structure that folders open into folders and shortcuts launch
 * programs — the two things that make a desktop feel like a desktop.
 * ------------------------------------------------------------------ */

export type FsEntry =
  | { kind: 'folder'; id: string; name: string; icon: IconName; folder: FolderId }
  | { kind: 'app'; id: string; name: string; icon: IconName; app: AppId; arg?: string }
  | { kind: 'doc'; id: string; name: string; icon: IconName; doc: DocId }
  | { kind: 'picture'; id: string; name: string; icon: IconName; picture: PictureId }

export type FolderId =
  | 'myComputer'
  | 'cDrive'
  | 'programFiles'
  | 'games'
  | 'myDocuments'
  | 'myPictures'
  | 'myMusic'
  | 'windows'
  | 'recycleBin'

export interface Folder {
  title: string
  icon: IconName
  /** Shown under the address bar and in the status line. */
  path: string
  parent: FolderId | null
  entries: FsEntry[]
}

/* ------------------------------------------------------------------ *
 * Pictures
 * ------------------------------------------------------------------ */

export type PictureId = 'bluescreen' | 'safeToTurnOff' | 'blissExe' | 'dialup'

export const PICTURES: Record<PictureId, { name: string; src: string; caption: string }> = {
  bluescreen: {
    name: 'i_can_has_bluescreen.jpg',
    src: '/pictures/bluescreen-cat.jpg',
    caption: 'Forwarded to you by 6 people. Do not reply to all.',
  },
  safeToTurnOff: {
    name: 'safe_to_turn_off.jpg',
    src: '/pictures/safe-to-turn-off.jpg',
    caption: 'The most reassuring sentence in computing.',
  },
  blissExe: {
    name: 'bliss_has_stopped_responding.jpg',
    src: '/pictures/bliss-exe.jpg',
    caption: 'Send Error Report / Don\u2019t Send',
  },
  dialup: {
    name: 'downloading_one_song.jpg',
    src: '/pictures/dialup-dog.jpg',
    caption: 'Do not pick up the phone. Do NOT pick up the phone.',
  },
}

export function isPictureId(value: string): value is PictureId {
  return value in PICTURES
}

/* ------------------------------------------------------------------ *
 * Folders
 * ------------------------------------------------------------------ */

export const FOLDERS: Record<FolderId, Folder> = {
  myComputer: {
    title: 'My Computer',
    icon: 'myComputer',
    path: 'My Computer',
    parent: null,
    entries: [
      { kind: 'folder', id: 'c', name: 'Local Disk (C:)', icon: 'myComputer', folder: 'cDrive' },
      {
        kind: 'folder',
        id: 'docs',
        name: 'My Documents',
        icon: 'myDocuments',
        folder: 'myDocuments',
      },
      { kind: 'folder', id: 'bin', name: 'Recycle Bin', icon: 'recycleBin', folder: 'recycleBin' },
    ],
  },

  cDrive: {
    title: 'Local Disk (C:)',
    icon: 'myComputer',
    path: 'C:\\',
    parent: 'myComputer',
    entries: [
      { kind: 'folder', id: 'pf', name: 'Program Files', icon: 'folder', folder: 'programFiles' },
      { kind: 'folder', id: 'win', name: 'WINDOWS', icon: 'folder', folder: 'windows' },
      {
        kind: 'folder',
        id: 'docs',
        name: 'Documents and Settings',
        icon: 'folder',
        folder: 'myDocuments',
      },
      { kind: 'doc', id: 'boot', name: 'boot.ini', icon: 'textFile', doc: 'boot' },
    ],
  },

  programFiles: {
    title: 'Program Files',
    icon: 'folder',
    path: 'C:\\Program Files',
    parent: 'cDrive',
    entries: [
      { kind: 'folder', id: 'games', name: 'Games', icon: 'folder', folder: 'games' },
      { kind: 'app', id: 'ie', name: 'Internet Explorer', icon: 'internet', app: 'browser' },
      { kind: 'app', id: 'winamp', name: 'Winamp', icon: 'winamp', app: 'winamp' },
      { kind: 'app', id: 'paint', name: 'Paint', icon: 'paint', app: 'paint' },
      { kind: 'app', id: 'icq', name: 'ICQ', icon: 'icq', app: 'icq' },
      { kind: 'app', id: 'np', name: 'Notepad', icon: 'notepad', app: 'notepad' },
    ],
  },

  games: {
    title: 'Games',
    icon: 'folder',
    path: 'C:\\Program Files\\Games',
    parent: 'programFiles',
    entries: [
      { kind: 'app', id: 'winmine', name: 'Minesweeper', icon: 'minesweeper', app: 'minesweeper' },
      { kind: 'app', id: 'pinball', name: '3D Pinball', icon: 'pinball', app: 'pinball' },
      { kind: 'doc', id: 'rules', name: 'rules.txt', icon: 'textFile', doc: 'rules' },
    ],
  },

  windows: {
    title: 'WINDOWS',
    icon: 'folder',
    path: 'C:\\WINDOWS',
    parent: 'cDrive',
    entries: [
      { kind: 'folder', id: 'sys', name: 'system32', icon: 'folder', folder: 'windows' },
      { kind: 'doc', id: 'win-readme', name: 'readme.txt', icon: 'textFile', doc: 'readme' },
    ],
  },

  myDocuments: {
    title: 'My Documents',
    icon: 'myDocuments',
    path: 'C:\\Documents and Settings\\Owner\\My Documents',
    parent: 'myComputer',
    entries: [
      { kind: 'folder', id: 'pics', name: 'My Pictures', icon: 'folder', folder: 'myPictures' },
      { kind: 'folder', id: 'music', name: 'My Music', icon: 'folder', folder: 'myMusic' },
      {
        kind: 'doc',
        id: 'important',
        name: 'IMPORTANT READ ME!!!.txt',
        icon: 'textFile',
        doc: 'important',
      },
      { kind: 'doc', id: 'readme', name: 'readme.txt', icon: 'textFile', doc: 'readme' },
      { kind: 'doc', id: 'notes', name: 'notes.txt', icon: 'textFile', doc: 'notes' },
    ],
  },

  myPictures: {
    title: 'My Pictures',
    icon: 'folder',
    path: 'C:\\Documents and Settings\\Owner\\My Documents\\My Pictures',
    parent: 'myDocuments',
    entries: [
      { kind: 'picture', id: 'p1', name: PICTURES.bluescreen.name, icon: 'picture', picture: 'bluescreen' },
      { kind: 'picture', id: 'p2', name: PICTURES.safeToTurnOff.name, icon: 'picture', picture: 'safeToTurnOff' },
      { kind: 'picture', id: 'p3', name: PICTURES.blissExe.name, icon: 'picture', picture: 'blissExe' },
      { kind: 'picture', id: 'p4', name: PICTURES.dialup.name, icon: 'picture', picture: 'dialup' },
      { kind: 'doc', id: 'pic-readme', name: 'about these.txt', icon: 'textFile', doc: 'pictures' },
    ],
  },

  myMusic: {
    title: 'My Music',
    icon: 'folder',
    path: 'C:\\Documents and Settings\\Owner\\My Documents\\My Music',
    parent: 'myDocuments',
    entries: [
      { kind: 'app', id: 'winamp2', name: 'Winamp', icon: 'winamp', app: 'winamp' },
      { kind: 'doc', id: 'music-readme', name: 'about the music.txt', icon: 'textFile', doc: 'music' },
    ],
  },

  recycleBin: {
    title: 'Recycle Bin',
    icon: 'recycleBin',
    path: 'Recycle Bin',
    parent: 'myComputer',
    entries: [],
  },
}

/* ------------------------------------------------------------------ *
 * Documents
 * ------------------------------------------------------------------ */

export type DocId =
  | 'readme'
  | 'notes'
  | 'rules'
  | 'boot'
  | 'important'
  | 'pictures'
  | 'music'

export const DOCS: Record<DocId, { name: string; body: string }> = {
  important: {
    name: 'IMPORTANT READ ME!!!.txt',
    body: `        _____________________________________________
       /                                             \\
      |    IMPORTANT!!!  READ THIS BEFORE YOU DO     |
      |            ANYTHING ELSE!!!  (v2.1 FINAL)     |
       \\_____________________________________________/

                  *** DO NOT DELETE ***
             *** DO NOT MOVE THIS FILE ***
        *** MY BROTHER DELETED IT ONCE AND THE
              COMPUTER WAS BROKEN FOR A WEEK ***


   +-------------------------------------------------+
   |  RULES OF THE FAMILY COMPUTER                   |
   +-------------------------------------------------+

     1. If someone is on the phone, YOU ARE NOT ON
        THE INTERNET. This is not negotiable.

     2. Do not turn the tower off with the button.
        Start > Shut Down > Turn Off. Wait for the
        message. THEN the button.

     3. My files are in My Documents. YOUR files can
        go in a folder with YOUR name on it. I am not
        asking again.

     4. Minesweeper Expert best time: 174 seconds.
        Do not reset the scores. I know if you do.

     5. If a window says "This program has performed
        an illegal operation" just click Close. It is
        fine. It is always fine.

     6. The CD tray is not a cup holder. (Dad.)


   +-------------------------------------------------+
   |  IF THE INTERNET IS NOT WORKING                 |
   +-------------------------------------------------+

     Step 1 ... Check the phone line is plugged in.
     Step 2 ... Listen for the noise. If there is no
                noise, hang up and try again.
     Step 3 ... Try again in 10 minutes.
     Step 4 ... Restart.
     Step 5 ... Restart again.
     Step 6 ... It works now. Do not ask why.


                 thx for reading =)
              -- Owner, 11:47 PM, a Tuesday


  P.S. there is a folder of funny pictures in
  My Pictures. the cat one is the best one. send it
  to everyone in your address book. TRUST ME.
`,
  },

  pictures: {
    name: 'about these.txt',
    body: `MY PICTURES
===========

Four pictures. All of them were forwarded to me and I
have forwarded them onward, as is tradition.

  i_can_has_bluescreen.jpg
      The cat one. The best one.

  safe_to_turn_off.jpg
      Genuinely the most calming screen ever shipped.

  bliss_has_stopped_responding.jpg
      Somebody put a UFO on the hill. I respect it.

  downloading_one_song.jpg
      Four hours. And if anyone picked up the phone,
      you started again from zero.

Double-click any of them to open the picture viewer.
Arrow keys move between them.

These are original images, not the real forwards --
generated for this desktop rather than lifted off
somebody's Geocities page.
`,
  },

  music: {
    name: 'about the music.txt',
    body: `MY MUSIC
========

Four tracks, playable in Winamp (it really whips the
llama's... well. You know.)

  1. Bliss (Theme From The Hill)      0:41
  2. Dial-Up Dreams                   0:30
  3. Cascading Victory                0:25
  4. 3 A.M. LAN Party                 0:26

None of these are downloaded from anywhere. They are
synthesised from scratch by tools/make-music.mjs --
two pulse channels, a triangle bass and a noise
channel, which is the exact voice layout of a 4-channel
tracker from the era.

That means they are original and free to use, and it
means you can change them: edit the note patterns in
that file and run "bun run music" to re-render.

The green bars in Winamp are a real FFT of the audio,
not a decoration.
`,
  },

  readme: {
    name: 'readme.txt',
    body: `Windows XP — browser edition
============================

Everything on this page is HTML, CSS and TypeScript. There is no
emulator underneath, no virtual machine and no copied artwork.

  * Double-click an icon to open a window.
  * Drag a title bar to move a window; drag an edge to resize it.
  * Windows minimise to the taskbar. Click a taskbar button to
    bring one back.
  * The Start menu works. So does the clock.

What is installed:

  Minesweeper  the real rules -- Beginner, Intermediate, Expert
               and Custom, with chording and best times
  Paint        a real canvas: pencil, brush, shapes, fill,
               airbrush, colour picker, undo, save as PNG
  Winamp       four original chiptune tracks and a live FFT
               visualiser
  ICQ          a shared chat -- everyone with this page open
               is in the same room
  Explorer     folders that open into folders
  Notepad      an actual text editor
  IE           a live pump.fun browser, and nothing else

Good luck.
`,
  },

  notes: {
    name: 'notes.txt',
    body: `things to do
------------

[x] find the mines
[ ] avoid the mines
[ ] beat 100 seconds on Expert
[ ] stop starting a new game the instant it gets hard
[ ] burn a CD for the car (80 min MAX, it cuts the last song off)
[ ] ask in ICQ if anyone still has that file
`,
  },

  rules: {
    name: 'rules.txt',
    body: `MINESWEEPER — HOW TO WIN
========================

A number tells you how many mines touch that square, counting all
eight neighbours including the diagonals.

1. Open a corner. The first click is always safe.
2. Any number touching exactly that many covered squares means all
   of them are mines. Flag them.
3. Any number whose flags are all placed means every other
   neighbour is safe. Click both mouse buttons on the number to
   open them all at once. This is called chording and it is where
   the time goes.
4. Repeat 2 and 3 until you run out of certainty, then take the
   smallest guess available.

The counter on the left is mines minus flags. It is not a score,
and it happily goes negative if you over-flag.
`,
  },

  boot: {
    name: 'boot.ini',
    body: `[boot loader]
timeout=30
default=multi(0)disk(0)rdisk(0)partition(1)\\WINDOWS

[operating systems]
multi(0)disk(0)rdisk(0)partition(1)\\WINDOWS="Microsoft Windows XP" /fastdetect
`,
  },
}

export function isFolderId(value: string): value is FolderId {
  return value in FOLDERS
}

export function isDocId(value: string): value is DocId {
  return value in DOCS
}
