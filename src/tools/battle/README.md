# Trainer Battles

`pnpm battle` plays Pokémon GO's trainer battles on an Android phone over `adb`: Team Leader training, or GO Battle
League against other trainers. How to run it is in the [root README](../../../README.md#trainer-battles) and in the
usage at the top of [`scripts/battle.mts`](../../../scripts/battle.mts). This page is for working on it: how it is put
together, and the strategy it plays by.

## How it works

A battle turns every half second, and a screenshot over `adb` takes 0.8–1.9s, so the bot cannot play from screenshots.
It watches the screen as video instead, decides something about every frame, and acts with taps and swipes. The menus
between battles are slower and change rarely, so those are read off full screenshots.

```mermaid
flowchart LR
    phone(["Phone"])
    stream["<b>stream.mts</b><br/>decodes H.264 with ffmpeg"]
    run["<b>run.mts</b>"]
    read["<b>recognise / health / read</b><br/>what the frame shows"]
    decide["<b>strategy / damage / energy</b><br/>which move, shield, card"]
    play["<b>play.mts</b>"]
    report["<b>report.mts</b><br/>terminal panel or log lines"]

    phone -- screenrecord --> stream -- frame --> run
    run --> read --> decide -- choices --> run
    run --> play -- "touches through /dev/uhid" --> phone
    run --> report
```

### Watching the screen

- **[`stream.mts`](node/stream.mts)** runs `screenrecord` on the phone, which sends H.264 at about 30 frames a second,
  and decodes it with `ffmpeg` into the same `Image` a screenshot is. `Screen`, in [`screen.mts`](screen.mts), keeps one
  recording going after another, since `screenrecord` stops after 180s, and always answers the latest frame. It knows a
  recording only as a `Feed` of frames it can stop, so a page plugs in its own: `screenrecord` over WebUSB, decoded by
  WebCodecs, in [`src/battle/feed.ts`](../../battle/feed.ts). What `screenrecord` is asked for, the picture's size and
  bit rate, is in [`record-command.mts`](record-command.mts), apart from Node's `child_process` so that a page streaming
  over WebUSB asks for the same picture.
- **How far behind the phone a frame arrives:** a median of 51ms (p90 57ms, p99 88ms) on a Pixel 4 XL showing the map,
  which redraws at 30 frames a second. That was 85ms (p90 89ms) while `ffmpeg`'s `rawvideo` encoder held each frame
  until the next. It was measured with `screenrecord --bugreport`, which stamps every frame with the time the phone
  composited it. The stamps were read off about 600 decoded frames and set against when each arrived, the phone's clock
  taken against the computer's from the quickest of 40 round trips of `echo $EPOCHREALTIME` through a held `adb shell`,
  to within 0.3ms. The stamp costs the phone a drawing pass of its own, so the plain stream may be a little quicker.
- **What is left of it:** about a frame is `ffmpeg` waiting for the next picture to begin, since raw H.264 doesn't mark
  where a picture ends. On a screen that keeps moving that is 33ms, but a change the screen then holds still isn't seen
  until something next moves, since `screenrecord` sends nothing for a still screen. Cutting it needs a source that
  frames its pictures, as scrcpy's server does with each packet's size. `adb`'s reads don't: 13 of 612 carried the tail
  of a picture, up to 5ms after its start, so a marker added after each read would cut one picture in fifty in two.
- **[`video.mts`](node/video.mts)** keeps the same H.264 for `--keep-video`, heard beside the decoder's pipe so nothing
  is recorded twice. It cuts the bytes into pictures as they come, by the NAL units that open one, stamps each with when
  it arrived since the run began, and writes it as MPEG-TS, raw H.264 having no times of its own: a still screen sends
  nothing, so a picture's place in the video is only its stamp. `screenrecord` holds its first pictures while it starts
  and sends them in a rush, the first showing what the last recording sent 38–98ms earlier across 14 hand-overs, so the
  video goes over to the next recording 100ms before its first byte, dropping what the last sent from there and holding
  the next's pictures until the last has sent one from there on or has ended: a restart shows nothing twice, and at most
  a frame or two goes missing where the next was quicker. Each picture is written once those 100ms are up, the cut not
  being known until the next recording's first byte, bar the last before the screen goes still, which is known to be
  whole only once the screen next changes. The first picture is shown from 0, there being nothing earlier, so a player's
  clock is the log's. Each picture is one synchronous write of whole packets, with the tables ahead of each key picture,
  so a run stopped by Ctrl-C, which writes what is waiting, leaves a file that plays to where it stopped. The cutting is
  [`pictures.mts`](pictures.mts), which a browser can run too.
- **[`layout.mts`](../../core/layout.mts)** places a position on a phone of any shape. The game sizes things by the
  screen's width and pins each piece at a fraction of the height, its _anchor_: 0 for the top, 1 for the foot, something
  in between for a piece inside a panel. So a position down the screen is written as its anchor and a number of the
  screen's widths from it, which is the same on every phone, and no phone's shape is the reference. Anchors are measured
  on both a Pixel 8 Pro and a Pixel 4 XL.

### Reading a frame

Everything read per frame is done by colour samples, which are cheap. OCR is slower, about 35ms a band, so it is kept
for text and done every few seconds.

- **[`recognise.mts`](recognise.mts)** says which part of a battle a frame shows: `battle`, `charged` (a charged-move
  button is lit), `playing` (the HUD up but none of our charged moves' names drawn beneath their buttons: a charged move
  under way, from its tap or the opponent's throw through its banner, `Get Ready!` and minigame, or a faint and the next
  Pokémon flying in), `shield` (the Protect Shield prompt, told by its pink shield and the dark panel beside it),
  `switch` (the prompt after a faint) or `other` (the HUD hidden by a charged move, the result, a menu). It also reads
  which charged-move buttons are lit — one, two or a Mega's three, its mega move's raised between the others — each
  side's shields from the hexagons in the HUD, each side's Pokémon left from the three Poké Balls beside them, the
  countdown the opponent's charged move puts up at the top of the screen while its minigame plays, and the round button
  to flee the battle under our panel, which our minigame hides from its first bubble to its last.
- **[`health.mts`](health.mts)** finds each side's HP bar. The camera moves both bars around the screen, so they are
  searched for: a strip of the fill's green, yellow or red with the bar's outline around it. Where a strip starts across
  the screen says whose it is. Our bar is looked for again, by a paler red, where none of that is found: the video
  washes out the last few pixels of one almost empty.
- **[`effect.mts`](effect.mts)** reads what the game says of a hit on ours, `SUPER EFFECTIVE!`, `NOT VERY EFFECTIVE...`
  or nothing, off the text it draws just above our bar. It is told by its shape rather than read, once for each hit
  counted, which takes about 2.5ms.
- **[`typing.mts`](typing.mts)** reads each side's types from the round icons above its panel, one per type: ours from
  the left edge, the opponent's from the right. Each icon is told by its colour against the game's own icon for each
  type, and from the empty sky beside a single type by the white emblem on it. This is what tells a species' forms
  apart, which the name alone can't.
- **[`read.mts`](read.mts)** reads text with Tesseract:
  - **The HUD:** both names along the top and the CP beside each. Our name is the species unless the Pokémon has a
    nickname. A name as long as a Mega's runs into its CP in one line, and two as long can run both sides into one. The
    HUD draws our name before our CP and theirs after theirs, always in the same place, so nothing read past a CP is
    matched against a name. A read as near two species, `Mega Mewtwo` without its Y, names neither. Each CP is read by
    itself, from where the HUD always draws it, and smoothed as it is enlarged: its digits are 8 pixels tall, and one
    drawn in blocks can read as another.
  - **The buttons:** the charged move printed under each one, matched to the moves our species can hold, and a Mega's
    mega move, above its raised button, to that alone. A line can run on far past the name at one end, so the name goes
    to the button nearest either end, of those its Pokémon can have.
  - **The banner:** the line a charged move puts up as it lands, `Tyranitar used Crunch!`. This is the only direct view
    of the opponent's moves.

### Acting on a frame

- **[`play.mts`](play.mts)**' `Player` turns a frame's kind into an action: a swipe, a tap or a wait. A swipe across the
  field fires a fast move, about six a second. A charged move is tapped the moment the chosen button lights; with none
  chosen, whichever lit first. A frame kind must hold for a few frames before it is answered, because a prompt sliding
  in matches for a frame or two on its own. A tap is repeated each second its button or prompt stays up. A charged
  move's throw waits for the fast move under way, its button lit meanwhile, but a dropped tap looks the same, and a
  Pokémon low on HP can faint while it waits. Nothing is swiped for 0.7s after a charged-move tap, since a swipe
  straight after one could cost the throw. A bench card to switch to is tapped ahead of a lit move, since the switch is
  made to keep that move's energy, and 0.3s after the last swipe (`QUIET_MS`), since the game ignores a tap on one too
  soon after a swipe. It also waits until the fight has been back for 0.3s (`FIGHT_MS`), since the game can cancel a
  switch tapped as it comes back from a charged move.
- **Sending them** goes through one `adb shell` held open for the run ([`adbHeld`](../../core/node/adb-cli.mts), over
  the marker protocol in [`held-shell.mts`](../../core/held-shell.mts) that a page's shell over WebUSB shares), not a
  fresh `adb` process for each tap and swipe, and to a touchscreen of the run's own
  ([`touchscreen.mts`](../../core/touchscreen.mts)) rather than through `input`, which starts a Java runtime on the
  phone for every command. The shell makes it a virtual HID device through `/dev/uhid` and writes each touch to it as a
  report with its builtin `print`, a swipe as one command whose moves the phone paces with `read -t`. The phone's own
  touchscreen can't be written: SELinux refuses the shell `/dev/input/event*`, `sendevent` included. Over a Training
  battle on a Pixel 4 XL, the time a swipe takes beyond its own 80ms fell from a median of 30ms (p95 42ms) with `input`
  to 12ms (p95 19ms), and a tap's from 23ms to 3ms. Part of the tail was the held shell answering each command in two
  writes, the second waiting up to 40ms on the `adb` client's delayed ACK of the first. The shell exiting, as it does
  when the phone is unplugged, stops the run with the command it was sending, cut short, as
  `adb shell print -nu3 '\0014\0000\0000\0000\0010\0000\0001\0001\0000\00…: adb shell exited; is the phone still connected?`,
  and a phone that stops answering does so after 30s with `no answer after 30s`.
- **[`minigame.mts`](minigame.mts)** finds the charged-move minigame's bubbles. They are discs of the thrown move's type
  colour, read off the game's own icon for the type and washed towards white. Each chain of them is swiped along its
  length, the biggest first, though a blob paler than the frame's most saturated comes after the rest: a bubble popped
  swells and pales before it goes. One with less than half the share of the most saturated found over the minigame's
  bubbles is not swiped at all, though it still counts as found: a bubble popped alone on its frame, or Palkia's wing,
  which passes for Water's colour washed. Where none have been found 3.5s after the throw's button goes dark, the first
  coming as much as 3.4s after, rows are swept instead; once some have, since the run took the throw to be
  [playing](#the-run-loop), a frame with none is left alone, the bubbles being over and the move playing out with
  nothing to pop. Bubbles found before then may be no minigame's, a faint's shards or a Poké Ball's flash after a tap
  that came to nothing. Whatever is found once the button to flee the battle or our HP bar, both of which the minigame
  hides, shows again, or once the banner naming the move is up, is left alone too, the move playing out: Outrage's
  smoke, Avalanche's chunks or Close Combat's colour on Zamazenta's red body. The button is mostly the sooner of the
  two, read from its first frame fading in, 0.1s after Close Combat's last bubble where our bar took 1.64s. The banner,
  told by its letters' edges from the frame it fades in rather than read, came before both after 124 of 253 throws, by a
  median 0.17s. `Player` swipes the minigame from a charged-move tap until the throw plays, and from when the run finds
  a throw playing that no tap began, as where the opponent's move came first. The minigame is over once a frame hides
  the HUD, though not within 3.5s of the throw beginning as its button goes dark, Avalanche's wave of ice hiding it for
  a moment as it begins, or once the fight's own frames have held for 0.3s, a move sometimes playing out with the HUD up
  throughout.

### Between battles

- **[`menus.mts`](menus.mts)** reads the screens between battles off full screenshots and says where to tap.
  - **Training:** there is no rematch, so it goes round every time: the result's ✓, the leader on the Battle tab,
    BATTLE, the league, USE THIS PARTY.
  - **GO Battle League:** BATTLE on its card, the welcome before a set, the league chooser, the party (optionally a
    saved party named by `--party`, searched for along the carousel), matchmaking, and NEXT BATTLE. A set's reward is
    left to be collected by hand, and the run stops for it, as it does once a banner over the card says that the day's
    battles are all played.
  - **From the map:** the Poké Ball, then BATTLE on the main menu.
  - **How it reads:** colour where that settles it, as for the leaders' portraits and the green buttons, and OCR for
    screens told apart by their words. GO Battle League's party screen also states the league's CP cap.
- **[`party.mts`](party.mts)** says which species each party card holds by silhouette, by laying each form icon's
  outline, from [`../../core/silhouettes.mts`](../../core/silhouettes.mts), over the card. The card's own name is no
  help, since it may be a nickname. Silhouettes rather than colours, because a shiny is drawn in colours its icon
  doesn't have. It also reads the CP over each card.
- **[`selection.mts`](selection.mts)** reads each card's moves before USE THIS PARTY is tapped. Tapping a card opens the
  Pokémon selection screen, to swap it for another, and holding a Pokémon there shows a panel of its types, HP, fast
  move and charged moves until it is let go. Neither the hold nor CANCEL changes the party.
  - **Finding it:** the selection screen lists the whole storage in the order it was last sorted and opens at the top,
    so the Pokémon tapped is in view only where it is near the top. It is searched for instead, `376&cp3986-4086`, by
    the dex number of the species its silhouette read and its card's CP, and then by the CP alone where that shows
    nothing, as a misread silhouette's species would. The range is for a best buddy or a Mega at Super Max, which Master
    League shows at the CP it would have at level 50 and the game searches by its own, up to two levels over. The
    Pokémon being swapped is the cell tinted pink; the rest of the party is green.
  - **Reading it:** the panel is screenshot mid-hold, found as the pure white over the screen dimmed behind it, and its
    rows matched by `readMoves` ([`../../core/moves.mts`](../../core/moves.mts)), among the species' own moves first.
    One its dex number found is that species, its moves matched among its own whatever types the panel reads, a type OCR
    missed leaving them to fit another. Otherwise its types and moves name the species, which a nickname hides: the one
    species whose forms of those types hold every move read. Where they name none, the silhouette's species stands,
    unless the search by its dex number took on a selection screen recognised as such and showed no pink cell, which
    rules it out and leaves the card unnamed.
  - **Leaving it as found:** the game keeps a search for the next opening, so one seen to take is cleared before CANCEL.
    One OCR did not see take is left, a pink cell being no sign of one: the party is often at the top of storage, in
    view unsearched, and ⊗ tapped with no search in force opens the keyboard over CANCEL. The next search typed clears
    it by keys first. A tap meant for the party screen that lands on the selection screen swaps the Pokémon there in, so
    the screen is read after the card's tap, after each search and after CANCEL, and the taps between, on the search
    field, its ⊗ and CANCEL, land above or below the grid, where no tap swaps anything. Where CANCEL leaves anything but
    the party screen showing, nothing more is tapped. A selection screen not showing after a card's tap is looked for
    once more, and where it still is not, the screen is read afresh before USE THIS PARTY is tapped, the selection
    screen perhaps arriving late.
  - **Once per card:** a card waits 8s on the screens drawing and the hold, and takes four screenshots of 0.8–1.9s each,
    so the three take 33s or more. A card is tried again only when the party screen shows another species or CP for it,
    a CP OCR missed matching any, and the moves read of the others are kept. One tried and not read is not tried again,
    what failed once being likely to fail again, nor are the cards after one that stopped the reading, the selection
    screen not opening or not closing. One passed over for its CP going unread is tried once its CP is read.
  - **Once per party named:** [`party-memory.mts`](party-memory.mts) remembers the cards of a party `--party` names for
    the next run, apart for each phone, league and party, and the same test of species and CP tells whether each is
    still the one remembered. Only a card read whole, its species, fast move and every charged move, is remembered, so
    one read in part is tried again by the next run. A move changed shows on neither species nor CP, nor does one
    Pokémon swapped for another at the league's cap where neither's silhouette names it, so `--recheck` starts a run
    with nothing remembered, and what it reads takes the old one's place. The CLI keeps a JSON file a party in
    `.cache/inventory/parties` ([`party-files.mts`](node/party-files.mts)) and the Battle tab keeps them in IndexedDB
    ([`src/battle/party-shelf.ts`](../../battle/party-shelf.ts)).
  - **Judging it:** a card read with both charged moves is judged by those two, and one whose second is locked by the
    one it has. One read alone could also be a row OCR missed, and the panel tells which: every move on it has its
    type's icon at the left, so the second is locked where there are only as many icons as the fast move and what was
    read. Its height won't tell, `DEFENSE DROP` under a move being a row as tall as a second move's. A card with a row
    missed is judged as one not read is, by every move its species can learn bar Frustration and Return, unless one of
    those was read, and the one read.
- **[`overlay.mts`](overlay.mts)** keeps PGSharp's overlay out of the way. Its star, the toolbar the star opens, its
  timer and any other panel spoil whatever they are drawn over: a sample reads PGSharp's pixels, a word goes unread and
  a tap goes to PGSharp. They are views inside the game's own window, so `uiautomator dump` lists each with its bounds.
  - **Where it matters:** each reader exports the areas it samples, reads and taps, as `areas` beside it, with spares
    where it has them: two of a cell's three tint samples are enough, and two of the main menu's four labels. In battle
    that is the HUD, the type icons, the button to flee, the buttons and their labels, the banner, the prompts, the
    bench and the HP bars, the bars where they have been drawn during the fight rather than everywhere the camera can
    swing them. [`areas.test.mts`](areas.test.mts) holds each reader to its own: every fixture of its screens must read
    the same with everything outside them shuffled, and a reader of the whole screen's OCR is handed only the lines
    wholly inside them.
  - **The swipes go around it** rather than refuse it: the minigame's bubbles are anywhere in the middle of the screen,
    and a swipe begun on the star would drag it. A swipe that would begin on the overlay is made the other way, and one
    with both ends on it not at all, a bubble missed rather than the star moved.
  - **When it is looked for:** before the run taps anything, and again as each battle ends, before anything after it is
    tapped. An overlay over any area stops the run, naming what covers what and how to clear it:
    `PGSharp's toolbar covers the selection grid's left column: collapse it to its star or hide the overlay.` On a Pixel
    4 XL the star is clear on the left edge with its top between 0.68 and 0.78 of the height, so lying no lower than
    about 0.83, where the ring a Mega's left button is read by begins. The timer has nowhere clear to go, just under the
    status bar covering our type icons, so it has to be hidden for battles.

### The run loop

**[`run.mts`](run.mts)** ties it together, one frame at a time:

1. **Recognise the frame.** On the first non-`other` frame of a battle, a fresh [`Battle`](battle.mts) is made, which
   holds everything the battle is played by, so nothing of the last battle carries into it.
2. **Read cheap things every frame:** shields, Pokémon left and HP bars, in [`hud.mts`](hud.mts). A bar of the
   opponent's reading fuller than before means a new Pokémon, HP never coming back, so its name and CP are dropped and
   read again at once. The bars are read on the frames between too, a charged move's last ones drawing them before the
   HUD is back, so that what it took off is known from the fight's first frame.
3. **Read text every 3s,** or at once after a switch, in [`text-reads.mts`](text-reads.mts): names, CPs and our move
   labels, and with them each side's type icons. Our minigame is read through too, the HUD up all the while: a Pokémon
   the opponent switches in to take our charged move can faint before it ends. Once one of theirs has fainted, they are
   read every 0.5s until the next is named (`GONE_MS`). The HUD fades in as the fight comes back, too faint at first to
   be read right, so a read waits until it has shown for 0.5s where both names and our moves are known, and is taken at
   once and again at 0.5s where they are not. The read runs beside the battle rather than holding it up, the fight
   swiped and prompts answered meanwhile, and is merged on the first frame after it is back. One begun before a newcomer
   of theirs, a faint or switch of ours or the next battle is of the Pokémon before, and is dropped. So is our side of
   one naming a Pokémon of ours that has fainted, begun within 3s of a faint of ours, a switch prompt or its answer: the
   HUD goes on naming it until after the next is sent in, which is read again at once. A second of the fainted species
   sent in has only the party's name until the 3s are up, its CP and labels unread and its lit buttons unthrown. While a
   read is under way, no lit button is thrown if any is unnamed, unless a named one is to go now, a finish or a throw
   for fear of fainting: that covers ours sent in after a faint, read at once, and one switched in from the bench, whose
   labels are taken up once the switch is [judged](#when-the-opponent-switches). OCR gets a digit of a CP wrong now and
   then, so a Pokémon's is the one read most often of its last five, the opponent's remembered for when it comes back
   in; one of ours with a nickname, which only its CP tells from another, goes by the last read. After the opponent's
   throw, a shield prompt or its countdown, the banner is looked for for 8s, beside the battle too.
4. **Update the opponent's energy count** from our bar ([below](#the-opponents-energy)), and what our hits take off its.
5. **Decide:** whether a shield would be taken, which button to throw if any, which card to send in after a faint, and
   whether to switch when the opponent does. That is [`throws.mts`](throws.mts), by `strategy.mts`, `damage.mts`,
   `race.mts` and `energy.mts`, but for our switches: [`bench.mts`](bench.mts) decides those, and keeps the energy each
   leaves banked on the bench and our switch timer, which is never read off the screen but kept from whether each switch
   tapped went through.
6. **Act:** hand the frame kind and the decisions to `Player`, then perform its swipe, tap or wait. A charged move
   tapped is logged as thrown, `threw Fly`, and its stat changes counted only once it plays. In the user's GO Battle
   League recordings, an opponent throwing on the same turn could drop our tap, its button lighting again with the
   energy kept, or hold our throw back until after theirs, its minigame then coming with no tap. So a throw is taken to
   be playing once the HUD has shown none of our buttons lit for 3.5s, as its minigame does throughout: every minigame
   there ran 5.1s or more, and nothing else after a tap more than 2.4s. Its bubbles are no sign, Fly's being found on
   its own lit button and on the sky. A throw held back is taken to be playing sooner, once OCR reads the `Get Ready!`
   its minigame opens with, in the pill a banner is drawn in, every 0.3s while the HUD shows a charged move under way:
   the opponent's move hiding the HUD as it played out began the 3.5s again, and it ran out 2–2.5s into the bubbles,
   which went unswiped. Its button lit again for 1s and not tapped, once the opponent's move has come between, is the
   tap dropped, logged as `Fly not thrown: its button lit again with no minigame`; tapped again, it is the same throw
   retried. A faint or a switch of ours before it plays drops it too, and a faint with no switch prompt, as when the
   last of ours is sent in, has `Player` forget the minigame it was waiting for, the next of ours fighting at once. So
   does the opponent fainting to our fast move, one of its Poké Balls going grey,
   `Outrage not thrown: Mewtwo fainted first`: the game hides our buttons while it picks its next, 6s live, longer than
   the 3.5s a throw waits to be taken as playing, and lights the button again once the newcomer is in, its energy kept.
   Nor is anything thrown for half a second after the Poké Ball goes grey, a button tapped as it fades out being a throw
   that never plays. Through a `playing` frame other than our minigame's nothing is touched and none of our energy read,
   no fast move firing there; one straight from the fight is still the fight for 0.6s, a fast move's flash having washed
   our buttons' names out for up to 0.46s.
7. **Off the battle:** once a screen has read `other` for 1.5s, take a screenshot and read it as a menu, again beside
   the battle, and tap or scroll it, reading the party's cards off the selection screen on the way. That is
   [`menu-reader.mts`](menu-reader.mts). If nothing at all has been recognised for 20s, stop with `Lost`, keeping the
   last frames for `--keep-frames`. The black the game draws between a battle's end and its result counts as the battle
   going on for up to a minute, `BLACK_MS`, a Pixel 8 Pro having drawn it for longer than 20s. A battle off its field
   for 3s or more, through the minigame, a prompt or a charged move playing, is told once it comes back, how long and
   what showed:
   `off the battle for 10.1s: the minigame for our Shadow Sneak (5.1s), then the charged move playing (5.0s)`. A stretch
   the battle never comes back from, its end, is not.

`run` is driven through a [`Phone`](phone.mts) and a `Clock`, never `adb` directly, so tests stand in a scripted phone
that plays committed frames as scenes, and a page one over WebUSB ([`src/battle/phone.ts`](../../battle/phone.ts)). The
Battle tab runs `run` through that one in a dedicated Worker ([`src/battle/host.ts`](../../battle/host.ts)), since a
Worker's timers keep time while the tab is hidden where the page's fall to one a second. Only one context can claim the
phone's USB device, so the page lets go of the phone it holds, the Worker opens it again by its serial from the devices
the site was granted, and once the Worker has stopped and let go in turn the page opens it again
([`src/battle/client.ts`](../../battle/client.ts)). The page loads the game data and hands it over with the run's
options, which both it and the CLI read by [`options.mts`](options.mts); the Worker reads the menus with the WebAssembly
Tesseract, whose own workers it starts as a page would, and keeps the phone awake as the CLI does, noting in IndexedDB
what to put back so that a tab closed mid-run is put right at the phone's next connect
([`src/battle/awake.ts`](../../battle/awake.ts)). It starts `run` only once Tesseract has loaded, some 6 MB the first
time, as the CLI downloads its model first, so that a slow download is no part of the 20s in which nothing is
recognised.

**[`reporter.mts`](reporter.mts)** is how a run tells of itself: events (a tap, a throw, a shield taken and why, a
faint) and a status sent every frame. The Worker passes them on to the Battle tab to draw, all but the events marked for
debugging, such as a menu's tap. **[`report.mts`](node/report.mts)** draws them in a terminal. There, `live` draws a
fixed full-screen panel with our side on the left and the opponent's on the right. Where the terminal speaks the Kitty
graphics protocol, as Kitty, Ghostty and WezTerm do, the phone's latest frame is drawn down the panel's left edge at
full height, so long as the table beside it still has 80 columns and `--no-graphics` doesn't leave it out.
[`kitty.mts`](node/kitty.mts) draws it, passing each frame as a temporary file the terminal reads, and asks the terminal
first, so one that can't read the file, such as a remote one, draws no picture rather than a broken one. Where stderr
isn't a terminal, `plain` writes lines instead, which is what `--verbose` gives there.

The phone is drawn ten times a second rather than every frame. At 30 a second Ghostty fell behind reading the 1.2 MB
files, and the run sat blocked writing the panel to it, for 181ms at the longest. Ten a second costs the run itself
about 0.8ms a picture, under 1% of a core, but the terminal draws each on the graphics processor. On a Ryzen 5 7640U
laptop that took the chip from 20W to its 33W limit, and through the second half of a 208s battle its cores ran at 1.5
GHz rather than 2.7 GHz. The run's own work took half as much CPU time again, it stood still for up to 235ms at a time,
and the slowest 1% of its actions came 560ms to 600ms after their frame rather than 250ms. One picture a second cost
nothing measurable. `--no-graphics` rules the picture out when chasing a timing problem.

### Game data

- **The game master,** from [`../../core/node/download.mts`](../../core/node/download.mts): every form's types, stats
  and move pool, and every move's trainer-battle power, energy, duration in turns, and stat changes. It is downloaded
  and cached for a week; tests read a frozen copy of it,
  [`../../testing/game-master.json`](../../testing/game-master.json), rather than the site's
  [`../../../data/game-master.json`](../../../data/game-master.json), which follows upstream. Megas and Primals are
  species of their own, named as the HUD names them, `Mega Mewtwo Y`, with their own stats and types, and the mega move
  a Mega holds as a third charged move, `Future Sight+`: `fielded` in
  [`../../core/game-master.mts`](../../core/game-master.mts) puts them beside the game master's forms.
- **[`meta.mts`](meta.mts)** reads [PvPoke](https://pvpoke.com)'s rankings for the league being played in GO Battle
  League. It matches `--league` to PvPoke's cup by title before the run, then the title of the league card the run taps,
  which can be a different cup: `--league master` taps Master League: Mega Edition while it is on. A cup PvPoke doesn't
  list falls back to its league's open rankings. For each species it gives the moves its players run and the recommended
  fast move. A species' forms and shadow are merged, since the HUD names only the species; the type icons narrow the
  forms afterwards, but nothing on screen tells a shadow apart. If nothing matches, or PvPoke can't be reached, every
  move stays allowed for. Training never uses it. What PvPoke's files hold, and which Mega a species of its is, is in
  [`../../core/pvpoke.mts`](../../core/pvpoke.mts), which the vend scripts read as well.
- **[`assets.mts`](assets.mts)** reads the type icons and [`../../core/silhouettes.mts`](../../core/silhouettes.mts)
  outlines the form icons, both from [`pogo_assets`](../../../README.md#where-the-pictures-come-from), and `meta.mts`
  reads PvPoke's files, each with whatever `Download` its caller hands it: the CLI's week-long cache, or `fetch` in a
  page ([`src/battle/load.ts`](../../battle/load.ts)).
- **The silhouettes** the party screen is read against are outlined from every form icon, some 40 MB in all. The CLI
  downloads and outlines them itself, so a form newer than the last vend is still read. A page fetches
  [`data/silhouettes.json`](../../../data/silhouettes.json) instead: every outline packed to a bit a cell, under 100 KB
  gzipped, written by `pnpm vend:silhouettes` out of the vended game master. `silhouettes.test.mts` fails when
  `data/silhouettes.json` and the vended game master name different forms, so a re-vend of the game master that adds one
  is followed by `pnpm vend:silhouettes`.

### Testing

Each reader is tested against committed frames in [`fixtures/`](fixtures/), PNGs and H.264 clips stored with Git LFS,
from both a Pixel 4 XL and a Pixel 8 Pro. Each threshold in the code is quoted beside the frames it was measured on. The
`run-*.test.mts` play whole battles through a scripted phone. New fixtures come from `pnpm battle record`. Before a
capture is committed, the account's trainer names and the Nearby Battle QR code must be filled in solid (see
[`CLAUDE.md`](../../../CLAUDE.md)).

## Gameplay strategy

The bot plays with far less information than a person watching the screen. Most of the strategy is about filling the
gaps safely.

**What it can see:**

- **The HUD:** each side's species and CP, its types, HP bar, shields and Pokémon left.
- **Our side:** which of our charged-move buttons are lit, and the moves under them.
- **Our party:** each card's fast and charged moves, read off the selection screen before the party is used
  ([`selection.mts`](selection.mts)), where they could be, or remembered of a party named.
- **Banners:** the opponent's charged moves as they land.
- **Our energy,** by [how full our buttons are](#our-energy).

**What it can't see:**

- either side's IVs or level
- the opponent's energy or fast move
- the opponent's charged moves before they're thrown
- whether a move's chance-based stat change actually happened

### Fast moves

It swipes for fast moves continuously, about six a second, so no turn goes unused, but in GO Battle League stops for the
moment before a charged button lights. A swipe too near the light starts another fast move, and the throw waits that
out: in a recorded set, 6 of the 20 throws after a fast move of two turns went a whole fast move late, their last swipe
begun 0.05s to 0.20s before the light.

So where [our energy](#our-energy) is no more than one fast move short of a button's cost, nothing is swiped from 0.6s
after that fast move began ([`throws.mts`](throws.mts)'s `UNDERWAY_MS`), by when it is under way, until the button
lights, or until 1s after it should have (`LATE_MS`), as a fast move can land that late. Where our energy rises and
nothing lights, the fast move left the button short, and the swipes begin again 0.15s after the rise (`DRAWN_MS`). A
fast move of one turn lights it sooner than 0.6s, so the swipes stop 0.3s before the light at the latest (`LEAST_MS`).
The fast move begins as our energy rises, or as the fight comes back. One cut off by the opponent's charged move plays
out the turn it was in, and the rest of it as the fight comes back, so a fast move of two turns, 1s, that was under 0.5s
in lights the button 0.5s after. Nothing is swiped from 0.4s before that (`SOONER_MS`). A fast move's artwork hiding the
fight for less than 0.25s ([`energy.mts`](energy.mts)'s `HIDDEN_MS`), as Snarl's rings do, is not the fight stopping,
and leaves that timing as it was. Any unlit button counts, not only that of the throw chosen, as a smaller move is
thrown as it lights to finish the opponent or before we faint.

Our energy can also be read as rising well after the fast move landed. If we were swiping as it landed, the next is
already under way, and lights the button sooner than one begun at the rise. So where the rise is half a second or more
late, and the swipes had not stopped for it, they stop 0.4s before the next would light the button had it begun on time
(`SOONER_MS`), and until 0.15s after. With nothing lit by then, the next is timed from the rise as usual.

As the fight comes back the HUD fades in, and on its first frame a lit button can be too faint to be read as lit. Where
another button's fill shows the energy for it, nothing is swiped until it is read as lit, or for 0.15s at most.

Against a Team Leader it swipes on: none of 53 throws there went late, and the pause can keep the fast move that lights
the button from beginning.

### Our energy

Each charged move's button fills from the foot as our energy climbs to the move's cost, and lights there, so how full
one is times the cost is our energy ([`recognise.mts`](recognise.mts)'s `buttonFill`, [`energy.mts`](energy.mts)'s
`OurEnergy`). Steady readings over five recorded battles were within 1 of it.

- **Off the cheapest move unlit**, whose button fills the most for each point. A lit one proves at least its move's
  cost.
- **By the card's moves where a button's own is not known**: the fuller a button, the cheaper its move.
- **Believed once two frames agree**, a rise being drawn over about five and a swipe's trail crossing a button now and
  then. A fall, or a rise of more than one fast move, has to hold still for 0.3s first: a lit button is taken for unlit
  now and then and its second fill read, and one coming back after a throw is drawn draining. A button with no fill to
  be seen, empty or washed out by a flash, leaves our energy as it was.
- **Settled at each throw** of ours, at what is left after the move's own cost, until the buttons are back.
- **Kept per card**, across a switch, as a Pokémon keeps its energy on the bench.

The card says which move is under which button (`cardNamed` in [`hud.mts`](hud.mts)): the game lays the buttons out left
to right in the order the card's panel lists the moves, a Mega's mega move between the other two. A label can take
seconds to be read once ours is sent in, and can be read under the wrong button. The buttons go by the labels alone
where the card's moves weren't all read, or a label names one the card doesn't have.

It is shown under our HP bar, as the opponent's is under theirs, as `energy 45 by Geomancy`. A card whose fast move
wasn't read shows none, what each one gains being unknown, and plays without it.

### Which charged move to throw

**Worth.** A move's worth is its power × STAB × its effectiveness against the opponent ([`strategy.mts`](strategy.mts)).
Stats, level and the trainer-battle bonus are the same for both of one Pokémon's moves against one opponent, so they
cancel out. Where a species' forms differ in type, as a Galarian Moltres does from a Kantonian one, the type icons above
each side's panel say which form it is ([`typing.mts`](typing.mts)). Where they weren't read, or show a typing no form
of the species has, a move is valued against the typing it does worst against.

**Stat changes.** Worth is adjusted for the stat stages a move may move on our hits, our attack and their defense, each
priced as if it touched one more hit of the same size, and weighted by its chance. So Ancient Power's one-in-ten +1 to
its user's attack adds 2.5%. Stages on the opponent's hits, our defense and their attack, are left out: what Close
Combat's −2 costs, or Icy Wind's −1 to their attack saves, is the opponent's hits for as long as both stay out, which
the move's own damage is no measure of. Priced against it, a Close Combat super effective on a Regigigas would lose half
its damage however little Regigigas hits for, and Icy Wind would gain more than twice as much into a Dragon type as into
a Steel type, however hard either hits back. PvPoke's battle AI leaves them out too (`Pokemon.js`, `ActionLogic.js`).

**On our last hit,** when we have no shield left and the opponent's next charged move would faint us, or its next fast
move would faint us whatever our shields, changes to our own stats count for nothing, since there's no next hit for them
to matter on.

**Worth per energy.** Once the opponent's shields are gone, it throws the move worth the most for each point of energy
it costs, and of two worth as much, the cheaper, which fires sooner. With no shield to take a throw, energy is all that
limits the damage dealt, which over a fight comes to the energy gained × the worth of each point. Holding for a bigger
move worth no more per energy gains nothing, and risks fainting with the energy stored or the opponent switching out. So
Snorlax throws Body Slam, 78 for 40 energy or 1.95 a point, rather than hold for Earthquake, 120 for 65 or 1.85, against
an opponent that takes both neutrally. It holds for Earthquake into an Ampharos, which Earthquake hits super
effectively, or a Giratina, which resists Body Slam twice over. In the 12 Ultra League battles the user recorded, they
threw Body Slam or Dynamic Punch at an unshielded opponent as soon as it lit rather than hold for Earthquake or Hyper
Beam: worth per energy matches 8 of their 10 such choices, where worth alone matches 3, a move thrown again at the same
opponent counting as the one choice. Snorlax's two Body Slams at an unshielded Garchomp are one, and Garchomp fainted
without throwing a charged move in its 29s out. The two choices that don't match were both against a Sylveon: holding
Body Slam for Earthquake with Snorlax at 20%, and throwing Dynamic Punch, twice, where Hyper Beam gets more per energy.

**Lowering our defense.** A move that always lowers our defense gives way to one that doesn't, where that one costs
within **10** energy of it either way and is worth more than **0.7** of it per energy, with or without shields. Not on
our last hit, where Brave Bird and Close Combat are thrown as they are. The numbers are PvPoke's (`ActionLogic.js`), its
simulations being what the meta is ranked by, but its battle AI makes this trade only for a move costing more, and only
while the opponent has a shield; with none, it holds a Pokémon above half its HP to its cheapest move rather than a
self-debuffing one costing over 50. The one rule stands in for both. So Xerneas throws Close Combat at a Regigigas, 3.56
a point to Moonblast's 2.16, and Galarian Moltres holds for Fly, 2.13 a point, rather than Brave Bird, 2.84 and −3 to
its defense, logged as `threw Fly: Brave Bird lowers our defense; Fly is worth 75% of it per energy`.

**Taking their hit first.** With none of our shields left, a move picked that always lowers our defense waits, once lit,
while the opponent's [counted energy](#the-opponents-energy) affords a charged move we would survive: thrown first, it
would have that move land on the lowered defense. This is PvPoke's battle AI's deferral (`ActionLogic.js`), as
[`energy.mts`](energy.mts)'s `untilTheirsLands`, and only while [`wouldShield`](#when-to-shield), asked with none of our
shields left, would take none: no charged move the opponent has taking 1/1.4 of the HP left, and its fast moves
measured. A hit that would faint us is a fear that throws at once. No prompt shows a throw with no shield to take, and
its banner is read only after, if at all, so what says the hit landed is the count, which the throw's countdown lowers
by the cheapest move it could be and its banner, once read, by the move's own cost; affording nothing, or not counted at
all, it lets the move go. PvPoke waits no longer than until our energy is full, which the bot can't see, so it waits no
longer than the soonest it could fill from the move's cost, at the fastest gain of any fast move our species has: 6.3s
for Xerneas's Close Combat by Geomancy, 5.6s for Galarian Moltres's Brave Bird by Wing Attack. Only the fight's own time
counts, not the opponent's throw playing out, in which our energy stands still. A finish and a throw for fear of
fainting, both below, go at once. Logged as `holding Close Combat: Garchomp can afford Earth Power; …`, and as it ends,
`no longer holding Close Combat: 7 energy affords none of Garchomp's charged moves`.

**Baiting.** While the opponent still has shields, it throws its _cheapest_ move, to draw a shield that the move worth
the most per energy would otherwise be thrown into. A bait costing no more than **10** energy less than the move worth
the most per energy isn't worth the shield it might not draw, so that move goes instead, logged as
`threw Flamethrower: not baiting: Ancient Power costs only 10 less than Flamethrower`. In a mirror, the opponent the
same species as ours, the bait waits until the move it stands in for has lit too, and goes then: its button lit alone is
left lit, as for any move held for, though a throw for fear of fainting, below, still throws it at once; a finish waits
for the shields to be gone, when there is none to bait. The opponent's fast moves being ours, it counts our energy as
well as we can, and a bait thrown at 45 energy while the bigger move costs 75 can only be the bait, which it lets
through unshielded; at 75 the two look the same, and it has to shield or risk the bigger hit. PvPoke's battle AI holds
every bait this way (`ActionLogic.js`), but the bot does so only in a mirror: waiting leaves our energy the same at
every point, energy gained less energy spent whenever the bait goes, so all it changes is what the opponent can tell,
and only a mirror's is sure to know our fast move. Logged as
`holding Avalanche for Hydro Pump to light: an Entei mirror counts our energy`, and as it goes,
`threw Avalanche: bait, Hydro Pump lit beside it`.

**Holding energy.** Once it has picked a move, it waits for that button to light, even while a weaker move is already
ready, except when it may not live that long: with no shield to take, and the most energy the opponent can have
([below](#the-opponents-energy)) affording a move that would faint us, it throws whichever lit button is worth the most
now, whatever it costs, even while baiting. A shield drawn or damage dealt beats fainting with the energy stored, and a
throw that may be the last is worth what it hits for. A lit button whose move wasn't read isn't weighed, and a faint
feared only for something unread doesn't count, since only the count says a fainting move can come now. It is logged as
`threw Ancient Power: Iron Head would faint us, 56 energy affords it; not holding for Flamethrower`. Where the move
picked is lit as well, as Body Slam is when Earthquake lights beside it, the throw passes it over rather than holds for
it, logged as `threw Earthquake: Psyshock would faint us, 40 energy affords it; worth more than Body Slam`.

**Charge-move priority.** Where both sides throw a charged move on the same turn, the one with the higher attack stat
throws first, and a hit that faints the other leaves its move never thrown: charge-move priority, or CMP. So where ours
isn't sure to win it, the throw above goes a fast move sooner: once _one more_ of the opponent's fast moves would let
that energy afford a move that would faint us. Ours then lands before a tie can arise. Who wins is the higher attack of
each side's rank-1 build for the CP read, as [below](#when-to-shield) ([`damage.mts`](damage.mts)'s `chargePriority`),
unrounded. The shadow bonus and stat stages count for nothing: PvPoke's battle compares the two Pokémon's `stats.atk`,
base plus IV times the CP multiplier, and applies the shadow multiplier and buffs only in `getEffectiveStat`, which the
comparison doesn't call (`Battle.js` lines 259–265 and 782–785, `Pokemon.js` lines 380 and 2099–2115, at
pvpoke/pvpoke@e02bde7), and its [CMP chart](https://pvpoke.com/attack-cmp-chart/) says the same: "Damage multipliers
such as the Shadow bonus or stat buffs/debuffs have no effect on CMP". On an exact tie the two disagree: the chart says
the winner is random, where the battle lets both moves land. Either way ours isn't sure to go first, so a tie counts as
a loss, as does an overlap between the attacks of the forms either side could be, too close to call, and anything
unread, the opponent's CP included. The builds are guesses at rank 1, a Pokémon built otherwise having another attack.
Losing it is logged as
`threw Avalanche: Entei wins CMP (atk ~214 v ~212), Overheat affordable after one more Fire Spin; not holding for Hydro Pump`.
Winning it changes nothing, but the throw it saved is logged once, as
`not throwing Avalanche yet: Kyogre wins CMP (atk ~212 v ~211), Overheat affordable after one more Fire Spin`. A
[finish](#which-charged-move-to-throw) needs no such rule, going the moment it is lit.

**A fast move that would faint us.** The same throw goes, shields or not, where one more of the opponent's fast moves
would faint us: one hit, as [measured off our bar](#the-opponents-energy), taking at least what the bar shows less 2
points for its wander. Until a hit has been measured against the Pokémon out, it is modelled instead, for the fast move
the count goes by, at the most it would take of any form either side could be. That is where a measured hit is missing,
the opponent's newcomer facing one of ours left low by the last, and throwing a hit early costs less than fainting with
the energy. Once their attack or our defense has moved, the model counts as well wherever it is the larger, the hit
perhaps measured before they moved. With no hit measured and nothing to model it on, such as our CP unread, the move
held for stays held. The rule is PvPoke's (`ActionLogic.js`), which also fits in fast moves of its own while it would
land one before the opponent's next, a timing that needs to know how far into its fast move the opponent is, to a turn.
It is logged as
`threw Avalanche: their next fast move would faint us, one taking ~12% with 13% left; not holding for Hydro Pump`.

**Filling in time.** Seen sooner, where [our energy is read](#our-energy): the same throw goes once the move held for
would fill only after the opponent's fast moves have fainted us ([`energy.mts`](energy.mts)'s `wornDown`). It fills
after the fast moves of ours that make up what our energy is short of its cost, and we faint after those of theirs that
take what is left of our bar at the hit measured, less its 2 points of wander, each side's timed in turns of its own
fast move, theirs the one their count goes by. Filling on the turn we would faint is too late. Thrown now, what's lit
lands while we stand and what is left over goes on towards another throw; held, all of it goes with the faint. Once
tapped for this, the throw is stuck to until it plays, a tap the game drops made again a second later: each fast move of
ours that lands brings the fill closer all at once, which would otherwise have the bot change its mind and swipe on.
Only the move held for lighting takes its place. PvPoke's battle AI has no such rule, throwing only once not one more of
its fast moves fits. Anything unread or unmeasured holds as before. It is logged as
`threw Close Combat: Moonblast fills in 6 turns, 5 energy short; 2 of Garchomp's fast moves faint us in 4, one taking ~2% with 5% left; not holding for Moonblast`.

**Finishing.** Ahead of both, a ready move that would finish the opponent once its shields are gone is thrown at once,
whatever the move held for, the cheapest of two that would ([`damage.mts`](damage.mts)'s `finisher`). It wins over a
throw for fear of fainting, since the opponent gone can't land the hit we feared, where the one lit worth the most might
leave it standing. Its damage is judged as for shielding [below](#when-to-shield), with our attack and their defense
stages, at the least it would take of any form either side could be. It must take nine tenths of that at least 2 points
more than the opponent's bar shows, for the builds being guesses and the bar wandering a point or two frame to frame.
Anything unknown leaves the move held for, the opponent's CP unread included, and a newcomer's HP until its own bar is
drawn. The throw is logged with the reason, such as `threw Hydro Cannon: would finish Giratina at 12%`.

**Not overkilling.** Ahead of all of these, a throw about to go is held, every charged move with it, where our fast
moves alone will finish an opponent with another to come before it can throw ([`energy.mts`](energy.mts)'s `spare`). The
energy then lands on the next the moment it is out: a player held Brave Bird and Fly while Galarian Moltres's fast moves
finished a Giratina at 15%, and threw Brave Bird as the Mewtwo after it landed, which won the game. Only with the
opponent's shields spent and more than one of its Poké Balls red, and only on what was measured:

- **Our hits.** What one of our fast moves takes of its bar is measured as [its on ours](#the-opponents-energy) is, off
  the clean steps. No more than **4** of them may be left to finish it, with the bar's 2 points of wander: about what
  Sucker Punch needed for that Giratina.
- **Its throw.** Its counted energy must afford none of its charged moves after the fast moves of its that land
  meanwhile, plus one for a hit the count missed. Meanwhile is our hits at our fast move where its card was read, and
  otherwise the longest fast move our species has, and never fewer of its than of ours.
- **Our survival.** Those fast moves of its, at its measured step, must leave us standing.

Anything unmeasured or unread throws as before. The hold is logged once, such as
`holding Brave Bird and Fly for the next: fast moves finish Giratina at 15%`, and an opponent switching out simply ends
it.

### When to shield

The shield prompt never names the move coming, so the hit judged is the hardest move the opponent could be throwing
([`damage.mts`](damage.mts)'s `wouldFaint`). First, though, a shield is kept wherever one more of the opponent's fast
moves would faint us whether or not we shield: one hit taking at least the HP our bar shows less its 2 points of wander.
The shield saves nothing then, ours fainting a turn later, and is gone for the Pokémon sent in next. In the Baltimore
2027 Regional grand final ([video](https://www.youtube.com/watch?v=Jcf3aN2U_wU)), a low Galarian Corsola shielded
Discharge at 2:44 and fainted at 1 HP to the Volt Switch after it, which the casters called a "shield KO". Only a hit
measured off our bar against the Pokémon out, at stages unmoved, keeps one ([`energy.mts`](energy.mts)'s
`Energy.measured`): the modelled hit that throwing early falls back on errs towards fainting, the wrong side for keeping
a shield. A charged move of ours lit may land before that fast move, but needs no shield either way. Kept, it is logged
as `their next fast move faints us anyway, one taking ~8% with 9% left`.

Otherwise, a shield is taken where any of these holds, and kept otherwise ([`damage.mts`](damage.mts)'s `wouldShield`):

- **The hit would faint us:** it would take at least **90%** of the HP our bar shows. The margin short of 100% allows
  for the HP being read off a bar and the opponent's build being a guess.
- **Any move would hit too hard:** any charged move it could have, whatever its energy affords, would take at least
  **1/1.4** of the HP left.
- **Too little would be left:** the hit, or any charged move it could have, would leave no more than the opponent's fast
  moves take before it can throw the hit's move again, once for each shield we hold, so ours would faint before the next
  shield could be taken. The fast moves are PvPoke's `ceil((cost − max(energy − cost, 0)) / gain) + 1`, from the hit's
  cost and the energy counted less that cost, each taking what one was measured to take off our bar
  ([below](#the-opponents-energy)). Before one has been measured, the damage model's hit for the fast move the count
  goes by stands in, at its hardest, which errs towards taking the shield: after a switch nothing is measured until a
  hit lands cleanly, and a hit under the bar's 2-point wobble, as Thunder Shock's ~1.4% of a Mega Mewtwo Y, may never
  be. The log then says so, as `Thunder Shock modelled at ~2% a hit`.

The last two are PvPoke's battle AI's (its `wouldShield`), with what the bot has measured in place of what PvPoke
simulates, and with these differences:

- PvPoke asks the 1/1.4 rule only of a fast move doing more than 1.5 HP a turn. Leaving that out can only take a shield
  PvPoke would keep, against a fast move that barely scratches us, and a shield taken is the side these rules err to.
- PvPoke adds 1 HP of margin a shield to the fast moves' damage, under a point of our bar, which is left out.
- PvPoke raises the fast moves' damage by the thrown move's own stat changes, a Power-Up Punch's +1 attack say. The
  prompt never names the move, so the step is taken as measured before the throw.
- Its other rules are left out, since each turns on the move thrown or a form, neither of which the prompt or the HUD
  tells apart: shielding the first of a run of attack-lowering moves such as Superpower where it takes over 55% of what
  is left, and its exceptions for Aegislash, Minior and Cramorant.

Two rules of the bot's own then save shields PvPoke's would spend. Both apply only where our Pokémon would live through
every charged move the opponent could have, whatever its energy affords: even the hardest, and even from a shadow, which
hits 1.2× as hard and which nothing on screen gives away. A wrong guess then costs HP and not the Pokémon.

- **A move it has thrown counts first.** Once the banner has named a move the opponent has thrown, the last two rules
  above weigh that move and not a harder one it has not shown. PvPoke never has to guess, as it knows the move coming.
  It is logged as `Meteor Mash would take ~52%, with 81% left; Aura Sphere, which it has thrown, ~26%; leaves ~55%, …`.
- **Kept for the bench.** A shield the last two rules would take is kept where the Pokémon out loses to the opponent
  even with the shield spent on it, and one on the bench beats that opponent with the shield and loses to it without.
  PvPoke's `wouldShield` weighs only the Pokémon out. It is logged after the rule it overrules, as
  `kept shield: …; kept for the bench: Venusaur beats Magmar with it and not without`. Should ours then faint to that
  opponent, [one that beats it with the shield](#after-a-faint) goes in.

Who beats whom is a _race_ ([`race.mts`](race.mts)): the two are fought one on one to a faint by the damage model, from
the HP, energy, stages and shields each has, neither ever switching out. Each throws its charged move worth the most per
energy as soon as it can, or a cheaper bait while the other has a shield, and shields all it can. The opponent is taken
to hold the moves it has thrown and then those its players run most. Nothing is kept for the bench where anything a race
goes by is unknown, such as a card whose moves were not read, or in Training a move the opponent has not shown, or while
a switch is under way. Two things it does not see: the opponent's other Pokémon, and a shadow hitting a shadow of ours,
which takes 1.44× what the model has and may faint a Pokémon whose shield was kept.

Replayed over the 271 shield prompts of 138 recorded Master League battles, 85 of them GO Battle League, the first rule
keeps 14 shields that would have been spent and the second 4. By the damage model ours survives the move thrown at every
one of them. In 13 of the 17 battles they fell in, a move later fainted one of ours with no shield left.

What goes into "the hardest move the opponent could be throwing":

- **Damage, in HP.** Each side is assumed built rank 1 for the CP the HUD shows: the IV spread with the highest attack ×
  defense × HP at that CP. Rank 1 for the CP read, not for the league's cap, because a Pokémon well under the cap wasn't
  built for it. The formula is PvPoke's, with STAB, effectiveness and the 1.3 trainer-battle bonus.
- **Which moves it could have:**
  - In Training, every charged move its species can learn, except Frustration and Return.
  - In GO Battle League, only the moves PvPoke finds its players run: those used at least a fifth as often as the most
    used one.
  - Any move the banner has shown, however few players run it. Once it has shown both of its moves, only those two, and
    a Mega's mega move.
  - Only what the forms that can hold every move the banner has shown can hold. White and Black Kyurem have the same
    types, so either fits until the banner names Fusion Flare, which only White Kyurem has, and then Black Kyurem's
    Fusion Bolt is ruled out. Where no form can hold them all, as with a banner misread, every form stays in.
- **What it can afford.** Only moves costing no more than the most energy it can have ([below](#the-opponents-energy)).
- **Stat stages.** Their attack and our defense, as the charged moves thrown so far have moved them: ours as each of our
  throws [plays](#the-run-loop), theirs off the banners. Only changes that always happen are counted. A side's stages
  reset when its Pokémon leaves the field. A shield stops the damage, not the stat change.

Our CP is the one on its party card until the HUD's is read. For the 2s or so after a switch is tapped, either Pokémon
may be out: the opponent's charged move can still undo the switch, as it did in most of those recorded. So the hit is
weighed on both, and the shield taken if either needs it, logged as
`took shield: for Gengar, Earthquake would take ~155%, with 87% left; that would faint us`. A fast move measured
meanwhile may have hit either, so what one takes is modelled for each.

**Anything unknown takes the shield:** either side's species or CP unread, ours on its card too, a CP over the cap (so
misread), our HP unread, the cap itself not yet known, or the opponent's fast moves neither measured nor modelled or its
energy uncounted. A shield spent early costs less than a Pokémon lost. Each shield taken or kept is logged with the hit,
such as `Drill Peck would take ~34%, with 50% left`, and the rule that decided it, such as
`leaves ~16%, no more than 2 × the ~12% of 6 fast moves before their next charged move`.

### The opponent's energy

Neither the opponent's energy nor its fast move is on screen, so both are counted off our own HP bar
([`energy.mts`](energy.mts)):

- **Hits.** Each of their fast moves that lands takes a step off our bar. A _clean_ step is a drop coming to rest less
  than 500ms after the bar was last read above it, too close for two hits. The mean of the clean steps within a pixel of
  the median one is what one hit takes, so the HP lost ÷ that is the number of hits. The mean, because the bar reads in
  whole pixels, about 100 of them when full: a Dragonite's Dragon Breath takes 2.65% and reads as 2 or 3 points, and at
  the median, 3, it was taken for its Steel Wing, which takes 3.17%. A pixel lost within a turn of a larger hit is part
  of it. Any other step of a single pixel is left out where the larger ones took most of the HP, and one alone measures
  nothing: a Suicune's Water Gun takes one a hit, but the bar also loses one now and again with no hit landing. That
  needs no guess at IVs or a shadow bonus, and missed frames don't matter, because only the total lost counts.
- **Which fast move.** The damage model says which of the species' allowed fast moves a step that size is, and so how
  much energy each hit gains. Before one is measured, the count uses PvPoke's recommended fast move (or, in Training,
  the one gaining energy fastest), at the smallest hit any build would land. That counts the most hits, erring towards
  more energy.
- **Where two are nearly the same size.** A Metagross's Bullet Punch takes 2.94% of our Mega Mewtwo Y's bar and its
  Shadow Claw 3.43%, half a pixel apart. Two things rule moves out before their sizes are compared:
  - **The charged moves the banner has named.** They say which of its species' forms the opponent is. Only White Kyurem
    has Fusion Flare, so its hits are not Black Kyurem's Shadow Claw.
  - **What the game says of each hit.** Shadow Claw is super effective on Mega Mewtwo Y and Bullet Punch is neither. A
    move goes once the hits that should have been called something else come to a whole one more for it than for
    another. A hit the game says nothing of counts as a quarter of one, since 3 in 10 of the hits due a text had none up
    yet. A text that is up is surer: of 1,258 hits that were due none, 18 had one, and each was there on the screen, the
    replay having read the wrong Pokémon as out.

  Over the 101 ranked battles kept with video, this names another fast move for 52 of 289 opponents. The move named
  before each hit went with the text then read on 837 of 911 hits, against 723 without it. Over the 85 battles held out
  until the rule was settled, 31 of those and 54 in practice, it was 416 of 470 against 377.

- **Where two take the same.** A Suicune's Snarl and Ice Fang take the same of our Mega Mewtwo Y's bar, and gain it 13
  energy and 6. Until what the game says of its hits tells them apart, the first of the species' moves is taken, unless
  more hits have landed than it could have in the time. Two are allowed for: one that lands as soon as ours comes in,
  each time one does, and one for a pixel lost with no hit. Snarl lands every 1.5s and Ice Fang every 1s, so Ice Fang is
  told from its seventh hit at the soonest. Only moves that tie are ruled out by this. A faster move cannot be, as the
  opponent may not have used every turn.
- **Throws.**
  - A shield prompt that holds for three frames counts as the opponent's throw, once, though our tap dims its shield for
    a frame or two. It's taken to be its cheapest allowed move until the banner names it; then the throw is settled at
    the named move's real cost.
  - With none of our shields left, a throw puts up no prompt, only `No Protect Shields remaining!` and the countdown at
    the top of the screen, a disc of translucent black around the seconds left. The countdown showing for three frames
    since the fight last did, in a row or not, counts as the throw instead, once only until the fight shows again, so
    that a wing across the disc for a frame or two splits no throw in two. The banner after it is read as after a
    prompt. In the user's 12 recorded GO Battle League battles, 26 throws came this way, in 10 of them, and the
    countdown read as up for each for its whole five seconds, bar three frames at most, and for nothing else.
  - If the banner names a move dearer than what was counted, the count was short, and the opponent is left with nothing.
- **Bookkeeping.**
  - Energy is kept per opponent Pokémon, including while it's switched out, and capped at 100.
  - Nor does the count go above the most the fight's time allows: one fast move for each that fits in the time since the
    last throw. Hits harder than the one they are priced by, as a shadow's are before one is measured, would each count
    as more than one: a Mewtwo's once ran to 63 where the time allowed 27.
  - HP lost across a prompt, the minigame, a switch or a banner isn't counted as a fast move.
  - Nor is what the bar goes on losing after one: a charged move's hit drains it for about 2s once the fight is back, a
    drop every frame. Counting starts again only once the bar has held for 300ms, which a fast move's hit, landing in
    one frame, leaves it doing between hits.
  - Nor is a frame or three reading the bar short as a hit lands, the bar shaken with our Pokémon: our Kyogre's read
    42%, 35%, 38%, 38% and then 40% a frame apart against Snorlax. A drop counts once the bar has held within 2 points
    of one reading for 100ms, measured to the highest it read meanwhile, and one the bar reads back up from before then
    took nothing. A drop still coming to rest when the fight pauses is counted as it stands.
  - Nor is a drop the bar snaps back from. HP never comes back while the same two Pokémon face each other, so a low our
    bar later reads more than 10 points above was a misread: the drops to it are taken back, and the hits after it are
    measured from what the bar reads again, rather than going uncounted until it falls below the misread. A smaller rise
    is the bar wobbling, by 3 points at times after a hit, and is left to the lowest reading, unless the bar has held
    above that for 100ms as the next hit lands. The low was then drawn short, and the step before it is measured to
    where the bar held and the next one from there: from the low, a Dragonite's Dragon Tail measured 5% rather than 8%,
    nearer its Steel Wing, which gains 5 energy to 12.

The count runs low through hits it can't see, such as one landing behind a banner or one smaller than a pixel of the
bar. So a charged move is ruled out not by the count but by the most energy the fight's time allows, as above, whatever
our bar shows. That has to take in time the HUD doesn't show:

- **After a pause.** The opponent's fast moves are under way again before the HUD has faded back in, by up to a second
  in 91 of 95 measured. So a second of each pause counts.
- **After a switch.** A newcomer whose bar reads no fuller than the one before's is known only once its name is read,
  every 3s, and until then its time goes to the one before. So it starts with 3s. One whose bar reads fuller is known at
  once, and starts with none.

When that still leaves no move the opponent could afford, it must be short, and every move is allowed for again.

### After a faint

Of the Pokémon left, it prefers one whose [banked](#banking-energy) charged move would finish the opponent the moment it
lands, judged as [finishing](#which-charged-move-to-throw) is, which comes before safety: the opponent gone, nothing of
its lands. It's logged as `its banked Fly finishes Buzzwole`.

Next comes one that a shield was [kept for](#when-to-shield), while we still hold that shield and the opponent it was
kept against is still out: any that beats that opponent with the shield in the race that kept it, whether or not it
needs it to, the rules below choosing between two. It's logged as `beats Zacian with the shield kept for the bench`. In
a recorded GO Battle League battle, a shield was kept for Kyogre against a Zacian, and Mega Mewtwo Y went in over it for
hitting harder and spent the shield, though the race had it losing to that Zacian with the shield too.

Otherwise it prefers one that no move the opponent [could have](#when-to-shield) hits super effectively. With none safe
from all of those, it prefers one that no move the banner has named hits super effectively, since a move the opponent
has thrown counts for more than one it only might have. In a recorded GO Battle League battle, a Mega Mewtwo Y had
thrown two Thunderbolt when ours fainted; Kyogre, sent in over Zacian for hitting harder, fainted to the third 13s
later, where Zacian takes Thunderbolt neutrally.

Among those left equal, it picks the one whose hardest move hits the opponent hardest, and between equals, the first
card ([`strategy.mts`](strategy.mts)'s `nextOut`). Its hardest move is of its own charged moves where all of them were
read, both or the one it has with its second locked, and otherwise of every one its species can learn bar Frustration
and Return, unless one of those was read. The reason is logged, such as `the only one safe from Glaceon's moves` or
`none safe from Mega Mewtwo Y's moves; the only one safe from the Thunderbolt it has thrown`. A card whose species
wasn't read is never safe; where all its charged moves were read it hits for what they land without STAB, and otherwise
it goes in only when its banked energy finishes the opponent, when nothing named is left, or when it is first and
nothing named hits at all or is safe, if only from the moves named.

### When the opponent switches

An opponent that switches out (rather than faints) has spent its switch timer, so it can't answer a switch of ours
straight away. If a move the newcomer [could have](#when-to-shield) hits ours super effectively, it switches to a
benched Pokémon that counters it outright: safe from every one of those moves, and holding a charged move that is super
effective against every typing the newcomer's forms have ([`strategy.mts`](strategy.mts)'s `counterOf`). Of several, the
one that hits hardest; with none, it stays in. Like `nextOut`, it judges a benched Pokémon by its own charged moves
where all of them were read, and otherwise by every move its species can learn bar Frustration and Return, unless one of
those was read. Unread species never switch, and nor does one with a lit move that would
[finish](#which-charged-move-to-throw) the newcomer, since the bench is tapped ahead of a lit move, nor one
[doomed](#banking-energy) with a move lit to throw into a shield. Nor is a switch answered where the tap would come
within 45s of our last switch (`TIMER_MS`, the game master's `quickSwapCooldownDurationSeconds`), our own switch timer
running meanwhile: the game refuses it, and nothing is thrown until the HUD is read again. Live, a tap 17s after our
last switch was refused.

The bench's cards run down the right edge, in party order, without the one out or any that fainted. A tap switches at
once, with nothing to confirm, but does nothing while the opponent's newcomer flies in under `Go, Dragonite!` across the
field. The switch is decided the moment a read names the newcomer, and tapped 2s later (`FLY_IN_MS`), with nothing
thrown meanwhile, so that it still banks a lit move. One named through our minigame is answered as the fight comes back.
Any switch is given up if, before the tap, the opponent faints, a lit move comes to finish it or the charged move it was
made ahead of is thrown. On recordings of both phones the banner was last drawn 1.5–2.0s after the HUD first named the
newcomer; the game master's fly-in is three turns, 1.5s. The run reads our HUD every 0.5s after the tap (`NAMED_MS`),
and its naming the Pokémon tapped says at once that it is in. Only from 2s on does anything else tell (`SWITCHED_MS`):
still naming the Pokémon tapped away from, or where a nickname names neither, showing its CP still, means the tap was
dropped, and that Pokémon is taken to still be out. Two cards of the same CP can't be told apart that way, so then our
type icons tell, where only one of the two has the typing shown, and after them the move labels, by which of the two can
hold them. A tap dropped is logged as `Latias not sent in: taken as dropped, no switch of ours in the last 45s`, and the
switch is decided and tapped once more; a second drop against the same newcomer is left. Until a read tells, no other
switch is decided, a hold to [take their hit first](#which-charged-move-to-throw) isn't weighed again, and no lit button
whose label is unread is thrown. So after three reads that tell nothing, as for a nicknamed Pokémon switched to one of
the same CP and typing with no label read, the switch is taken to have gone through, as the tap took it, logged as
`Latias taken as sent in: none of 3 reads told whether it was`.

Ours can faint just after the tap, before the switch takes. Where one of our Poké Balls goes grey, or the switch prompt
shows, within 2s of the tap (`SWITCHED_MS`) and no read has named the Pokémon tapped, the one that fainted is the one
tapped away from, and our switch timer isn't taken to run. In the recorded runs a newcomer's HP bar was never drawn
within 1.4s of the tap, so it has no time to faint by then. Any later, which of the two fainted can't be told, and it is
taken to be the one tapped.

### Banking energy

A Pokémon keeps its energy on the bench, so a charged move lit as it switches out is still lit when it comes back in.
Each switch of ours records the moves lit as it left, and those are what is banked. [Our energy](#our-energy) can't
stand in for them: it can read as a move's cost just before the button lights, and it isn't known for a card whose fast
move wasn't read. In 4 of the 11 GO Battle League battles the user recorded (10 won), a Pokémon switched out with a move
ready and threw it on coming back, about seven times in all, taking a shield or a knockout each time.

- **Escaping with it.** While the opponent switched in stays out, its switch timer spent, a Pokémon of ours it threatens
  that has a move lit and no [counter](#when-the-opponent-switches) being switched to switches to one safe from all of
  the newcomer's moves, the hardest-hitting of those ([`strategy.mts`](strategy.mts)'s `refugeOf`), logged as
  `switching to Snorlax against Granbull, banking Fly`. Not when the lit move would finish the newcomer.
- **Drawing the shield with it.** A lit move that would finish the opponent but for its shield is kept, and a benched
  Pokémon with energy banked is sent in to draw the shield (`stripperOf`), one safe from the opponent first. Where the
  one sent takes the last shield, ours is sent back in after it faints, with the finish still lit. One sent in for this
  throws rather than switching away again. Live, a Melmetal with Dynamic Punch ready for a shielded Samurott gave way to
  a Galarian Moltres, whose two banked Fly drew both shields; Melmetal came back after Moltres fainted and finished
  Samurott.
- **Spending it when doomed.** With no shield of ours left, our HP read low enough that a hit the opponent may land
  would faint us, and a shield of theirs to draw, no switch is made, the counter switch included: the move to throw,
  already lit, goes into the shield, there being little left of ours to save. The faint is feared rather than counted,
  since an opponent just switched in may carry energy banked that the count can't see: live, a Zapdos threw two seconds
  after coming back in. Logged as `staying in against Kyogre: Fly drawn into a shield before Moltres faints`. Live, that
  Fly took Kyogre's last shield, and it had none for the rest of the battle.
- **Clearing a drop with it.** Stat stages reset as a Pokémon leaves the field, so a Pokémon of ours whose attack or
  defense has dropped switches to a benched one safe from every move the opponent may hold, as `refugeOf` picks one
  ([`strategy.mts`](strategy.mts)'s `clearerOf`), banking whatever is lit. Logged as
  `switching to Mamoswine against Mamoswine, banking Shadow Sneak: clearing −2 attack; Mamoswine is safe from Mamoswine's moves`.
  Players in three of the four championship finals studied did this: Deoxys Defense left at once after its own Psycho
  Boost, twice, at Worlds 2023, and a Galarian Moltres that two Rock Tomb had dropped went out at Worlds 2025, keeping
  Brave Bird. It's decided once the drop has landed: after our throw has played, Psycho Boost's, Brave Bird's or Close
  Combat's, or after the banner names an opponent's move whose drop always happens, as Chilling Water's, Rock Tomb's or
  Icy Wind's does. It never switches into a Pokémon the opponent could farm energy off, so with none safe, ours stays
  in, and it gives way to a lit move that would [finish](#which-charged-move-to-throw) the opponent, to ours being
  doomed as above, to our last hit, after which a drop no longer matters, and to the other switches.
- **Chance-based drops** are left out, taken not to have happened. The game says when a stat drops, as
  `DEFENSE HARSHLY FELL!` after a Xerneas's Close Combat in a recorded GO Battle League set, but for a second or so,
  drawn without a backdrop over the field, just above the HP bar where `SUPER EFFECTIVE!` shows too. Catching it would
  take OCR on every frame after every throw, so it isn't read.

None of these switches is tried within 45s of a switch of ours, our switch timer running meanwhile. One dropped gives
the bank back. Dropped the first time, it's tried again at once; dropped a second, none is tried again for 10s.

### Switching to a resister

While the opponent's energy is anchored, [counted](#the-opponents-energy) from a known point, and our switch timer is
free, ours can switch to catch a throw. If a charged move the opponent may hold hits ours super effectively, against
whichever typing ours could have that takes it worst, ours switches one fast move before the opponent can afford it, to
a benched Pokémon that resists it ([`strategy.mts`](strategy.mts)'s `resisterOf`). That last fast move lands on the
newcomer, and so does the throw, its energy spent on a resisted hit rather than a super-effective one: the game's AI,
and players who throw as soon as they can, throw into it.

- **Anchored.** The opponent out is its lead and has never left the field, counted from the zero a battle starts at
  whichever of ours it has faced; or it has thrown since it last came in, and the banner named the move, which settles
  the count at what was counted less that move's real cost. One sent in from the bench, after a switch or a faint, may
  carry energy banked that the count can't see, so until it throws and its banner is read, no switch is made against it.
  Players make this switch mid-battle as well as from the lead: in the Worlds 2023 final, Rubix let Medicham's first Ice
  Punch hit Altaria, its banner settling the count, and switched to Azumarill on the second.
- **Our switch timer.** Not within 45s of a switch of ours, as with every switch. A faint starts no timer, so the one of
  ours sent in after a faint can switch at once.
- **The feared move.** One the banner has named, or else one of PvPoke's moveset for the species; once the banner has
  named two, those two alone. Not every move the species can learn, which would switch on moves nobody runs, so in
  Training nothing is feared until a banner names it.
- **When.** Once the energy counted, plus what one more of the opponent's fast moves gains, covers the feared move's
  cost. Of a cheaper and a dearer feared move, the cheaper sets the time.
- **Who.** A benched Pokémon that resists every feared move, less than neutral against every typing of its forms, and
  that no other move the opponent may hold hits super effectively. Of several, the one that hits the opponent hardest,
  as `refugeOf` ranks them, and between equals the first card. With none, or a species unread on either side, it stays
  in.
- **Shields.** It switches whether or not we have shields left, the switch costing the switch timer rather than a
  shield.
- **What comes first.** A lit move that would [finish](#which-charged-move-to-throw) the opponent is thrown instead. A
  lit move the strategy would throw now goes first, and the switch follows: the fight stands still through a throw, so
  the opponent gains nothing meanwhile. A lit move held for a bigger one is banked by the switch, as
  [escaping](#banking-energy) banks one. Unlike the other switches, it isn't given up for ours being doomed: the move to
  throw goes first all the same, and the hit ours would faint to lands on the newcomer.

Logged as
`switching to Azumarill against Charizard: Blast Burn affordable after one more Fire Spin; Azumarill resists it, and nothing of Charizard's is super effective`,
with `, banking Hydro Pump` after the opponent's name where a move is lit. The rules above play the matchup that
follows, the newcomer among them, all waiting out our switch timer. The opponent may have its own switch timer free, so
it can answer with a switch of its own; that risk is accepted.

### Knowing who is out

- **Ours:** a nicknamed Pokémon's species comes from the party screen: the lead, then whichever card was sent in, named
  by its silhouette where its panel went unread. Where the panel was read, a card its dex number's search found keeps
  its silhouette's species, and any other takes the species the panel's types and moves name; where they name none, its
  silhouette's, unless that search took on a recognised selection screen and showed no pink cell, which leaves it
  unnamed. If the moves read under the buttons can't belong to that card, its own where all of them were read and
  otherwise its species', which a misread card would cause, it moves on to the next card that fits. A switch prompt is
  answered only once our Poké Balls show a faint since the last one: a dark field at night can match its slate panel,
  and was once answered with all three of ours still red.
- **Theirs:** a switch made with the HUD up shows as their HP bar reading fuller than before. Fewer Poké Balls left than
  when the last name was read means the old one fainted, logged as `Entei fainted; sent in Salamence`; otherwise it
  switched out, `switched to Sneasel`.

### What's next

The strategy still leaves some gaps:

- **Holding until we're full.** A move lowering our defense waits for the opponent's throw no longer than our energy
  could fill at the soonest ([above](#which-charged-move-to-throw)), where PvPoke waits until it is full. A lit button
  fills again in a deeper shade, which would say when it is and which nothing reads yet.
- **Our own fast move, unread.** Where its card's panel went unread, holding for the next
  ([above](#which-charged-move-to-throw)) takes ours to be the longest our species has. Told apart by the size of our
  hits, as the opponent's is by its, it would hold more often.
- **Our moves under the buttons.** The labels are matched among every move our species can hold, where its card's own
  two would leave a misread less to land on.
- **Out of scope for now:** choosing who to send in by the opponent's energy, which needs a model of what the opponent
  will _choose_, not just what it can afford.
