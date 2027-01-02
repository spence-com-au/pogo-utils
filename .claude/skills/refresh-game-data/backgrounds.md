# Backgrounds

What a card draws behind a Pokémon comes from up to three files:

- **The picture** is the game's own PNG, which the game master names in `imageUrl`. `pnpm vend:game-master` copies each
  one `pogo_assets` has into `data/backgrounds/`, and removes each one it does not have.
- **The effect** is an animation the game plays over the picture, named in `vfxAddress`. It is a Unity asset that no
  source has as a file.
- **The still** is an image of the effect over its picture, kept by hand in `backgrounds/` and named for its effect in
  `STILLS` in [`src/pokedex/icons.ts`](../../../src/pokedex/icons.ts).

`backgroundArt` in that file draws the still where there is one and otherwise the picture, unless the picture is in
`DARK`: black without its effect, and so left out.

So a background that draws nothing is either a picture `pogo_assets` lacks or a dark one with no still. One that is not
in `data/game-master.json` at all has [no number yet](hand-kept.md#a-background-with-no-number).

## Finding a picture `pogo_assets` lacks

It may be there under another name. The vend looks for the name the game master gives, in any capitals, and Honolulu's
`lc_wcs2024` was there as `lc_Wcs2024_honolulu`. This lists the pictures that no background has, with the owner from
`REPOSITORY` in [`src/pokemon/pogo-assets.ts`](../../../src/pokemon/pogo-assets.ts):

```sh
gh api 'repos/<owner>/pogo_assets/git/trees/master:Images%2FLocationCards' --jq '.tree[].path' |
  grep -vxFf <(ls data/backgrounds)
```

Open any that could be it, since a name can mislead: `sb_GoTour2025_black` and `sb_GoTour2025_black_white` are two
pictures. The one that shows it goes in `RENAMED_PICTURES` in
[`src/core/node/protocol.mts`](../../../src/core/node/protocol.mts), and the next vend copies it.

Otherwise look in the other copies of `pogo_assets`, since a file there is the game's own, and one of them can be weeks
ahead of the site's. This lists them by their last push, to ask each for its pictures as above:

```sh
gh api --paginate 'repos/PokeMiners/pogo_assets/forks?per_page=100' \
  --jq '.[] | "\(.pushed_at) \(.full_name)"' | sort -r | head
```

Where another copy has it, say so and offer the choice: wait for the site's own copy to catch up, or change
`REPOSITORY`, which moves every icon, picture and name to the new one. The README says
[what else changes with it](../../../README.md#where-the-pictures-come-from), and [`SKILL.md`](SKILL.md) names it under
its first table.

Where none has it, take it from [the sources below](#finding-a-still), where the first check there does not apply, and
convert it [as a still is](#adding-a-still). It goes in `backgrounds/`, since the next vend would remove it from
`data/backgrounds/`.

`STILLS` names a file by its effect, so this one needs `FOUND`, a map from a picture's name to its file. That is in the
code only while a picture needs it: `e71bb7b5` added it for the Blue Pokémon Jet, and `346f70a7` removed it once
`pogo_assets` had that. Where it is gone, bring back from `e71bb7b5`:

- `FOUND` in `src/pokedex/icons.ts`, saying where the picture came from and when
- the lookup of it in `backgroundArt`
- what `src/pokedex/icons.test.mts` allows for it, without which the test refuses a file `STILLS` does not name

Take a picture out again once `pogo_assets` has it, and `FOUND` with the last one.

## Finding a still

In this order, stopping at the first that passes the check below:

1. **[Dittobase](https://dittobase.com/pokemon-go/backgrounds)** has a page for each background. Its files differ in
   type, so read the `assets.dittobase.com/go/backgrounds/…` address off the page.
2. **[Bulbagarden Archives](https://archives.bulbagarden.net/wiki/Category:Pok%C3%A9mon_GO_backgrounds)** has lossless
   files but answers a script with a 403. Give the user the link to save the file by hand.
3. **[Serebii](https://www.serebii.net/pokemongo/backgrounds.shtml)** has JPEGs under `pokemongo/locationcard/`. The
   page links small ones in `th/`, and the full size is the same address without it, where there is one. Some are
   screenshots of a phone.
4. **A search by the event's name**, in Japanese as well for one held in Japan.

Open the candidate beside the site's own picture. It passes where:

- it shows something the picture does not, as half of Dittobase's special backgrounds do not
- it is the same background, by the event, the Pokémon the source gives it to and the picture under the effect. Where
  that picture is a dark one, several backgrounds share it, so check too that `STILLS` does not already use the
  candidate for another effect
- it has no status bar, game logo or close button on it, or only ones that can be painted out without a trace
- it is square, and 512×512 or larger
- its art fills the top five sixths, which is the part a card shows, or fades out before then. One that stops short with
  a hard edge can be cropped, as below

## Adding a still

1. Convert it, with the name of its Dittobase page or one in that style:

   ```sh
   ffmpeg -i <source> -vf scale=512:512:flags=lanczos \
     -c:v libwebp -quality 85 -compression_level 6 backgrounds/<name>.webp
   ```

   `d8fad7d4` shows how a logo and a close button were painted out with `delogo`. Art that stops short is cropped at the
   sides to 1.2 times its height, and scaled up to fill the part shown. For Dittobase's Honolulu, whose art is 386 rows
   of 512, the filter is `crop=464:386:24:0,scale=512:427:flags=lanczos,pad=512:512`.

2. Add its effect to `STILLS`. In the comment above, say where it came from and when, if that is not Dittobase.
3. Run `pnpm test icons`. It holds `backgrounds/` to exactly the files `icons.ts` names, and each effect to one the game
   master names.
4. Check that `git check-attr filter -- backgrounds/<name>.webp` answers `lfs`.

## A picture that is too dark

A new effect whose picture is all but black draws a black card until the picture is in `DARK`. Measure it as the ones
there were, by mean brightness over the part that is art:

```sh
ffmpeg -v error -i data/backgrounds/<name>.png \
  -vf 'crop=iw:ih*5/6:0:0,format=gray,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-' -f null -
```

Under 20 of 255 is dark. The five in the list measure 0 to 19 and the next darkest about 36.
