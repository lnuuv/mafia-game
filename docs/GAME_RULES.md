# Game rules

## Factions and goals

| Faction | Goal |
|---|---|
| **Town** | Eliminate every member of the mafia. |
| **Mafia** | Reach parity with the remaining players (configurable: `win.mafiaWinsAtParity`), or eliminate the town. |
| **Independent** | Personal goals. The **Jester** wins by being voted out (optionally ending the game); the **Survivor** wins by being alive at the end. |

Lovers keep their own goals. A shared victory and "win as the last two alive" are optional variants.

## Phase flow

```
LOBBY → [ROLE_DISTRIBUTION] → ROLE_REVEAL → NIGHT → MORNING → DISCUSSION
      → ACCUSATION → DEFENSE → VOTING → ELIMINATION → NIGHT … → GAME_OVER
```

- **ROLE_DISTRIBUTION** happens only in moderator mode, where the moderator can assign roles by hand or randomly and must confirm before the reveal.
- **ROLE_REVEAL**: each player looks at their card in private and taps *I've seen my role*. In pass-and-play the phone goes round the table.
- **NIGHT**: roles wake **in order** (configurable): hypnotist, mafia, framer, sniper, avenger, guard, doctor, witch, detective, spy.
  - A step whose role is absent or dead still runs for a believable random-looking time (a "fake step"), so nobody learns who is missing.
  - A simultaneous flow, where everyone acts at once, is also available.
  - With `mafia.killParticipants: core_only` only the Mafia and the Boss choose the victim. When both are dead, the rest of the mafia team takes over the kill.
  - "Not the same player twice in a row" (nurse, guardian, hypnotist) means two nights running: after a night without that action the earlier target is allowed again.
  - Pass-and-play: every player takes a private turn with the phone. A detective with "immediate" results reads the result on their own turn (it counts the frames and hypnosis of the players who had the phone before them), then passes the phone on. Other private messages (spy, saved, hypnotized) show on the player's next private turn.
- **MORNING**: deaths are announced. What is revealed on death (nothing, the faction or the role) and whether the cause is announced are both configurable.
- **DISCUSSION**: a timed free debate.
- **ACCUSATION**: players accuse suspects. Reaching `accusationThreshold` puts a player on trial. With no accusations the game skips to night (or holds an open vote, if configured).
- **DEFENSE**: each accused player speaks in turn.
- **VOTING**: secret or public. The Mayor's vote can count double. Abstaining is optional. The rule is plurality or majority. A player with nothing to choose (the only accused, when abstaining is off) sits the ballot out instead of holding it up.
- **ELIMINATION**: the result and the reveal.

A win is checked after every death, and after a moderator revives a player. The host, director or moderator can pause, resume, end a phase early, or end the game. A night step does not wait for a player the moderator removed during it.

## Ties

`voting.tieBehavior` sets what happens on a tie:

| Value | Effect |
|---|---|
| `revote` | A new ballot between the tied players, up to `maxRevotes` times; after that, nobody is eliminated. |
| `defense_again` | The tied players defend again, then everyone re-votes. |
| `no_elimination` | Nobody is eliminated. |
| `random` | One of the tied players is chosen by the server's RNG. |
| `moderator` | The moderator picks (Mode 4 only; other modes fall back to `no_elimination`). |

## Night resolution order

1. Hypnosis: the target's ability fails tonight, and optionally they cannot vote tomorrow.
2. Frames.
3. Protections (doctor and guard).
4. Kills: the mafia, the sniper, the avenger, and the witch's poison. Protection cancels kills; the sniper can be set to ignore protection.
5. Reactive effects: lovers die of heartbreak.
6. Investigations (detective, spy). Results are delivered immediately or in the morning.

## Death

Dead players stay silent and watch. They cannot vote unless `voting.deadCanVote` is on. At game over every role is revealed (configurable).
