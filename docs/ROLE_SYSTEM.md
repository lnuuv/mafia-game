# Role, faction and status system

The engine keeps three concepts separate:

| Concept | Meaning | Where |
|---|---|---|
| **Role** | What a player *can do* (abilities, night step, uses). | `src/engine/roles/registry.ts` |
| **Faction** | Which side they win with: `mafia`, `town` or `independent`. Defaults come from the role and can be changed per game (`settings.factionOverrides`, or a moderator's `MOD_SET_FACTION`) within the role's `allowedFactions`. | `factionForRole()` |
| **Status** | A temporary or permanent condition on a player that never replaces their role or faction: `lover`, `protected`, `hypnotized`, `framed`, `cursed` (reserved). | `src/engine/statuses.ts` |

## Roles

| Role | Default faction (allowed) | Unique | Night step | Action(s) | Suggested from |
|---|---|---|---|---|---|
| Mafia | mafia | – | mafia (shared) | `mafia_kill` | 4 |
| Mafia Boss | mafia | ✓ | mafia (shared, breaks ties) | `mafia_kill` | 6 |
| Deceiver | mafia | ✓ | deceiver | `frame` | 7 |
| Hypnotist | mafia (mafia, town) | ✓ | hypnotist | `hypnotize` | 7 |
| Citizen | town | – | – | – | 4 |
| Detective | town | ✓ | detective | `investigate` | 4 |
| Nurse (doctor) | town | ✓ | doctor | `heal` | 4 |
| Guardian (guard) | town | ✓ | guard | `guard` | 5 |
| Witch | town | ✓ | witch | `witch_heal`, `witch_poison` | 6 |
| Sniper | town (town, mafia) | ✓ | sniper | `snipe` | 6 |
| Avenger | town | ✓ | avenger | `vigilante_kill` | 6 |
| Spy | town (town, mafia) | ✓ | spy | `spy` | 6 |
| Mayor | town | ✓ | – | double vote | 5 |
| Jester | independent | ✓ | – | wins if voted out | 6 |
| Survivor | independent | ✓ | – | wins if alive at the end | 6 |

Each role's rule options are in `settings.roleRules` (for example the detective's result mode, the doctor's self-heal limit, the witch's potions, the sniper's shots, the avenger's penalty, the spy's mode, the framer's duration, the hypnotist's vote block, the mayor's weight, and the jester ending the game).

## Lovers

- Lovers are created as a **status** linking two players (randomly at the start of the game, or by the moderator with `MOD_SET_LOVERS`).
- Each lover keeps their own role and faction. Cross-faction pairs are allowed (`lovers.allowCrossFaction`).
- If one lover dies, the other dies of heartbreak (`lovers.dieTogether`).
- Lovers can know each other (`lovers.knowEachOther`).
- By default they do **not** share victory. Variants: `sharedVictory` and `winIfLastTwo`.

## Visibility

`buildView` sends each viewer only what they are allowed to know:

- **Player**: their own role, faction and statuses. Mafia teammates are visible if `roleRules.mafia.knowTeammates` is on. They also see their lover (if allowed), their own night options and their own private results.
- **Pass-and-play device**: the private view of the current holder only, and only after the holder confirms they have the phone.
- **Director**: public information only.
- **Mode 3 host**: the same as any player, plus flow controls. Never sees admin data.
- **Moderator (Mode 4)**: the full admin view, covering every role, faction, status, night action, vote and private result.

## Adding a role

1. Add the id to `PRIMARY_ROLE_IDS` (and, if it acts at night, to `NIGHT_STEP_IDS`) in `src/engine/types.ts`.
2. Add a `RoleDefinition` with a handler (`nightOptions`, optional `validateNight`) in `src/engine/roles/`.
3. If it introduces a new action kind, add the effect in `src/engine/night/` and give it a slot in the resolution order.
4. Add rule options to `RoleRules`, `DEFAULT_ROLE_RULES` and `settingsSchema`.
5. Add the card image (`public/assets/cards/<id>.svg` plus a thumbnail in `thumb/`) and the `roles.<id>` texts in both `messages/ar.json` and `messages/en.json`. The i18n test fails if any key is missing.
6. Add engine tests.
