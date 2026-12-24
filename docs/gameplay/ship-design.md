# Ship Design

Ships in HYPERION are procedurally-generated and can be purchased, modified by
players, or built from scratch using the ship designer. The system HYPERION uses
is heavily inspired by Endless Space 2 and Starfield - a sort of fusion of the
two. As in Starfield, a ship is assembled in 3D from large pieces. As in Endless
Space 2, those pieces carry typed slots that are filled with modules.

A ship is designed in three layers:

| Layer                    | What the player does                                                    | What it decides                                     |
| ------------------------ | ----------------------------------------------------------------------- | --------------------------------------------------- |
| [Sections](#sections)    | Connects, stretches and shapes the large pieces of hull.                | Silhouette, mass, enclosed volume and hull surface. |
| [Modules](#ship-modules) | Fills each section's slots, connects the modules and sets how they run. | What the ship can do, and what fails together.      |
| [Finish](#finish)        | Chooses style, colours, markings and lights.                            | Looks only.                                         |

The rest of the system follows from a few principles:

- **The players' ship is simulated in as much detail as a flight simulator's
  aircraft**, and so is any ship it is fighting. Others use the same parts and
  limits, worked out more simply until they are close. A module is a real
  machine with its own supplies, controls, limits, procedures and ways of
  failing. Designing a ship means deciding how they work together. The designer
  should feel a little intimidating at first, and rewarding to learn.
- **Everything is visible, and little is required.** The designer shows the
  whole machine from the start. Whatever the game has decided is marked `AUTO`
  and works. A crew takes over as much as it wants.
- **What you see is what it does.** Engines, radiators, weapons and sensors show
  on the hull, and where they sit matters. Decoration never affects performance.
- **Strengths come from the design.** Ships don't receive flat bonuses. A ship
  accelerates hard because it has a lot of thrust for its mass, and reaches far
  because it carries a lot of propellant and uses it well.
- **From Medium up, every size takes about the same number of choices.** Bigger
  ships have bigger modules, not thousands of them. Smaller ones take fewer.
- **Generated and player-built ships use the same parts and rules.** Any ship
  the players meet could be built by a crew with access to its parts.

[Ship Modules in Detail](ship-modules.md) describes the machines themselves. A
**design target** is a number chosen for play, to be adjusted by playtests.

## Registering a New Ship

The game typically starts docked at a shipyard, with the crew registering a new
ship. That takes only four decisions: a **faction** (one of the game's
procedurally-generated human factions, or none), a [class](#ship-classes),
picked by the captain, one of **three ships** of that class, and a **name**.

Outside creative play, the crew has a budget set by the faction that backs it,
or a smaller one if it is unaffiliated. A later version may make this a setting.
A first ship is usually Tiny or Small. The crew can compare the shipyard's three
offers side by side, ask for three more, choose another class or size, or open
one in the [ship designer](#the-ship-designer). A faction's ship is on loan
until it is paid for, so it can't be sold or stripped, and abandoning it makes
enemies.

The ship is handed over ready to leave, on the dock's power, with every module
running itself. A crew that wants to meet its machines first can take the
**commissioning checklist**, in which each station starts its own from cold,
safely at the dock. One command does it all instead. A single player holds every
station and approves their own refits.

A faction has several **shipbuilders**, each with its own style and models of
module, and a **shipyard** sells what they make. A crew has **access** to
whatever it can buy there, has salvaged, or has been granted.

## The Bridge and Crew

Players never walk around inside the ship. They are its bridge crew, and the
room they are playing in is the bridge. The
[rest of the crew](#the-simulated-crew) is simulated.

The bridge still has a real place in the ship. It is a module with a position,
and the Window panel looks out from there. A bridge at the hull has shuttered
windows, which need no power and can't be jammed, but it is exposed to fire. One
buried deep in the ship is better protected, but its Window panel is dark, so
the crew relies on the cameras and the Main Viewer. Every bridge is an armoured
**capsule** with its own air, battery and suits, which gives a crew some warning
before it [loses its ship](#losing-a-ship).

A ship can carry one backup bridge (provisional, see
[Open Questions](#open-questions)), ideally far from the main one. A **conning
station** can fly the ship, jump and call for help. A **battle bridge** can also
fight, but needs more room, power and crew. Moving there takes about a minute if
people are already on watch and three if not (design targets), while the ship
holds its last orders. A carried craft's cockpit doesn't count as a bridge of
the ship that carries it.

The rest of the interior matters too, because its layout decides what is damaged
by a hit and where a fire spreads. The game generates decks, corridors and
bulkheads around the modules, so players never have to place doors or hallways.

### The Simulated Crew

The simulated crew is a mix of individuals and numbers. A handful of officers
and specialists have names, skills and histories, and everyone else is counted
as a number of people in each section. This works for a crew of five as well as
one of 100,000.

Crew can be injured, killed or recruited. They make repairs, fight fires and
work modules by hand, one emergency at a time for each repair party, and modules
without enough of them perform worse. A hit that breaches a section harms the
people inside it and [lets the air out](ship-modules.md#life-support). Only the
bridge and the repair parties have suits. Everyone else has to leave, and
[repairs there](ship-modules.md#making-repairs) go at half speed (a design
target).

### Who Runs the Machines

Nobody can run 50 modules by hand, so each can be left in `AUTO` (automatic) or
taken in `MAN` (manual). In `AUTO` a module runs safely, if not cleverly, with
no player needed. A machine in **overload** gives more than its normal limit for
a while, and wears faster. A machine that **trips** shuts itself down to prevent
damage.

|                                        | `AUTO`                                                                                                                                               | `MAN`                                                           |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Who works it                           | Simulated crew on watch, or one computer task.                                                                                                       | A player.                                                       |
| Limits                                 | Normal limits only.                                                                                                                                  | May use overload, for a time and at a cost.                     |
| Speed                                  | Every step of the procedure, in order.                                                                                                               | May skip any step the machine doesn't insist on.                |
| After damage                           | Falls back to a safe state and reports.                                                                                                              | Can re-route, isolate and improvise.                            |
| Never                                  | Picks a target, overrides a trip, or fires without an order. A standing order is enough to free point defence, the weapons that shoot down missiles. |                                                                 |
| If it loses its crew, computer or data | Holds its last safe state. For an engine, that is off.                                                                                               | A player at its panel can still command it, if data reaches it. |

Computers cost credits, take power and need large radiators for their heat. They
can't make repairs, fight a fire or work a module by hand.

The captain can set every module's state and priority at once by choosing a
[condition](ship-modules.md#ship-conditions) for the whole ship: _Docked_,
_Cruise_, _Quiet_ or _Battle_, or one the crew has made.

## Ship Sizes

Ships are sized from "tiny" to "gargantuan" by the volume their hull encloses,
tanks included. The other columns are typical values, not limits.

| Size       | Enclosed Volume         | Typical Length | Typical Loaded Mass      | Crew (up to) | Real-World Length                           |
| ---------- | ----------------------- | -------------- | ------------------------ | ------------ | ------------------------------------------- |
| Tiny       | Under 1,000 m³          | 10-40 m        | Under 400 t              | 10           | F-16 fighter (15 m)                         |
| Small      | 1,000-22,000 m³         | 40-110 m       | 400-9,000 t              | 100          | Visby-class corvette (73 m)                 |
| Medium     | 22,000-1.5 million m³   | 110-450 m      | 9,000-600,000 t          | 10,000       | Nimitz-class aircraft carrier (333 m)       |
| Large      | 1.5-30 million m³       | 450-1,200 m    | 600,000-12 million t     | 100,000      | 1.4 to 3.6 Nimitz-class carriers end to end |
| Gargantuan | 30 million-1 billion m³ | 1,200-4,000 m  | 12 million-400 million t | 100,000+     | O'Neill's "Model 2" space habitat (3.2 km)  |

These are design targets, for a hull about six times as long as it is wide. Mass
follows from the design: about 400 kg/m³ for a densely fitted ship, 100 to 200
kg/m³ for one that is mostly hydrogen tank (liquid hydrogen is only about 71
kg/m³), and more for one with heavy armour or a hold full of ore.

Crew follows from the modules fitted and how automated they are. The real
supertanker _Sirius Star_ was 332 m long and sailed with about 25 people, while
a Nimitz-class carrier of the same length carries about 6,000. Automation takes
computers, and leaves fewer hands when something breaks.

A refit can change a ship's enclosed volume by up to a quarter of the volume it
was _built_ with, even across the edge of a size. The limit doesn't add up over
several refits, and a ship that has lost sections can be rebuilt to it. Anything
bigger means trading the ship in or buying a new one.

### How Size Feels

|                | Smaller ships                                                                                     | Larger ships                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Acceleration   | High, limited by the engines, the crew and the gravity generator, and only for minutes at a time. | Low. Mass grows faster than the area available for engines.                       |
| Turning        | Quick.                                                                                            | Slow. Mass and its distance from the centre grow faster than the thrusters' push. |
| Heat           | More surface for each tonne, but hard acceleration and fighting make far more heat.               | Hard to shed. Volume grows faster than surface.                                   |
| Armour         | Thin for the same share of mass.                                                                  | Thick for the same share of mass.                                                 |
| Sensors        | Small apertures and a small [signature](#signature).                                              | See farther, but are seen from farther away.                                      |
| Usual shortage | Volume and mass.                                                                                  | A clear view of space for radiators, and time to turn or dodge.                   |

## Sections

A _section_ is a large piece of hull. It is the unit a ship is built from,
damaged by and broken into. Up to 24 of them, connected at their faces and along
their sides, form the ship's silhouette.

The kind of section decides which slots it has. These figures are design
targets. The rest of the volume is structure, passages and machinery:

| Section     | Purpose                                                           | Internal slots                                 | External slots                                         | Usable volume |
| ----------- | ----------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------ | ------------- |
| Integrated  | A whole small craft in one hull, up to 1,000 m³. Also a lifeboat. | Systems 2, Core 4, Crew 1, Cargo 2, Flexible 1 | Engine 2, Weapon 2, Radiator 2, Instrument 4, Access 1 | 60%           |
| Command     | The bridge, computers and sensors.                                | Systems 3, Flexible 1                          | Instrument 4, Access 1                                 | 60%           |
| Habitat     | Living space for crew and passengers.                             | Crew 3, Flexible 1                             | Instrument 1, Access 1                                 | 60%           |
| Cargo       | Holds, propellant tanks and craft bays.                           | Cargo 2                                        | Access 1                                               | 90%           |
| Engineering | Power generation, storage and shields.                            | Core 4                                         | Radiator 2                                             | 60%           |
| Drive       | Sublight engines and FTL drives.                                  | Core 1, Cargo 1                                | Engine 2, Radiator 1                                   | 60%           |
| Weapons     | Heavy weapons and their magazines.                                | Core 1, Cargo 1                                | Weapon 3, Radiator 1                                   | 60%           |
| Mission     | Whatever the ship's role calls for, such as mining or research.   | Flexible 2                                     | Instrument 1, Access 1                                 | 60%           |
| Frame       | Spines, trusses, wings and booms.                                 | None                                           | Any external 2                                         | None          |

Each section has:

- **A shape**, such as a cylinder, box, wedge or sphere.
- **Dimensions**, which can be stretched and tapered within limits. Stretching a
  section makes its slots larger, and never adds or removes one.
- **Structure**, light, standard or heavy, which sets how much acceleration,
  turning and landing it can stand. `AUTO` picks the lightest that will do.
- **Armour**, set by its material, thickness and layout. Solid armour stops
  shells and slugs. Spaced layers stop small, very fast fragments for less mass.
  It is set once for the ship, then changed for any section or side.

Any side can also carry heat shielding for entering an atmosphere, and a Frame
can carry wings and control surfaces. Sections can be rotated, copied as a
group, and mirrored across the centreline, which is on by default.

## Ship Modules

Ships are comprised of _modules_ installed into _module slots_ that, together
with the ship's sections, determine the look and characteristics of the ship.

_Internal_ slots are inside a section and share its usable volume. _External_
slots are on its surface. A module has one real size, and fits any slot of its
type that is large enough. The game divides a section's space between its slots
to suit what is fitted, and the player can change it. A module that no longer
fits after a change is set aside, never deleted.

A **mount** is a place where a module meets the hull. A set of thrusters,
cameras, landing legs, radiators, shield emitters or point-defence turrets is
one module in one slot, with a mount for each. The player or `AUTO` places each
mount on any section, facing its own way, and each is damaged by itself. A
module with a single mount sits on the section that owns its slot. Some internal
modules need an **opening** to themselves, such as a craft bay's door, an
airlock's hatch or a bridge's windows.

| Slot       | Location | Example Modules                                                                                                                                                                                                               | Panels                                                                                                        |
| ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Core       | Internal | Reactors, auxiliary power units (small generators that can start a dead ship), energy storage, heat sinks, FTL drives, shield generators, gravity generators, momentum wheels (which turn the ship finely without propellant) | Power, Thermal, FTL Planner, Route Planner                                                                    |
| Crew       | Internal | Quarters, life support, medical bays, radiation shelters, stores of oxygen, water and food                                                                                                                                    | Life Support, Endurance                                                                                       |
| Cargo      | Internal | Holds, magazines, propellant tanks, reactor fuel, spare parts, craft bays                                                                                                                                                     | Ship Inventory, Mass & Balance, Endurance, Hangar, Drone Camera                                               |
| Systems    | Internal | Bridge, backup bridge, computers, laboratories, workshops, ore processors                                                                                                                                                     | Window, Avionics & Data, Maintenance & Repairs                                                                |
| Flexible   | Internal | Any internal module                                                                                                                                                                                                           | As above                                                                                                      |
| Engine     | External | Main engines, sets of thrusters                                                                                                                                                                                               | Propulsion, Manoeuvre Planner, Primary Flight Display                                                         |
| Weapon     | External | Cannons, rail guns, missile launchers, torpedo tubes, energy weapons, point-defence batteries. Decoy launchers and jammers share these slots but aren't weapons                                                               | To be defined with combat                                                                                     |
| Radiator   | External | Fixed and folding radiators, one module for each coolant loop                                                                                                                                                                 | Thermal                                                                                                       |
| Instrument | External | Sets of cameras, navigation sets (star trackers and motion sensors), antennas and radios, tracking radar and lidar (radar that uses laser light), telescopes, mapping imagers, floodlights                                    | External Camera, Telescope, Mapping Imager, the maps' position fix, Primary Communications Panel, Link Status |
| Access     | External | Docking ports (which also carry power, coolant and propellant from the dock), airlocks, landing gear, fuel scoops, mining equipment                                                                                           | Refuelling, Trade / Barter Interface                                                                          |

The [panel system](../frontend/panel-system.md) is still being designed, so this
table only names panels defined so far. Every module also appears on the
Structure panel and in the Fault Log, and should eventually be operated from, or
at least shown on, a panel. Pumps, cables, breakers and valves have no slots.
They belong to the ship's [connections](#connections).

### What Every Module Defines

Each kind of module has
[one definition](ship-modules.md#what-every-module-defines), used by the
simulation, the panels, damage, the ship designer and the generator. It covers
the module's **body** (size, mass and mounts), its **connections** to supplies,
the **states** it can be in, its **controls**, its **readings and limits**, its
**performance**, the **stores** it uses up, its **faults**, its **procedures**,
the **crew** it needs, and its **trade-offs** against other models. The player
sees all of it as a **data sheet**, always in the same form, so that two can be
compared line by line and nothing is hidden.

### Modules and Ship Size

A bridge and its computers can only run so many separate machines, so the ship's
size caps how many modules can be fitted, however many slots its sections offer.
Slots over the cap stay empty. These are design targets, and the last five
columns are explained in the next two sections:

| Size       | Sections | Modules (up to) | Mounts (up to) | Options  | Power buses | Coolant loops | Propellant feeds | Data paths |
| ---------- | -------- | --------------- | -------------- | -------- | ----------- | ------------- | ---------------- | ---------- |
| Tiny       | 1-4      | 24              | 40             | About 6  | 1-2         | 2             | 1                | 1-2        |
| Small      | 3-8      | 40              | 80             | About 10 | 2           | 2-3           | 1-2              | 2          |
| Medium     | 5-14     | 50              | 120            | About 12 | 2-3         | 3-4           | 1-3              | 2          |
| Large      | 8-20     | 50              | 120            | About 12 | 2-4         | 3-4           | 1-3              | 2          |
| Gargantuan | 10-24    | 50              | 120            | About 12 | 2-4         | 3-4           | 1-3              | 2          |

One module can have up to 12 mounts. On larger ships a mount can be a cluster,
and a slot can hold a **group** of identical machines, such as a complex of
forty reactors. A group is run as one machine, whose output follows from how
many still work. It is harder to knock out, but does less for its mass, needs
more crew, and shares one set of connections, so a single cut line stops all
forty. A bridge can't be part of a group.

### Choosing Between Modules

Modules of the same kind should differ by trade-off, not just by being better. A
lighter reactor might run hotter, for example. Rare materials should give a
module a new ability instead of only improving its numbers. The main machines,
such as reactors and engines, also have two to four
[options](ship-modules.md#options), fixed at a shipyard.

### Connections

A module works only while it is supplied, through five networks:

| Network          | Carries                                                       | How many                                  | In flight the crew can                                       |
| ---------------- | ------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------ |
| Power buses      | Electricity from reactors and storage                         | 1-4, and one essential bus fed by storage | Join buses, open breakers, change what is switched off first |
| Coolant loops    | Heat to radiators and heat sinks, each at its own temperature | 2-4                                       | Isolate a leak, join loops, fill or dump a sink              |
| Propellant feeds | Propellant from tanks to engines and thrusters                | 1-3                                       | Feed an engine from another tank                             |
| Data paths       | Commands and readings between computers and modules           | 1-2                                       | Move a task to another computer                              |
| Ammunition feeds | Rounds from magazines to weapons                              | One for each heavy weapon                 | Change what is loaded, cut off a magazine                    |

**The player decides what is connected, and the game lays the lines.** For each
bus, loop or feed, the player can choose what it serves, which modules have it
as a second supply, what is switched off first, and which side of the ship it
runs along: port, starboard or centre. When a module's first supply fails, it
changes to its second by itself. If that can't carry everything, whatever has
the lowest priority is switched off. By default the game connects everything and
marks it `AUTO`. Whatever a player sets is marked `MAN`, and the game works
around it and never alters it. The **systems view** draws all of this as a
schematic, and the crew flies with the same one.

Modules that share a bus or a loop fail together. A line can be cut by a hit on
any section it passes through, and is lost if that section breaks away, so two
buses are safer on opposite sides of the ship. If main power fails, the
essential bus keeps the flight display, power, life support, communications, one
computer and the reactor's pumps alive, and every other panel says `UNPOWERED`.

Each coolant loop runs at the temperature of its most delicate module. Reactors
can share a hot loop with small radiators, while crew and computers need a cool
one with [much larger ones](ship-modules.md#heat).

### Where Modules Go

| Module                       | Why its position matters                                                                                                                                                                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Weapons                      | The hull blocks part of each weapon's field of fire. Any blind spots become the helm's problem. Recoil pushes the ship, and turns it unless the weapon fires through the centre of mass.                                                       |
| Main engines                 | Thrust should pass through the centre of mass. If it doesn't, swivelling nozzles or thrusters must constantly correct for it. Nothing can sit in the exhaust, docked craft included, and the crew must be shielded from the drive's radiation. |
| Thrusters                    | The farther they are from the centre of mass, the faster they can turn the ship. Their exhaust pushes on, heats and dirties whatever it hits.                                                                                                  |
| Radiators                    | They need a clear view of empty space, edge-on to the star. They work poorly when facing the hull or each other, do nothing under a raised shield, and are fragile when extended.                                                              |
| Cameras and sensors          | The hull blocks part of their view. Infrared instruments must be kept away from radiators.                                                                                                                                                     |
| Reactors                     | The farther they are from the crew, the less radiation shielding they need.                                                                                                                                                                    |
| Tanks and holds              | Emptying one shifts the centre of mass, unless it is near the centre or balanced by another. Full tanks also shield the crew.                                                                                                                  |
| Radiation shelters           | They work best deep in the ship, among full tanks and holds, and close to where people work.                                                                                                                                                   |
| Magazines and charged stores | What stands next to them burns with them.                                                                                                                                                                                                      |
| The bow                      | Gas and dust strike the front of a fast ship. The thicker its armour and the narrower its front, the faster the ship can safely go.                                                                                                            |
| Doors and windows            | They need part of the hull to themselves, with a clear way out.                                                                                                                                                                                |
| Anything important           | Modules deep inside the ship are better protected, but fire and explosions spread to their neighbours.                                                                                                                                         |

### Engines and FTL Drives

A ship's **delta-v** is the total change of speed it can make before its
propellant runs out. It measures how far a ship can go, as acceleration measures
how hard it can push. No engine is best at both, but a ship can carry several:

| Engine          | Strong at                                                       | Gives up                             |
| --------------- | --------------------------------------------------------------- | ------------------------------------ |
| Chemical        | The hardest push.                                               | The least reach.                     |
| Nuclear thermal | About twice a chemical engine's exhaust speed, at about 9 km/s. | Slower to start, and radioactive.    |
| Electric        | Reaches far on a little propellant.                             | Very weak, and takes a lot of power. |
| Fusion cruise   | Reaches farthest.                                               | Weak, and needs large radiators.     |

There are two kinds of [FTL drive](ship-modules.md#ftl-drives) to start with,
both invented. A **warp drive** wraps the ship in a bubble, so its cost grows
with length, and it suits short, round hulls. A **wormhole drive** opens a mouth
to pass through, so its cost grows with mass, and it suits long, thin hulls.
Near-lightspeed flight, where the ship's clock runs slow, is a warp drive held
below lightspeed (provisional, see [Open Questions](#open-questions)).

### Weapons

There are three core types of weapon:

| Type    | Weapons                          | Uses                                                 | Strengths                                                                 | Weaknesses                                                                                                                             |
| ------- | -------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Kinetic | Cannons, rail guns               | Shells or slugs. Rail guns also need a lot of power. | Rounds never lose speed to drag. Inert rounds are hard to shoot down.     | Rounds take time to arrive, so a distant target can move out of the way.                                                               |
| Missile | Missile launchers, torpedo tubes | Missiles or torpedoes                                | Large payloads, and little power needed to launch them.                   | Bulky to store, and can be shot down on the way.                                                                                       |
| Energy  | Lasers and other energy weapons  | Power, with no ammunition                            | Lasers hit at the speed of light, and never run out while there is power. | Beams spread out and weaken with distance, and firing produces a lot of heat. Beyond about a light-second, even a laser can be dodged. |

The module defines the weapon itself. What it fires is chosen separately, from
compatible ammunition in the ship's inventory:

- **Cannons and rail guns** fire any ammunition made for their type and calibre.
  A 200 mm cannon fires 200 mm shells, which could be high-explosive,
  armour-piercing and so on.
- **Missile launchers** each define the set of missiles they can launch.
- **Torpedo tubes** are general-purpose and can launch any torpedo.
- **Energy weapons** draw on the ship's power instead of ammunition.

Ammunition takes up mass and volume like any other cargo, and has to be
restocked. It can be stored in any hold, but only a magazine feeds the weapons
by itself, and is built to send an explosion outwards. A hit can set off
explosive ammunition, but not solid slugs. It can't make a nuclear warhead
burst, but it can [scatter radioactive dust](ship-modules.md#carrying-them).

[Ship Modules in Detail](ship-modules.md#weapons-and-ammunition) covers
payloads, spinal mounts, other energy weapons, dodging, and
[who does what in a fight](ship-modules.md#who-does-what-in-a-fight).

#### Missiles and Torpedoes

|              | Missiles                                                              | Torpedoes                                              |
| ------------ | --------------------------------------------------------------------- | ------------------------------------------------------ |
| Speed        | Faster                                                                | Slower                                                 |
| Guidance     | Guided. They follow the target, and can be told which side to attack. | Unguided. They coast on the path they are launched on. |
| Payload      | Smaller                                                               | Much larger, and can be [nuclear](#nuclear-torpedoes)  |
| Best against | Small or agile ships, at long range                                   | Large, slow ships at close range, and stations         |
| Countered by | Decoys, jamming and point defence                                     | Moving out of the way, and point defence               |
| Relies on    | Sensors keeping track of the target                                   | The helm getting close and lining up the shot          |

#### Nuclear Torpedoes

A torpedo can carry a nuclear warhead. No other weapon can (provisional, see
[Open Questions](#open-questions)). What it does
[depends on distance](ship-modules.md#nuclear-torpedoes). Within about 1 km, it
strips the side of a ship that faces it. Within about 10 km, it destroys
missiles, torpedoes and drones in flight, its own side's included. Within about
100 km, its radiation kills people who have too little mass around them (all
design targets).

The answers are to shoot it down early, to burn away from its path, and to send
everyone to a **radiation shelter**, which leaves the machines without a watch.
The crew that fires one needs a raised shield or a shelter too, because a
torpedo is only a little faster than its ship. It suits stations, fleets and
large ships whose lasers are busy or broken. Other weapons do better against
anything agile.

Only the captain can release one. They are rare, and come from salvage or from a
faction that trusts the crew, never from a shipyard's stock. Civilian ports turn
away a ship that carries any (provisional, see
[Open Questions](#open-questions)).

### Gravity

Most ships have a [gravity generator](ship-modules.md#gravity), an internal
module that needs power. Up to its rating, it can cancel the ship's thrust or
hold the floor down. Ships without one, or whose generator has failed, rely on
magnetic boots, and their simulated crew works more slowly. Ring-shaped sections
that rotate to provide gravity may be added later.

## Finish

The finish is purely cosmetic, with no cost in mass, power or performance:

- **Style** - the shape language of the hull: its panel lines, edges, windows
  and surface detail. Each procedurally-generated shipbuilder has its own style,
  and any section can be given any style the crew has access to.
- **Colours and materials** - base colours, accents, and how worn or polished
  the hull looks.
- **Markings** - the ship's name, registry number, faction insignia, stripes and
  emblems.
- **Lights** - navigation lights and window lighting.
- **Decorative parts** - fins, fairings, sculpted panels and other details. They
  stay close to the hull, and can't cover, block or be mistaken for a working
  part. Shots destroy them and carry on to the hull, and sensors ignore them.

The game generates fine detail to match the chosen style, on every part of the
hull the player hasn't detailed by hand.

## Design Limits

A design balances these limits. None can be maximized without giving up another.

| Limit                | Provided by                                   | Used by                                                                 |
| -------------------- | --------------------------------------------- | ----------------------------------------------------------------------- |
| Mass                 | Engine thrust, structure                      | Everything, armour and propellant most of all                           |
| Delta-v              | Propellant, the engines' exhaust speed        | Every burn, turn and dodge. A heavier ship gets less from the same tank |
| Volume               | Sections                                      | Internal modules                                                        |
| Hull surface         | Sections                                      | Mounts, doors and windows                                               |
| Radiator view        | The ship's outline with its radiators out     | Everything that makes heat                                              |
| Power                | Reactors, and energy storage for a time       | Most modules, and the FTL drive's charge                                |
| Heat, by temperature | Radiators and heat sinks on each coolant loop | Reactors, engines, weapons, shields and anything powered                |
| Crew and computers   | Quarters and life support, or computers       | Every module in `AUTO`, and all repairs                                 |
| Endurance            | Stores, tanks, reactor fuel, spares           | The crew and the reactor, every day away from port                      |

Most ships can't run everything at once. For a while, though, a ship can fight
on stored energy, with its heat going into sinks. The designer and the bridge
both show its [combat endurance](ship-modules.md#combat-endurance): how long
before the sinks are full or the stores are empty. The FTL drive charges from
the same stores, so a crew that fights on them is spending its way out.

### Checks

The designer checks a design continuously and highlights each problem on the
ship. It says what is wrong, what it will mean in flight and for which station,
and what would fix it. Nothing flashes or sounds.

- **No-go items** stop a design from being built and a ship from leaving a
  shipyard. The ship is checked as it is, damage included. Elsewhere they are
  only shown. If a ship is damaged and its crew can't pay, it gets the cheapest
  fix on credit. The yard owns the part until it is paid for, so it can't be
  sold, and the debt comes out of whatever the crew earns next.
- **Waivable items** are allowed once the captain waives them, giving a reason.

| About              | No-go items                                                                                                                                                                                                                                                                                                                                                                                                                    | Waivable items                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Holding together   | It has no bridge. Sections overlap or aren't connected, a module doesn't fit its slot, or a door or window is blocked.                                                                                                                                                                                                                                                                                                         |                                                                                                                                                                                                                                                                                                                                                                                       |
| Surviving          | It has no lasting source of power for what it needs while idle, in _Docked_ condition (a battery doesn't count). A module that keeps the ship or crew alive has no power, cooling, propellant or data. There isn't enough life support. The crew would get a dangerous dose of radiation in normal running. It can't shed its idle heat with radiators out and shields down, at the distance from the star where it will work. | It can't restart its reactor without outside power. The reactor can't be cooled if main power fails. One hit could cut all power, cooling, data or thrust, or make the last bridge untenable. Two systems that back each other up share a supply. There is no backup bridge, or another essential system has no backup. Some of the people aboard have no radiation shelter in reach. |
| Flying             | It has no main engine, no propellant for its engines, or no way to turn about all three axes. Its structure can't take its own thrust with tanks nearly empty, or its own thrusters turning it.                                                                                                                                                                                                                                | Thrust goes out of line as tanks empty. An engine or thruster fires across a radiator, sensor, dock or section. Delta-v or thrust is low for its class. The structure or gear can't take the gravity where it means to land.                                                                                                                                                          |
| Getting home       | It can't take on supplies by docking, by landing, or by carrying a craft that can.                                                                                                                                                                                                                                                                                                                                             | It has no FTL drive, or not enough power to use it. It hasn't the range to reach another port. Its supplies are shorter than its longest leg. It can't land, or refuel itself.                                                                                                                                                                                                        |
| Fighting           |                                                                                                                                                                                                                                                                                                                                                                                                                                | Not everything can be powered or cooled at once (combat endurance is given). A bridge, reactor or magazine is nearly bare from one direction. Weapons or sensors have blind spots. A weapon has no ammunition, or nothing to aim it. Its recoil turns the ship. Ammunition or charged stores sit beside something the ship can't lose.                                                |
| Seeing and talking |                                                                                                                                                                                                                                                                                                                                                                                                                                | It can't communicate, or fix its position.                                                                                                                                                                                                                                                                                                                                            |

## Ship Classes

A ship's class describes its role. It is used in two ways:

1. **As a request.** When registering or buying a ship, the class tells the
   generator what kind of ship to build.
2. **As a qualification.** Each class has requirements, and a ship can be
   registered as any class whose requirements it meets. A big enough refit can
   make a ship qualify for a new class, or no longer qualify for its old one.

Classes don't give bonuses. A courier is fast because it couldn't qualify as a
courier otherwise. The registered class is what ports, factions and other ships
see, so its privilege and burden are only how other people treat the ship.
Anyone who scans the ship can compare it with its claim.

A shipyard measures a ship after every refit, but not after damage. It does so
in **registry trim**: tanks, stores and magazines full, crew aboard, holds and
craft bays empty, radiators out. **Module mass** leaves out structure, armour
and whatever the modules hold, so a ship can't qualify by taking its armour off.
_Dry mass_ is the whole ship without propellant. A _role_ is weapons, cargo,
craft, passengers or science. All numbers are design targets:

| Class       | Role                                                   | Allowed Sizes        | Requires                                                                                                                                           | Privilege                                     | Burden                                         |
| ----------- | ------------------------------------------------------ | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------- |
| Fighter     | Combat. Small craft deployed from larger ships.        | Tiny                 | At least 3 g. Weapons at least 15% of module mass. Fits a craft bay. To be a crew's own ship, an FTL drive as well.                                | Served free at a friendly port.               | Assumed to belong to a larger ship.            |
| Interceptor | Combat. Optimized for speed and stealth.               | Small                | At least 1.5 g. Weapons at least 10% of module mass. Can stay _Quiet_ for 10 minutes.                                                              | Paid for patrols and pursuits.                | Watched closely near stations.                 |
| Corvette    | Versatile. Adaptive to multiple playstyles.            | Small, Medium        | Flexible slots at least 15% of internal slots. A weapon and a shield. No role over 40% of its module mass or volume.                               | Accepted for any kind of contract.            | First choice for none.                         |
| Frigate     | Combat. Defensive.                                     | Small, Medium        | Armour, shields, point defence and countermeasures at least 30% of dry mass, and more than its other weapons. Point defence covers 90% of the sky. | Sought for escort contracts.                  | Expected to answer distress calls.             |
| Destroyer   | Combat. Offensive, at medium and long range.           | Medium, Large        | Weapons and magazines at least 25% of module mass, half of it able to damage a still target 1,000 km away within four minutes.                     | War contracts and bounties.                   | Must announce itself to civilian ports.        |
| Battleship  | Combat. Balanced, at short and medium range.           | Medium, Large        | Weapons and magazines at least 20% of module mass. Armour averaging 100 mm, and 50 mm on its thinnest side.                                        | Allied ships follow its lead in battle.       | Turned away by neutral ports.                  |
| Dreadnought | Combat. Massive.                                       | Gargantuan           | As Battleship, with armour averaging 350 mm, two reactors that share no bus or loop, and a backup bridge.                                          | Few dare attack it.                           | Every faction knows where it is.               |
| Carrier     | Combat. Specializes in deploying fighters.             | Medium to Gargantuan | Craft bays at least 25% of enclosed volume. Can launch every craft in 15 minutes.                                                                  | Pilots seek it out.                           | The first target in any fight.                 |
| Courier     | Travel. Fast and agile.                                | Tiny, Small          | At least 1 g and 3 km/s of delta-v. Can jump again within a day. An FTL pace, to be set with the drives.                                           | Docks first. Best-paid deliveries.            | Penalties when late. Searched for secrets.     |
| Cruiser     | Travel. Optimized for efficiency.                      | Small to Gargantuan  | 180 days of supplies for a full crew. 4 km/s of delta-v or a cruise drive. Can refuel itself. No role over 40%.                                    | Long charters and exploration.                | Sent where no one can help it.                 |
| Transport   | Travel. Smaller craft used for transportation.         | Tiny, Small          | Berths or holds at least 25% of volume. Can land and take off fully loaded at 0.4 g.                                                               | May land at any open settlement.              | Passengers and cargo are inspected.            |
| Freighter   | Travel. Hauls cargo over long distances.               | Small to Gargantuan  | Holds at least 50% of enclosed volume, not counting ammunition.                                                                                    | Lower dock fees.                              | Searched at ports, hunted by pirates.          |
| Liner       | Travel. Carries passengers or colonists.               | Medium to Gargantuan | Passenger quarters at least 30% of enclosed volume. Lifeboat places for everyone.                                                                  | Paying passengers. Welcome almost everywhere. | Passengers complain, and raiders see a target. |
| Surveyor    | Science. Explores and studies stars, planets and life. | Tiny to Large        | A telescope or imager, another science instrument, a laboratory, and a drone or survey craft. Together at least 15% of module mass.                | Paid for discoveries.                         | Taken for a spy near bases.                    |
| Vessel      | Any. A ship that meets no other class.                 | Any                  | Nothing.                                                                                                                                           | None.                                         | More questions everywhere.                     |

### Example

A crew registers a medium Freighter. It has nine sections: a command section, a
habitat, four cargo sections, engineering and a drive, all on a central spine.
The cargo sections are the largest, and holds fill just over half of its volume.
After a few run-ins with pirates, the crew has two cargo sections replaced with
two of the same size: a weapons section with guns, a magazine and a shield
generator, and a mission section with a workshop and a battle bridge.

The new weapons run hot, so the ship needs more radiators. The best place for
them is along the spine, where they block part of the upper turret's field of
fire. The crew moves the turret forward, and the captain waives the blind spot
that remains. The weapons also share a bus with the FTL drive, so they can't
fire while it charges. The engineer gives them a bus of their own, and ties the
two together so that either can feed both. A short circuit could now take out
both, and the captain waives that too.

Holds are now about a quarter of the ship's volume, so it no longer qualifies as
a Freighter. But four of its 22 internal slots are Flexible, no role takes up
over 40% of it, and it has a weapon and a shield. It becomes a Corvette.

## The Ship Designer

The designer edits a **draft**, never the ship itself. A draft can be started,
saved, copied and shared at any time, in flight too. It may be unfinished or
full of problems, and every change can be undone. It opens on the whole ship,
with its limits, checks and systems on show. That is the intimidating part, but
nothing in it can do any harm until the captain approves it. How deep a crew
goes is up to them, and only the first level is ever required:

1. **Choose** - pick a faction or none, a class, one of three ships, and a name.
2. **Set up** - change priorities, ammunition and settings, even in flight.
3. **Refit** - keep the hull and swap its modules, options and mounts.
4. **Connect** - decide on buses, loops, feeds, second supplies and routes.
5. **Rework** - add, remove, move, reshape or armour sections.
6. **Build from scratch** - start from an empty space and a single section.

At any point, the designer can fill the remaining slots, connect the modules or
generate a finish. The crew gives it a goal and a budget. It uses only parts
they have access to, never changes what a player set, and explains each choice.

The designer includes:

- three views that share a selection: the exterior, the cutaway (a labelled
  drawing, not a look into rooms) and the systems view;
- overlays for fields of fire, sensor coverage, heat, armour from every
  direction, centre of mass, exhaust and radiation, signature and dependencies;
- a [comparison](ship-modules.md#the-comparison) with the present ship, any
  saved design or any class's requirements;
- standard tests (cold start, full burn, long fight, a month alone) and a
  **survival report**, which removes each module, line and section in turn and
  lists what goes with it;
- a **simulator** (provisional, see [Open Questions](#open-questions)), in which
  the whole crew takes its stations and flies the draft before anything is paid
  for. It is the game's own simulation, but it is clearly marked, never affects
  the galaxy, and knows only what the crew knows.

Whoever edits a section or a system holds it until they let go, and everyone
sees who that is. Any station can copy the draft to try an idea. The captain
approves a refit from a list of changes, with each one's author, cost and
effect, the days in dock, and the waivers it will leave with, which stay in its
records. Approval takes `ARM` and then `EXECUTE`, like any command that can't be
taken back. Carried craft are Tiny ships, designed in the same way.

### After a Refit

A refit costs credits and time, and depends on what the shipyard can build or
has in stock. Until the ship first leaves the system, the yard moves and
reconnects what it fitted for nothing.

Away from a shipyard, a crew with a workshop, spares and time can still make
[small changes](ship-modules.md#small-changes-away-from-a-shipyard). They work
less well, and show as faults until a shipyard puts them right.

## Damage and Repairs

The ship's layout is also its damage map. There is no global hit point value.
Each module has a **condition**, one number that falls with damage and wear, and
up to six named **faults**, the particular ways it can go wrong.

1. A hit lands at a particular point on the hull.
2. A raised shield covering that point turns what it can into heat, and passes
   on the push. The section's armour then stops what it can, and stays worn.
3. Whatever gets through damages every module and line on its path.
4. Damage lowers a module's condition and can cause one of its faults. A turret
   might seize, a radiator leak or a pump fail.
5. Leaks, fires and explosions can spread to neighbouring modules.

Damage appears in the same place on the hull, in the Structure panel and in the
performance of the affected module. Modules also wear with use, faster in
overload, but never fail from it without a warning sign the crew could have
read. The rate is a session setting. Crews who find the cause can
[clear many faults](ship-modules.md#making-repairs) in flight, but only a
shipyard restores full condition.
[Putting It Right](ship-modules.md#putting-it-right) follows one repair.

### Breaking Apart

A section that is destroyed breaks away from the ship, taking with it anything
attached only through it. Long, thin designs are therefore riskier.

The players' ship is the part with the bridge they are using, or are on their
way to. It keeps the ship's name and registration, and can be rebuilt at a
shipyard. Engines on any other part shut down. While the parts are within a few
kilometres of each other (a design target), the captain can order the crew
across to a working bridge. Once they are farther apart, the part left behind is
a wreck. A crew can also cut a section loose on purpose, to lose a burning
magazine, or as a lifeboat that holds the backup bridge, power and a drive.

### Shields and Armour

Shields and armour each stop some weapons better than others, so neither a
single weapon type nor a single defence is enough on its own.

| Weapon            | Against shields                                            | Against armour                                                    | Against exposed modules                              | Against missiles and torpedoes   |
| ----------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------- |
| Kinetic           | Heavy impacts strain them.                                 | Stopped by thick armour, though armour-piercing rounds go deeper. | Wreck what they hit, but rarely hit what was chosen. | Good, close in.                  |
| Missiles          | One is absorbed. Many at once can strain them.             | Damage thin armour, but do little to thick armour.                | Good. Fragments strip everything on that side.       | Poor.                            |
| Torpedoes         | Can overwhelm them in one hit.                             | Can break through even thick armour.                              | Wasted on them.                                      | None.                            |
| Nuclear torpedoes | One burst collapses a face, which saves what is behind it. | Burn through only from very close.                                | Wreck everything on that side.                       | Destroy them all, friend or foe. |
| Energy            | Absorbed well, but heat the generator.                     | Burn through slowly, if held on the same spot.                    | Best. Can pick off one radiator, sensor or gun.      | Best, until it overheats.        |

- **[Shields](ship-modules.md#shields)** need power, and turn what they stop
  into heat in their generator. They cover up to six **faces** of the ship, each
  raised by itself. Radiators under a raised face can't shed heat, so the crew
  has to choose which side stays open, or live on its heat sinks. A face that
  takes too much collapses, and the generator must cool before raising it again.
- **Armour** needs no power, but adds mass and stays damaged until it is
  repaired. Crews can replace plates from spares, given time. Putting it all on
  one side is a gamble. Missiles can be sent round it, and a second enemy can
  stand elsewhere. A ship held bow-on is
  [hard to hit with guns](ship-modules.md#dodging), but its main engines only
  push it towards the enemy, so it can't slow down or run without showing its
  bare stern.

Small ships can't carry thick armour, so they rely on shields and on not being
hit. Larger ships can depend on both. A ship under fire from a laser can also
roll to spread the burn across its hull.

### Signature

There is no cloak. A ship's **signature** is what it sends out in each
direction: heat, reflected light and radar, transmissions, active sensors and
raised shields. The designer shows how far away a typical sensor would notice
the ship from each side. A _Quiet_ ship can hide until its heat sinks fill.

## Losing a Ship

A ship is lost when its last bridge is destroyed. For its crew the game is over,
and the players must register a new ship to continue. It should be the end of a
story and not a surprise, so a bridge dies in stages: _working_, _damaged_
(panels fail), _untenable_ (fire, smoke or no air), then _destroyed_.

- **A bridge is never destroyed at once** (provisional, see
  [Open Questions](#open-questions)). However hard it is hit, a bridge whose
  capsule is intact only becomes untenable, and then lasts at least two minutes
  (a design target). That covers explosions aboard and nuclear bursts, however
  many there are. Once the two minutes are over, any hit that reaches the bridge
  destroys it, and so does a beam held on it.
- **An untenable bridge has a clock**, shown to the crew: minutes in a fire, up
  to hours in vacuum with suits, and never less than those two minutes (design
  targets). The crew can save it, move to the backup or leave.
- **Only the last bridge ends the game.** If the bridge in use is destroyed, or
  its clock runs out, while another still works, the players take over at the
  other one, aboard or in a part [close enough to cross to](#breaking-apart).
  That takes as long as moving there, less any time already spent on the way.
  Until then they can watch the ship but not command it, and it holds its last
  orders with every module in `AUTO`. Simulated crew left at the old bridge are
  lost with it. An untenable bridge can be repaired. A destroyed one has to be
  replaced at a shipyard.
- **When the last bridge's clock runs out, the ship is lost.** A bridge with air
  but no power isn't lost, and its crew can wait, repair or abandon ship.
- **Radiation alone never ends the game** (provisional, see
  [Open Questions](#open-questions)). A capsule shields the players from any
  burst it survives, and while they move between bridges they count as being in
  one. The rest of the crew can still die. Then computers run what they can, and
  the players work the rest from their panels, one machine each at a time. They
  can start any machine that way, however many people it normally needs. Nobody
  makes repairs until they recruit a new crew.

If a bridge's section is destroyed around it, the capsule drifts, untenable.
Only a collision with a planet or a star destroys everything at once.

### Ways Out

Most opponents want something other than the ship's destruction, and will say
so. A crew can run, jump, surrender, drop cargo or call for help. Terms can cost
cargo, credits, parts or time, and giving up the ship, or leaving in a carried
craft, counts as abandoning it. In the last minutes, the crew can launch the
ship's log, send a last message and get people to the lifeboats.

A distress call travels at the speed of light, so it only helps within a system.
Before leaving port, a crew can **file its route**. If it is overdue, someone
may come looking along it, at a price. Otherwise, the crew is on its own.

### What Is Left

The new ship is a fresh start. Nothing carries over from the old one: not its
credits, cargo, reputation or discoveries. Only saved designs survive, because
they are the players' own drawings.

The galaxy carries on without them. As with a fallen fortress in Dwarf Fortress,
a lost or abandoned ship becomes part of the world's lore:

- The wreck stays in the galaxy, damaged as it was when it was lost, and can be
  found, surveyed and salvaged by later crews. Its logs, photos and discoveries
  are still aboard, and can be recovered if they survived.
- Its name, crew, deeds and final moments become part of the galaxy's history,
  which others may know of and talk about. The game shows the crew this entry,
  and what killed the ship from the first hit to the last.
- Every detail is stored, with its place and time and who could know it first:
  whoever was there or survived, whoever received the last message or found the
  log, the port that holds the filed route, the faction that backed the ship,
  and anyone who has scanned the wreck. From them the story spreads by signal
  and by ship, and by the time the next crew starts it has travelled far. When
  AI-driven characters are added, they can recall these details and talk about
  them. A witness knows more than a stranger, and nobody has to invent any.

The next crew starts in another part of the galaxy, some years later. If it
hears of the old wreck it may salvage it, though others may have stripped it
first.

Each ship has one save, written as it is played, so a crew can't reload after
losing. A backup is used only after a crash. Creative play can switch this off,
and a later version may make it a setting. A readable record of each lost ship,
from its design to its last moments, is kept outside the saved universe, in case
a new version of the game can't open it.

## Procedural Generation

The generator builds ships the way a player would:

1. Take the class, size, faction, shipbuilder's style, budget and a **seed**, a
   number that makes this ship different from the next.
2. Arrange sections into a layout that suits the class and style.
3. Fit the modules every ship needs, then those its role needs. Ships with room
   for a backup bridge get one, and a crew too big for its bridge's capsule gets
   enough radiation shelters for everyone to reach one.
4. Place mounts, and connect everything as `AUTO` would.
5. Swap modules one at a time to better suit the role.
6. Run the same checks the designer uses, and fix or retry anything that fails.
7. Apply a finish and generate the fine detail, finest close to the viewer.

Shipbuilders differ in more than their finish. One might favour long spines with
exposed tanks, while another builds compact armoured wedges. This keeps ships of
the same class from looking alike.

The same inputs, seed and version of the game always generate the same ship.
Once made, a ship is kept as a full design, so a new version changes only new
ships. Others see only its outside: sections, external modules and finish. Its
internal modules and armour are known only to its crew until someone scans it.

## Open Questions

Five questions are undecided. The text assumes an answer to each for now:

| Question                                                                               | Assumed for now                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What makes near-lightspeed flight possible?                                            | [The warp drive](#engines-and-ftl-drives), held below the speed of light.                                                                                                                                                                                                                   |
| What can nuclear warheads do, what carries them, how common are they, and who objects? | [One size](ship-modules.md#nuclear-torpedoes), about a megaton, on torpedoes only. A distant burst can kill a crew that isn't sheltered and leave its ship whole. They are rare, come from salvage or a faction that trusts the crew, and civilian ports turn away a ship that carries any. |
| May a ship carry more than one backup bridge?                                          | [No](#the-bridge-and-crew).                                                                                                                                                                                                                                                                 |
| How suddenly can the players lose a bridge?                                            | [Never at once](#losing-a-ship). It becomes untenable first, and then lasts at least two minutes, even after direct hits by nuclear torpedoes. Radiation can't kill the players while the capsule holds.                                                                                    |
| Should crews be able to practise in a simulator?                                       | [Yes](#the-ship-designer), in the designer.                                                                                                                                                                                                                                                 |

Others belong to designs that don't exist yet: the range, pace and energy of FTL
drives; whether ships can be boarded; what passengers do; how factions work, on
which each class's privileges and burdens depend; and which panels combat needs.

## Sources

- F-16: <https://en.wikipedia.org/wiki/General_Dynamics_F-16_Fighting_Falcon>
- Visby class: <https://en.wikipedia.org/wiki/Visby-class_corvette>
- Nimitz class: <https://en.wikipedia.org/wiki/Nimitz-class_aircraft_carrier>
- _Sirius Star_: <https://en.wikipedia.org/wiki/MV_Sirius_Star>
- O'Neill's Model 2:
  <https://nss.org/the-colonization-of-space-gerard-k-o-neill-physics-today-1974/>
- Liquid hydrogen:
  <https://webbook.nist.gov/cgi/fluid.cgi?ID=C1333740&Action=Page>
- Nuclear thermal engines: <https://ntrs.nasa.gov/citations/20120003776>
- Spaced armour: <https://ntrs.nasa.gov/citations/20030068423>
