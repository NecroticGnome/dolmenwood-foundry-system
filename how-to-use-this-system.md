# How to use this system

- [General](#general)
- [Creating a character](#creating-a-character)
- [Rolls](#rolls)
- [Experience and levels](#experience-and-levels)
- [Inventory and encumbrance](#inventory-and-encumbrance)
- [Magic](#magic)
- [Traits](#traits)
- [Resting](#resting)
- [Combat](#combat)
- [Creatures](#creatures)
- [Effects](#effects)
- [The party](#the-party)
- [The party viewer](#the-party-viewer)
- [The dungeon tracker](#the-dungeon-tracker)
- [The calendar](#the-calendar)
- [Settings](#settings)
- [Pausing the game](#pausing-the-game)
- [Converting an OSE world](#converting-an-ose-world)
- [For module and macro developers](#for-module-and-macro-developers)

## General

This system implements the Dolmenwood rules for Foundry VTT. It includes the Kindreds and Classes compendiums and the free Quick-Start adventure. The [**Dolmenwood Premium Game**](https://foundryvtt.com/packages/dolmenwood-premiumgame) module adds the full setting: the books' journals, creatures, items, spells and roll tables.

Most of the Referee's tools are on the **Dolmenwood toolbar** in the scene controls on the left: the calendar, the dungeon tracker and the party viewer.

![The Dolmenwood toolbar, with the calendar (1), dungeon tracker (2) and party viewer (3) turned on](docs/images/referee-tools.webp)

1. The calendar, above the hotbar.
2. The dungeon tracker, at the top of the screen.
3. The party viewer, on the right.

## Creating a character

- Create a new Actor of type *Adventurer*.
- On the *Stats* tab, choose a kindred and a class from the drop-downs. This adds them to the character from the Kindreds and Classes compendiums, along with their traits.
- Roll or enter each ability score, and choose an alignment.
- Click the d20 next to HP to roll level 1 hit points (the class's hit die + CON), or type them in.
- With the premium module, click the d20 next to the name or the background to roll on the kindred's name or background tables.
- Drag equipment, spells, glamours and runes from a compendium or the Items directory onto the sheet.

![An adventurer's Stats tab](docs/images/adventurer-sheet.webp)

## Rolls

- Click the die next to an ability, save or skill on the *Stats* tab to roll it.
- As per the standard rules, only the Referee sees the results of Listen, Search and Detect Magic Checks. You can optionally turn this setting off (*Referee-Only Checks*) if you would like players to see the results as well.
- Custom skills can be added to every adventurer with the *Custom Skills* setting (a comma-separated list), and then added to a character with the *+* next to the skill list.
- Journal text can include clickable rolls:
  - `[Save vs Doom](save:doom)` rolls a save for the selected tokens. The saves are `doom`, `ray`, `hold`, `blast` and `spell`.
  - `[Strength check](ability:strength)` rolls an ability check for the selected adventurers. The abilities are `strength`, `intelligence`, `wisdom`, `dexterity`, `constitution` and `charisma` (or `str`, `int`, `wis`, `dex`, `con`, `cha`).
  - `[Listen](skill:listen)` rolls a skill check for the selected adventurers. The skills are `listen`, `search`, `survival` and the extra skills (`alertness`, `climbWall`, `decipherDocument`, `detectMagic`, `disarmMechanism`, `legerdemain`, `monsterLore`, `pickLock`, `stalking`, `stealth`, `tracking`). An adventurer without the skill is skipped.
  - `[2-in-6 to find it](chance:2)` rolls an X-in-6 chance. For another die, add it after a slash: `[1-in-3](chance:1/3)` rolls a 1-in-3 chance.
  - `@Treasure[C3]{the hoard}` rolls a treasure code to chat. You can also specify a quantity or dice formula: `@Treasure[2d6 R4]`. Treasure links are rolled by a module such as the [Dolmenwood Premium Game](https://foundryvtt.com/packages/dolmenwood-premiumgame). If no module registers a treasure resolver (see Module and Macro developers below) the link will only show its label.
  - You can add these links from the Dolmenwood drop-down (the Dolmenwood "D" logo) in the text editor's menu.

![The Dolmenwood drop-down in the text editor](docs/images/editor-links.webp)

## Experience and levels

- Click the *+* next to XP to add experience. The class's XP modifier is applied.
- When a character has enough XP, the level-up arrow lights up. Click it to go up a level. The new hit points are rolled and posted to chat.

![A character with enough XP to level up](docs/images/level-up.webp)

![The level-up roll in chat](docs/images/level-up-chat.webp)

## Inventory and encumbrance

- Everything a character carries is on the *Inventory* tab with coins tracked in their own section. Type a new amount of coins, or a relative change such as `+40` or `-50`.
- Items are either equipped or stowed. Use the icon on an item's row to move it between the two.
- Right-click an item to send it to chat, or to use it if it's a consumable or has charges.
- The *Encumbrance Method* setting chooses how load is counted:
  - *Weight (Full)*: every item and coin counts.
  - *Weight (Treasure)*: only treasure counts, once it passes the *Significant Load* percentage.
  - *Slots*: items take slots, with *Coins Per Slot* coins to a slot.
  - *Disabled*: no encumbrance.
- Speed drops as load goes up. Exhaustion is tracked on the same tab.
- Dragging gear from another actor you own moves it there, asking how many of a stack. A container brings its contents.
- With the [Item Piles](https://foundryvtt.com/packages/item-piles) module, items and coins can be dropped on the map, looted and traded. Items dragged out of a pile onto a sheet are taken from it. New piles are Vehicle actors, which hold coins.

![A fighter's inventory, with equipped and stowed items](docs/images/inventory.webp)

## Magic

- The *Magic* tab shows the kinds of magic the character's kindred and class can use: arcane spells, holy spells, fairy glamours and runes, and mossling knacks. A tab can also be switched on by hand, or by an effect.
- Drag spells onto the tab to learn them, then memorise (arcane) or prepare (holy) them into slots. Clicking a spell casts it and empties its slot.
- Holy spells granted at a shrine can be marked as a shrine spell, which needs no slot.
- Runes track their uses (once a day, once a week, and so on). Using a weekly or yearly rune adds a calendar note for the day it refreshes.
- Wands, rods, staves and scrolls: drag spells onto an item (any but foraged items and containers) to add the ability to cast from the *Items* tab of *Magic*. Items can have charges and optionally *Remove When Empty* will delete the item once it runs out of charges.
  - *Charges*: each casting uses one. Without charges, an item's spells can be cast any number of times. A consumable, such as a scroll, gets one charge for each spell dropped on it. Items without spells can have charges too, used from the *Inventory*.
  - *Rank* is how powerful the spell is. A spell-caster of any Level can cast any Rank from an item, and it uses no spell slot.
  - *Caster Level* is the Level the spells are cast at, or the caster's own if higher. It matters for spells whose range, duration or effect depends on Level. Wands and scrolls are usually 6, and rods and staves 8. Leave it at 0 to always use the caster's own.
  - The *Magic Items* tour shows how to make and use them: open *Tour Management* from the *Game Settings* tab of the sidebar.

![A cleric's Magic tab, with prepared and known spells](docs/images/magic.webp)

![The Items tab, with two scrolls](docs/images/magic-items.webp)

![A scroll's sheet, with its spell and charges](docs/images/item-spells.webp)

## Traits

The *Traits* tab lists the kindred's and class's traits. Traits with limited uses can be invoked from there, or shared to chat.

![A cleric's Traits tab](docs/images/traits.webp)

## Resting

Click the bed icon next to HP on the *Stats* tab to rest. An overnight rest restores 1 HP, and a full day of rest 1d3 HP. Resting also resets trait uses, and reminds spellcasters to memorise their spells.

## Combat

### Before combat

The Referee has four buttons at the top of the combat tracker:

- **Surprise Roll:** rolls 1d6 for each side. A side is surprised on a 1–2. If every creature the party faces is hidden, players see only the party's roll, and the Referee gets both privately.
- **Encounter Distance:** rolls 2d6 × 10 feet in a dungeon, or × 30 feet outdoors.
- **Reaction Roll:** rolls 2d6 plus a Charisma Modifier, and shows the monsters' reaction.
- **Morale Check:** rolls 2d6 against a morale score.

![The combat tracker, with the encounter roll buttons, the Party and Group A, and declarations](docs/images/combat-tracker.webp)

### Initiative

- Initiative is rolled by group, not by combatant. Friendly tokens join the *Party*, hostile tokens *Group A* and neutral tokens *Group D*. Use the group button on a combatant to move it to another group (Groups A–F).
- Roll a group's initiative with the die in its header. Players can roll for the party. Right-click the die to enter a roll by hand.
- If every combatant in a group is hidden, its initiative isn't shown to players in chat. The Referee gets the full result privately.
- The *Initiative Each Round* setting chooses what happens at the start of each Round: keep the rolls, clear them (the default), or roll again.
- **Add Party to Combat** adds the active party's members that have tokens on the scene.

### Declarations

Before initiative, each combatant can declare what they're doing with the declaration button on their row: casting a spell or using a fairy rune (*Magic*), or fleeing from melee (*Flee*). Glamours need not be declared and cannot be disrupted. The optional charge and parry declarations can be turned off with the *Optional Combat Rules* setting.

### The combat phase bar

Turn on the *Combat Phase Bar* setting (off by default) to show everyone a bar that steps through each Round in the order of the Player's Book. The combat tracker still works alongside it, and the bar follows when the tracker passes the turn to another side.

For a guided tour, click the question mark in the corner of the bar, or select *The Combat Phase Bar* from Tour Management. Referees and players get their own version. It uses an example fight and changes nothing in your world, and it works before the bar is turned on.

![The combat phase bar during the Party's movement, with the combat tracker and glowing tokens](docs/images/combat-phase-bar.webp)

- **Before combat**, the Referee sees the surprise, distance and reaction rolls, and can change which sides are surprised. Start the fight with **Begin Combat** on the bar, as declarations come before initiative.
- **Declarations:** players choose for their own characters, including *Nothing*. Everyone sees what each character is doing and who hasn't answered. The Referee can choose for anyone.
- **Initiative:** players can roll for their side. The Referee's button rolls for every side that hasn't. Tied sides can roll again, or resolve their actions simultaneously. With *Initiative Each Round* set to roll again, the rolls wait until declarations are done.
- **Each side acts**, highest initiative first: movement, missile attacks, magic, melee attacks. Its tokens glow in the group's colour. The die after a side's name is its initiative roll. Surprised sides cannot act in the first Round.
  - Point at a phase to see its rules. Declarations that matter in the phase are shown under the portraits, such as who is fleeing from melee, or whose spell or rune can still be disrupted.
- **Morale** comes last, only when a Morale Check is needed: the first time a combatant on a side is killed, and when half of the side has been killed or defeated. A creature encountered alone checks when it is first harmed, and at 1/4 or less Hit Points.
- To end the fight, use **End Combat** in the combat tracker.
- If a side joins mid-Round and rolls higher than the side that is acting, the bar shows its actions as already done. Step back to let it act.
- A player's Declare and Roll buttons are highlighted until they have been used, and the bar is outlined while that player's side acts.
- Point at a portrait to highlight its token, or click it to ping. Drag the bar by its handle to move it, and double-click the handle to put it back.
- If the bar is in the way, collapse it to one small row with the arrow at its end. Players can still declare and roll from it, and the Referee can still step on and make Morale Checks. Each user's choice is remembered.

Players aren't shown hidden combatants, or what creatures declare, on the bar or in the combat tracker.

Each user can turn off the glow (*Glow Around the Acting Side*) and stop the declarations opening by themselves (*Open Declarations Each Round*). While the bar is on, Reaction Rolls and Morale Checks are shown to the Referee only, unless *Private Reaction Rolls and Morale Checks* is turned off.

### Attacking

- Click the sword (melee) or bow (missile) next to *Attack* on the *Stats* tab. This opens the attack panel.
- Choose the weapon, the kind of attack (normal, charge or push), any modifiers (backstab, two weapons, and so on) and a bonus or penalty. Then roll attack and damage together, or only one of them.
- **Save as Macro** puts the attack, with all its options, on the hotbar.
- Target a token before attacking to roll against its AC. With *Auto-Calculate Missile Range* on, the range comes from the distance to the target.
- The damage card has buttons to apply the damage to the selected tokens: full, half, double, or adjusted for cold iron against fey. With *Auto-Apply Damage* on, a hit applies its damage to the target automatically.
- Creatures at 0 HP are marked defeated (*Auto-Mark as Defeated at 0 HP*) and their XP is added to the active party's XP pool (*Auto-Add Kills to the Party XP Pool*).

![Reaction, morale and chance rolls, and an attack against a target, in chat](docs/images/chat-rolls.webp)

## Creatures

- Creature sheets have attacks, saves and morale. Click the morale icon to roll it.
- With *Randomize Creature HP* on, every unlinked token placed on a scene rolls its own hit points.
- The **Hoard** and **Possessions** fields open a treasure window. Drop a roll table, [macro](#treasure-macros) or other document onto an entry to add it, and click the dice to roll the treasure to chat.
- **Import Statblock**, at the top of the Actors directory, turns a pasted Dolmenwood or OSE stat block into a Creature actor.
- Horses and vehicles have their own sheets.

![A redcap's creature sheet, with a double attack and a special attack](docs/images/creature-sheet.webp)

![The Import Creature Statblock dialog](docs/images/creature-importer.webp)

## Effects

- Adventurers and items have an *Effects* tab. An item's effects apply when it's equipped, or while it's carried.
- An effect can change ability scores, saves, AC, attack and damage, speed, skills, spell slots, encumbrance and the XP modifier.
- Effects can last a number of rounds, turns, hours or days, until a rest, until the next day, or for ever.
- A weapon damage effect can add *Bonus Dice*, such as 2d6, to each damage roll. For a sword that burns for 1d6 rounds, add the effect to the character, choose the weapon's type, and enter the rounds you rolled. For dice that are always on, use the weapon's *Damage Formula*.
- An effect can have several parts. Use the arrows and *+* in the effect's details to move between them and add more.
- The *Advanced* mode can target any value on the character by its data path.

![A character's Effects tab, and an effect that adds 1 to attacks and saves for 6 rounds](docs/images/effects.webp)

## The party

A **Party** actor holds the party's members, a shared stash of gear and coins, and an XP pool. Create one from the Actors directory, or with **Create Party** in the party viewer. For a guided tour, choose **Tour This Sheet** from the party sheet's window menu, or start *The Party Sheet* from Tour Management (GM only). The Tour uses an example party and changes nothing in your world.

![The party sheet, with four members](docs/images/party-sheet.webp)

- **Members:** drag adventurers, creatures and horses from the Actors directory onto the *Members* tab, or select their tokens and click **Add Selected** in the party viewer. Members are sorted by name: players, then retainers, mounts and creatures. Drag a card to set your own order, and click **Sort by Name** to go back.
- **Stash:** drop treasure, gear and coins onto the *Stash* tab. Players drag gear from the stash onto a character they own, and use **Take Coins** and **Give Coins** to move coins. Dragging gear onto the party adds it to the stash.
- **Padlock:** click the padlock beside the party's name to stop players taking from the stash, or to let them again. They can always give to it.
- Every move posts a chat card saying who moved what.
- Only the GM can change the party's stash, coins, XP pool and members. Players see the party. A player who has Owner permission to the Party Actor (the default is Observer permission) can also move its token and edit its notes. Note: Owners see any *secret* text in the notes.
- **Divide Coins** shares the stash's coins between the party's adventurers by loot share. Coins that can't be split stay in the stash, unless you tick **Swap leftovers for smaller coins**.
- **Typing amounts:** in the stash's coins and the XP pool, the GM can type a new amount, or a change such as `+40` or `-50`.
- **XP pool:** add to it by hand by dropping creatures onto it, with **Convert Treasure to XP**, or automatically when creatures are defeated. **Divide XP** shares the pool between the adventurers by XP share and their XP bonus. XP that doesn't divide evenly stays in the pool.
- **Convert Treasure to XP** gives 1 XP per 1 gp of treasure not counted yet, in the stash and on the adventurers. It lists what it found and asks first, then marks that treasure as counted.
- Retainers take the XP and loot share set on their sheet's *Settings* tab.
- A world can have several parties. If there's only one, it's the active party. Otherwise the GM picks the active party in the party viewer or with **Make Active** on its sheet.

## The party viewer

- Turn it on with the party button on the Dolmenwood toolbar. It shows the active party's members.
- With several parties, the GM chooses the active one from the list at the top.
- Select tokens and click **Add Selected** to add them to the active party.
- **Divide XP** and **Divide Coins** share out the active party's XP pool and coins.
- **Open Party Sheet** opens the active party.

![The party viewer](docs/images/party-viewer.webp)

## The dungeon tracker

- Turn it on with the dungeon button on the Dolmenwood toolbar. It sits at the top of the screen and counts 10-minute turns as world time passes, or when you click **Next Turn**.
- In its settings, choose how often to check for wandering monsters, the chance (X in Y), an encounter table to roll on, and how often the party must rest.
- The encounter table list shows roll tables whose names start with **Encounter Table:** (ignoring case). To add your own table to the list, name it in a similar way (e.g. `Encounter Table: My Awesome Options`). To also list tables with another prefix (e.g. `Random Happenings:`) you can use the *Extra Encounter Table Prefix* Setting.
- It tracks torches, lanterns and candles as they burn down, and any other timers you add. A timer can be visible to everyone or to the Referee only.
- **Torch**, **Lantern** and **Candle** ask which character carries the light. Their token is lit until the timer ends. Then a torch, oil flask or candle is taken from the character. Pausing the timer puts the light out. Choose *No token* for a plain timer. A candle gives only dim light in a 5′ radius, for 1 hour. A Party's token can carry a light too, using the stash's torches, oil and candles.
- Right-click a token to light or put out its torch, lantern or candle from there. Players can do this for their own characters with the *Players Light Their Own Torches, Lanterns and Candles* setting on, and for a Party they own unless its padlock is closed. In perilous situations, roll the 2-in-6 chance to light it first.
- The colours and animations are in the system's settings. If you use a module for managing torches, lanterns, candles, or light, turn off *Torches, Lanterns and Candles Light Tokens* so fuel isn't used up twice. The buttons are still shown and will start plain timers.
- When a lot of time passes at once, such as after an overnight rest, it asks whether to clear, pause or process the missed turns.

![The dungeon tracker](docs/images/dungeon-tracker.webp)

## The calendar

- Turn it on with the calendar button on the Dolmenwood toolbar. It sits above the hotbar.
- It shows the Dolmenwood date and time, with the day of the week, holidays, the moon, sunrise and sunset.
- The Referee can advance time by 10 minutes, an hour or 8 hours, set the date and time, and set the current unseason.
- **Roll Weather** rolls the season's weather, and its effects on travel. With *Auto Weather* on, the weather is rolled each day.
- The Referee can click the weather to pick it from the season's table.
- Calendar notes can be added to any day, for everyone or for the Referee only, and can repeat weekly, monthly or yearly. Click a note to read or edit its details.

![The calendar, with the date, time, season and moon](docs/images/calendar.webp)

## Settings

- **Colour Theme:** a dozen themes inspired by the books, plus a high-contrast theme. *Apply Theme to Interface* also recolours Foundry's own interface. Both are set per player, unless the GM turns on *Force Theme for All Players*.
- **Hide Journal Art:** hides the books' artwork in the Dolmenwood journals. Set per player.
- **Show Welcome Message:** shows the welcome dialog on load.

The combat, encumbrance and creature settings are described in their sections above.

![Four of the colour themes](docs/images/themes.webp)

## Pausing the game

![Custom pause indicator sign](docs/images/pause.webp)

The stone sign with a skull and the word **Timeout** is a custom pause indicator for Foundry VTT. The game is paused while it shows and players can't move their tokens. Press **Space** as the GM to pause or unpause the game.

## Converting an OSE world

There are two macros in the `scripts` folder that export your OSE world content and import it into a Dolmenwood world.

1. In your OSE world, add and run [the export macro](https://github.com/NecroticGnome/dolmenwood-foundry-system/blob/main/scripts/ose-export-macro.js). It downloads a `.json` file.
2. In your Dolmenwood world, add and run [the import macro](https://github.com/NecroticGnome/dolmenwood-foundry-system/blob/main/scripts/ose-import-macro.js), and choose that file.

This converts the actors and items in your world to the Dolmenwood format, and imports its scenes and journals.

- The export only includes what's in your world, **not compendiums**. Import any compendium content you want to keep before exporting.
- Image paths are kept as they are, so removing the OSE system or its assets breaks the portraits and tokens of imported actors.

## For module and macro developers

### The API

The system exposes an API at `game.dolmenwood`, available from a module's `init` hook onward. 


| Member                                                   | Description                                                                                                           |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `rollReaction(chaMod = 0)`                               | Rolls 2d6 + CHA modifier and posts it to chat. Returns `{ roll, total, category }`                                    |
| `rollSurprise(combat = game.combat)`                     | Rolls 1d6 for each side (surprised on 1–2). Returns `{ friendly, hostile }`, each `{ roll, surprised }`               |
| `rollMoraleCheck(morale)`                                | Rolls 2d6 against a morale score. Returns `{ roll, morale, passed }`                                                  |
| `rollEncounterDistance(environment = 'dungeon')`         | Rolls 2d6 × 10 ft (`'dungeon'`) or × 30 ft (`'outdoors'`). Returns `{ roll, multiplier, distance }`                   |
| `rollChance(target)`                                     | Rolls an X-in-6 check (succeeds on `target` or less) and posts it to chat                                             |
| `rollSaveForControlled(saveKey, bonus = 0)`              | Rolls a save (`doom`, `ray`, `hold`, `blast`, `spell`) for each controlled token                                      |
| `getReactionCategory(total)`                             | The reaction for a 2d6 reaction total                                                                                 |
| `findRollTable(name, { quiet })`                         | Finds a roll table by name, or by its original name if Babele translated it, in the world or a compendium             |
| `drawFromTable(name)`                                    | Draws from a table by name and posts it to chat. Returns the result text, or `null`                                   |
| `drawFromTableSilent(name)`                              | Draws without a chat message. Returns the result text, or `null`                                                      |
| `worldTimeToCalendar(worldTime)`                         | Converts world time to `{ year, monthKey, monthIndex, day, dayOfYear, hour, minute }`                                 |
| `calendarToWorldTime(year, monthKey, day, hour, minute)` | Converts a date back to world time                                                                                    |
| `getSeason(monthKey)` / `getDaylightHours(monthKey)`     | The season, and the daylight hours, for a month                                                                       |
| `getDayName(monthKey, day)`                              | `{ name, isWysenday }`. A weekday key such as `'colly'`, or the wysenday's name                                       |
| `getHoliday(monthKey, day)`                              | The holiday's name, or `null`                                                                                         |
| `getMoonForDay(dayOfYear)`                               | `{ moon, phase, phaseIcon }`. `phaseIcon` is the filename of the system's moon art                                    |
| `importCreatureStatblock(text, format = 'dolmenwood')`   | Parses a stat block (`'dolmenwood'` or `'ose'`) and creates a Creature actor, which it returns                        |
| `openCreatureImportDialog()`                             | Opens the stat block import window. Resolves when it closes, returning the created actor or `null`                          |
| `getUnseason()`                                          | The active unseason's key, or `null`                                                                                  |
| `getWeather()`                                           | Today's weather: `{ text, originalText, effects, roll }`. `originalText` is the text before translation               |
| `executeMacroAttack(macro)`                              | Runs an attack macro saved from the attack panel. Called from the macro as `game.dolmenwood.executeMacroAttack(this)` |
| `isReady`                                                | `true` once the system has finished its ready work                                                                    |


For example, a macro that rolls a save vs Doom for the selected tokens:

```js
game.dolmenwood.rollSaveForControlled('doom')
```

### Creating characters

Adventurer actors have methods for building a character, such as from a module's character creator. The rolls update the actor and post to chat.

| Method                             | Description                                                                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `setKindred(id, { autoRoll })`     | Sets the kindred by its `kindredId`. `autoRoll: false` skips the *Auto Roll Abilities and Details* setting                                    |
| `setClass(id, { autoRoll })`       | Sets the class by its `classId`, and the kindred too for a kindred-class                                                                      |
| `rollAbilities()`                  | Rolls 3d6 for each ability not yet set. Returns the rolled scores, such as `{ strength: 12 }`                                                 |
| `rollCharacteristics()`            | Rolls age, lifespan, height, weight, birthday, background and appearance. Returns them, or `null` without a kindred                           |
| `rollName(group)`                  | Rolls a name. `group` is one of the kindred's `system.nameRollGroups`, or the first if not given. Returns the name, or `null`                 |
| `rollHitPoints()`                  | Rolls level 1 hit points, replacing the current ones. Returns `{ hp, die }` (`die` is before CON), or `null` without a class or above level 1 |

Pass `autoRoll: false` when creating the actor to skip that setting's ability rolls:

```js
const actor = await Actor.create({ name: 'New Character', type: 'Adventurer' }, { autoRoll: false })
await actor.setKindred('human', { autoRoll: false })
await actor.setClass('fighter')
await actor.rollAbilities()
await actor.rollHitPoints()
```

### The `dolmenwood.ready` hook

Foundry doesn't wait for async `ready` handlers, so a module's `ready` hook can run before the system has finished preparing its data. When it's done, the system sets `game.dolmenwood.isReady` and fires `dolmenwood.ready`, with `game.dolmenwood` as the argument.

```js
Hooks.once('dolmenwood.ready', async api => {
  const table = await api.findRollTable('Wandering Monsters')
  if (table) await table.draw()
})
```

### Adding tools to the Dolmenwood toolbar

- **`CONFIG.DOLMENWOOD.extraTools`:** tools that don't change. Set them once in your module's `init` hook.
- **The `getDolmenwoodTools` hook:** called with the toolbar's tools each time it renders. Use it for tools that depend on current state, such as a toggle's `active` value or a permission check.

```js
// A button that doesn't change
Hooks.once('init', () => {
  CONFIG.DOLMENWOOD.extraTools.myTool = {
    name: 'myTool', title: 'My Tool', icon: 'fa-solid fa-star',
    button: true, onChange: () => {}
  }
})

// A toggle that reflects a setting
Hooks.on('getDolmenwoodTools', tools => {
  tools.myToggle = {
    name: 'myToggle', title: 'My Toggle', icon: 'fa-solid fa-eye', toggle: true,
    active: game.settings.get('my-module', 'enabled'),
    onChange: (event, active) => game.settings.set('my-module', 'enabled', active)
  }
})
```

### Treasure macros

A macro in a creature's treasure runs once when the treasure is rolled, with:

| Variable   | Value                                                  |
|------------|--------------------------------------------------------|
| `actor`    | The creature                                           |
| `token`    | Its token on the scene, or `null`                      |
| `speaker`  | Chat speaker data for the creature                     |
| `quantity` | The result's rolled quantity (1 when blank)            |

Return a HTML string to show it on the treasure card or a document to automatically link to it.

### Custom classes and kindreds

A module can add classes and kindreds without any code. Put the Class and Kindred items in an Item compendium labelled **New Player Options**, and they appear in the character sheet's Kindred and Class drop-downs. Kindreds and classes in the world's Items directory appear too. The system's own compendiums take priority when an id matches.

Start from a copy of a system class or kindred. Set a unique `classId` or `kindredId`. The drop-down shows the `DOLMEN.Classes.<classId>` or `DOLMEN.Kindreds.<kindredId>` translation if there is one, and the item's name if not. A class with `requiredKindred` set is a kindred-class: its traits replace the kindred's. A class's *Capabilities* is a short list of abilities for its card in the Premium Game module's character creation wizard (without that module it isn't shown anywhere).

#### Traits

Traits are JSON on the item's *Traits* tab, in lists named `active`, `passive`, `info` and `restrictions`. The list a trait is in only affects its order on the character's Traits tab; its `traitType` decides what it does.

```json
{
  "active": [
    { "id": "myBoon", "nameKey": "Boon", "descKey": "Once a day, roll 2d6.", "traitType": "active",
      "rollable": true, "rollFormula": "2d6", "maxUses": 1, "usageFrequency": "DOLMEN.Traits.OncePerDay" }
  ],
  "passive": [
    { "id": "myHardy", "nameKey": "Hardy", "descKey": "+1 to saves vs Doom.", "traitType": "adjustment",
      "adjustmentType": "static", "adjustmentTarget": "saves.doom", "adjustmentValue": 1 }
  ]
}
```

Every trait has:

| Field              | Meaning                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `id`               | Unique. Uses and selections are stored by it. A kindred and a class trait with the same id apply once        |
| `nameKey`          | The name: a translation key from your module's lang file, or plain text                                     |
| `descKey`          | The description: a translation key from your module's lang file, or plain text                              |
| `traitType`        | One of the types below                                                                                      |
| `minLevel`         | Optional. Below this level the trait is hidden and its adjustments don't apply                              |
| `hideFromTraitTab` | Optional. `true` to apply the trait without listing it                                                      |

Fields a trait's type doesn't use are ignored.

#### Trait types

**`info`**: text only.

**`active`**: something the character does.

| Field                                | Meaning                                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `rollable`, `rollFormula`            | Adds a button that rolls the formula to chat                                                               |
| `rollTarget`                         | Makes the roll an X-in-6 chance: it succeeds on this number or less                                        |
| `maxUses`                            | Uses per day. Resting resets them                                                                          |
| `usesPerLevel`                       | `true` for one use per level, instead of `maxUses`                                                         |
| `usesProgression`                    | `[{ "minLevel": 1, "value": 1 }, { "minLevel": 5, "value": 2 }]`, instead of `maxUses`                     |
| `usageFrequency`                     | The label beside the uses, such as `DOLMEN.Traits.OncePerDay`                                              |
| `requiresSelection`, `selectionType` | A choice on the Traits tab. Only `"combatTalents"` (`"multi"`) and `"holyOrder"` (`"single"`) can be used  |
| `unlockLevels`, `hintKey`            | The levels a choice is gained at, and a hint shown until all are                                           |

The options of a choice are other traits with `"parentTrait"` set to the same name (`combatTalents` or `holyOrder`). They take effect only when chosen.

**`adjustment`**: a bonus or penalty, set by `adjustmentType`.

- **`static`**: always on. Adds `adjustmentValue` to `adjustmentTarget`, which is one of:
  - `ac`, `attack`, `attack.melee`, `attack.missile`
  - `hp.max`, `speed`, `magicResistance`, `xpModifier`
  - `saves.doom`, `saves.ray`, `saves.hold`, `saves.blast`, `saves.spell`
  - `abilities.<ability>.score`, `abilities.<ability>.mod`
  - `skills.<skill>`
- **`skillOverride`**: sets the skills in `adjustmentTargets`, such as `["skills.listen"]`, to `adjustmentValue` when that is better than the class's.
- **`rollOption`**: a toggle offered when rolling `adjustmentTarget`. That's one of `attack`, `attack.melee`, `attack.missile`, `saves.all`, `saves.<save>`, `abilities.<ability>` or `skills.<skill>`.
  - `adjustmentValue` is the bonus, and `damageValue` adds damage to attacks.
  - `adjustmentCondition` is shown as when it applies.
  - `rollOptionDefault: true` starts it ticked.
  - Options sharing an `exclusiveGroup` can't be ticked together.
  - `extraRollOptions` adds alternatives: `[{ "id", "nameKey", "value", "exclusiveGroup" }]`.
- **`info`**: a reminder shown with `adjustmentCondition`. Nothing is applied.

Any adjustment can scale by level with `adjustmentProgression`, `[{ "minLevel": 1, "value": 1 }, ...]`, in place of `adjustmentValue`. `requiresNoHeavyArmor: true` turns it off in medium or heavy armour. `customText: true` adds a text box to the trait, such as for a weapon's name, with `customTextHintKey` as its placeholder.

`<ability>` is one of `strength`, `intelligence`, `wisdom`, `dexterity`, `constitution` or `charisma`. `<skill>` is one of `listen`, `search`, `survival`, or an extra skill such as `detectMagic`.

**`naturalWeapon`**: replaces Unarmed in the attack menu. `damageProgression` is `[{ "minLevel": 1, "damage": "1d4" }, ...]`, and `iconPath` is an image for the attack.

**`alignmentRestriction`**: `allowedAlignments` limits the alignment drop-down, such as `["lawful", "neutral"]`.

**`sizeRestriction`**: text only. A character's size comes from their kindred.

One trait works by its `id` rather than its type: any trait with the id `instrumentsAsWeapons` adds *Musical Instrument* (1d4, melee) to the attack menu, alongside Unarmed. The woodgrue's is an `info` trait.

### Module settings

Settings on `CONFIG.DOLMENWOOD` that a module can change within its `init` hook.

| Setting                | Default                               | What it does                                                                                                                                        |
| ---------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extraTools`           | `{}`                                  | Tools for the Dolmenwood toolbar (see above)                                                                                                        |
| `wildernessEncounter`  | `null`                                | Provides the wilderness encounter roll for the system's features, such as the Travel Procedure. Without it they fall back to a bare encounter check |
| `maxLevel`             | `15`                                  | The highest adventurer level                                                                                                                        |
| `maxExtraSkills`       | `6`                                   | How many skills a character can add beyond their class skills                                                                                       |
| `extraSkills`          | `['detectMagic', ...]`                | The skills that can be added                                                                                                                        |
| `weatherTableNames`    | `{ winter: 'Weather — Winter', ... }` | The roll tables the daily weather is rolled on, by season and unseason                                                                              |
| `gettingLostTableName` | `'Consequences of Getting Lost'`      | The roll table rolled when the party gets lost, if one by that name exists                                                                          |
| `treasureResolvers`    | `[]`                                  | Functions that roll treasure codes (C3, R4, M2, gems, ...) for creature treasure and `@Treasure` links                                              |
| `treasureExtras`       | `{}`                                  | Extra treasure buttons beside a creature's Possessions or Hoard                                                                                     |
| `migrations`           | `[]`                                  | One-off updates to a world's data, run when the world's data is older than your module                                                              |

**`wildernessEncounter`** is an object with two functions. The system calls them through `game.dolmenwood.getWildernessEncounterChance()` and `game.dolmenwood.rollWildernessEncounter()`.

```js
CONFIG.DOLMENWOOD.wildernessEncounter = {
  // The current location's Lost/Encounters X-in-6 chance, or null when the location is unknown
  chance: async ({ time }) => 2, // time: 'day' or 'night'
  // Rolls the whole encounter, check included, and posts it to chat. Anything not given
  // (hex, weather, time) comes from the game
  roll: async ({ time, travel, fire, poorVisibility, chance }) => {} // travel: 'road' or 'wild'
}
```

**`maxLevel`** can be raised for adventurers above level 15, but the classes' progression tables (XP, attack, saves, skills, spells and glamours) run to level 15. Extend them on the class items as well, or levels above 15 will be missing those values.

**`treasureResolvers`** are tried in order by `game.dolmenwood.rollTreasure()`, which uses the first non-empty result. Return `{ html: '' }` for a value you don't respond to, and `unshift` instead of `push` to take precedence.

```js
CONFIG.DOLMENWOOD.treasureResolvers.push(async (value, { actor, quantity }) => {
  if (value !== 'X1') return { html: '' }
  return { html: `<b>X1:</b> ${quantity ?? 1} silver spoons` }
})
```

**`treasureExtras`** buttons roll a fixed list of treasure entries, in the same shape as a creature's own treasure:

```js
CONFIG.DOLMENWOOD.treasureExtras.pockets = {
  label: 'Pocket contents', icon: 'fa-solid fa-hand', kind: 'carried', // or 'hoard'
  show: actor => actor.system.intelligence === 'sentient', // optional
  entries: [{ chance: 2, chanceIn: 6, results: [{ quantity: '1d6', type: 'coins', value: 'sp', label: '' }] }]
}
```

**`migrations`** run once on the active GM's client after `ready`, oldest version first. Any migration whose `version` is newer than the stored value gets run. Ensure migrations are safe to `run` multiple times. Helpers are on `game.dolmenwood.migrations`, such as `fillCreatureTreasure()`, which copies treasure into world creatures from its source compendium creature.

```js
CONFIG.DOLMENWOOD.migrations.push({
  id: 'my-module.fill-treasure', // unique; start it with your module's id
  package: 'my-module', // use "dolmenwood" if you are wanting to migrate data based on the system's version
  version: '1.2.0', // the version of the package that adds this migration (any version earlier than this will run the migration)
  run: () => game.dolmenwood.migrations.fillCreatureTreasure()
})
```
