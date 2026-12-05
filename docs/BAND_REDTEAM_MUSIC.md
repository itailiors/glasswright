# Red team: BAND_PLAN v1 (music and product)

**Verdict:** the drum and bass tables are not the risk. The risk is how panes become a chord timeline, and that the loop never changes. Today the plan sounds musical with the 4-pane starter, then turns to mush on a real 15-pane window.

## The 8 worst problems, worst first

**1. The chord changes far too often.** In a stained-glass window, the ray crosses 3 to 6 panes at once (`computeNotes` puts time along the whole window's sweep). "Sorted by hit time, hold until next" can give 15 or more chord changes per loop, some only a 16th note apart. The bass root jumps around and the arp never settles.
*Fix:* split the loop into **harmonic slots** of 2 beats. Each slot gets one chord: the pane with the largest crossing (`maxChord`) that hits inside that slot. If no pane hits, the previous chord holds. Bass and arp follow only that slot chord. The other panes still sound as quiet chord stabs on their 16th, which adds colour, not chaos.

**2. The first impression is weak.** The first tap only unlocks audio, so the user gets silence and then everything at once. The starter is I–V–vi–IV in C, the most generic progression there is.
*Fix:* make the first tap the Play button. Stage an intro: chords play bar 1, the bass enters on bar 2, a drum fill ends bar 2, and the full beat lands on bar 3. Change the starter to ii9–V9–Imaj9–vi9 (lo-fi wants 9ths).

**3. There is no arrangement moment.** A 2- to 4-bar loop that never changes gets boring in about 20 seconds. Layer toggles that cut in instantly sound like bugs.
*Fix:* layer toggles take effect on the next bar line. Turning a layer back on triggers a 1-beat fill first. Add a **Drop** button: drums and bass go silent for 1 bar and the chords get a low-pass sweep, then everything slams back in on beat 1. Play an automatic fill on the last beat of every 4th loop.

**4. Mud and clipping.** Chord length comes from pane area today (up to 3.2 s), so chords overlap. With 5-note 9th chords, plus the arp and drums, the 28-voice cap will cut notes off with clicks.
*Fix:* in band mode, a chord lasts exactly one slot and is voice-led from the previous chord, with pane height only nudging the voicing. Put the chords bus 6 dB under the drums. In House, duck the chords on every kick.

**5. The bass disappears on laptop and phone speakers.** A sine sub at MIDI 28 is inaudible on most of the devices players use, even after bypassing the 110 Hz high-pass.
*Fix:* build the bass as a sine plus soft saturation for 2nd and 3rd harmonics, low-passed around 800 Hz, in the range MIDI 33..50. Give the kick a click at 3 kHz.

**6. "Lo-fi" will sound like a clean MIDI demo.** One swing number does not make the feel.
*Fix:* add per-instrument timing. The kick stays on the grid, the snare plays 12 ms late, and hats get a ±6 ms fixed (seeded) jitter. On the chords bus, add tape wobble (±8 cents at 0.4 Hz) and a 2.5 kHz low-pass. Vinyl crackle is optional, off by default.

**7. Variation and Chord Style are gimmicky.** A random seed gives combinations nobody designed. Chord Style "Arpeggio" and the Arp toggle also control the same thing.
*Fix:* Variation steps through **4 hand-made named feels per style**, each a drum and bass pair, because the bass rhythm has to lock to the kick. It never changes BPM, key or chords. Merge Chord Style into the Arp layer: Arp off means chords play as blocks or stabs, and the arp pattern comes from the feel.

**8. Snapping to the grid fights the drawing.** Snapped panes sound where they are not drawn, and the grid is invisible.
*Fix:* when drawing, show faint beat lines across the window, with stronger lines at bars and slots, and let vertices snap to them. Drive `litAt` from the snapped times so a pane lights exactly when it sounds.

## What the M1 listening check should test
1. The starter window in Lo-fi and House, 60 s each, on **laptop speakers and on a phone**. Pass: bass is audible, nothing clips.
2. The densest daily-commission window. Pass: the chord change rate feels like a real song, about 1 per slot.
3. A 1-pane window and an old gallery save. Pass: both load and the band plays.
4. Toggle every layer and press Drop 5 times. Pass: every change lands on the bar.
5. Press Variation through all 4 feels. Pass: Itai would keep each one.
6. BPM at 60 and at 160, 2 and 4 bars. Pass: no voice stealing or clicks.

## Engineer spec
Steps 1–16 per bar. A digit is velocity ×10, `.` is silent. Bar B of a feel is used on bars 2 and 4.

### Lo-fi: 82 BPM, 16th swing 60% (off 16ths play 0.2 step late)
```
step    1 . . . 5 . . . 9 . . . 13. . .
Kick A  9 . . . . . . . . . 8 . . . . .
Kick B  9 . . . . . . 5 . . 8 . . . . .
Snare   . . . . 9 . . . . 2 . . 9 . . 3
Hat     7 . 4 . 7 . 4 . 7 . 4 . 7 . 4 3
Fill    (last bar, 13-16) snare 9 . 5 7, no kick after 11, no hat on 16
```
- **Bass:** step 1 root, 6 steps long, velocity 0.85. Step 11 root, 3 steps long (locks to the kick). Step 15, only if the next slot changes chord: an approach note (the scale or chromatic neighbour of the next root), 2 steps long, velocity 0.6. Otherwise step 15 plays the octave. If a chord change lands mid-bar, the bass plays the new root on that slot's first step.
- **Chords:** struck on each slot's first step, held to the slot end, velocity 0.55.
- **Arp** (Rhodes or pluck, gate 60%, velocity 0.35–0.45, at or above the chord's top note, no higher than MIDI 84):

| Step | 1 | 4 | 7 | 9 | 11 | 14 |
|---|---|---|---|---|---|---|
| Tone | R | 5 | 9 (or 8ve) | 3 | 7 | 5 |

### House: 124 BPM, 16th swing 54%
```
step    1 . . . 5 . . . 9 . . . 13. . .
Kick    9 . . . 9 . . . 9 . . . 9 . . .
Clap    . . . . 9 . . . . . . . 9 . . .   B: +3 on 16
OpenHat . . 7 . . . 7 . . . 7 . . . 7 .
Shaker  3 2 . 2 3 2 . 2 3 2 . 2 3 2 . 2
Rim (B) . . . 5 . . . . . . . 5 . . . .
Fill    clap 13-16 = 5 6 7 9, no kick on 16, crash/open hat on next beat 1
```
- **Bass** (offbeat, never on a kick step), velocity 0.8, 2 steps long:
  - A: steps 3, 7, 11, 15 = R, R, R, 8ve.
  - B: steps 3 R, 7 R, 8 8ve (velocity 0.6), 11 R, 14 5th, 15 R.
- **Chords:** stabs on steps 1, 4, 7, 10, 13 (a 3-3-3-3-4 pattern), gate 1.5 steps, velocity 0.7. Duck the chords bus 6 dB on every kick, 120 ms release.
- **Arp:** off by default. When on: 16th notes going up through the chord tones plus one octave, gate 50%, velocity 0.3, with 0.45 accents on steps 3, 7, 11, 15.

## Next step if approved
Write these changes into `docs/BAND_PLAN.md`: harmonic slots, intro, Drop and quantized toggles, the merged Arp and Chord Style, named feels, the bass voice, the beat-line grid, the M1 tests and these tables. Then update the `Groove` contract (`feel: number` replaces `seed` and `chordStyle`).
