# Ship Design

Ships in HYPERION are procedurally-generated and can be purchased, modified by
players, or built from scratch using the ship designer. The system HYPERION uses
is heavily inspired by Endless Space 2 and Starfield - a sort of fusion of the
two. As in Starfield, a ship is assembled in 3D from large pieces. As in Endless
Space 2, those pieces carry typed slots that are filled with modules.

A ship is designed in three layers:

|Layer                   |What the player does                                    |What it decides                                    |
|------------------------|--------------------------------------------------------|---------------------------------------------------|
|[Sections](#sections)   |Connects, stretches and shapes the large pieces of hull.|Silhouette, mass, enclosed volume and hull surface.|
|[Modules](#ship-modules)|Fills each section's slots.                             |What the ship can do.                              |
|[Finish](#finish)       |Chooses style, colours, markings and lights.            |Looks only.                                        |

The rest of the system follows from a few principles:

- **Ships are simulated in as much detail as a flight simulator's aircraft.** A
  module is a real machine with its own supplies, controls, limits, procedures and
  ways of failing, and designing a ship means deciding how those machines work
  together. The designer should feel a little intimidating at first, and be
  rewarding to learn.
- **What you see is what it does.** Engines, radiators, weapons and sensors are
  visible on the hull, and where they sit matters. Decoration is free and never
  affects performance.
- **Strengths come from the design.** Ships don't receive flat bonuses. A fast
  ship is fast because it has a lot of thrust for its mass.
- **Every size takes about the same number of choices.** A gargantuan ship has
  bigger modules, not thousands of them.
- **Generated and player-built ships use the same parts and rules.** Any ship the
  players meet could be built in the designer by a crew with access to its parts.

## Registering a New Ship

The game typically starts docked at a shipyard, with a player (usually the
captain) registering a new ship with one of the game's procedurally-generated
human factions or opting to be unaffiliated with any of them. The player selects
the class and size of the ship and gives it a name. The ship itself (including
its sections and modules) is then procedurally generated to suit that class.

Before leaving the shipyard, the crew can take the ship as it is, generate
another, or change as much of it as they like in the ship designer.

## The Bridge and Crew

Players never walk around inside the ship. They are its bridge crew, and the room
they are playing in is the bridge. The [rest of the crew](#the-simulated-crew) is
simulated.

The bridge still has a real place in the ship. It is a module with a position,
and the Window panel looks out from there. A bridge near the hull can have real
windows but is exposed to fire. One buried deep in the ship is better protected
but has to rely on cameras.

A ship can also carry a backup bridge, ideally far from the main one. If the main
bridge is destroyed, the crew carries on from the backup with fewer working panels
until the bridge is repaired. If a ship's last bridge is destroyed, the
[ship is lost](#losing-a-ship).

The rest of the interior matters too, because its layout decides what is damaged
by a hit and where a fire spreads. The game generates decks, corridors and
bulkheads around the modules, so players never have to place doors or hallways.

### The Simulated Crew

The simulated crew is a mix of individuals and numbers. A handful of officers and
specialists have names, skills and histories, and everyone else is counted as a
number of people in each section. This works for a crew of five as well as one of
100,000.

Crew can be injured, killed or recruited. A hit that breaches a section harms the
people inside it, and modules without enough crew perform worse.

## Ship Sizes

Ships are sized from "tiny" to "gargantuan". The hull sets the size, not the
crew.

|Size      |Length       |Enclosed Volume        |Loaded Mass             |Crew (up to)|Real-World Comparison                      |
|----------|-------------|-----------------------|------------------------|------------|-------------------------------------------|
|Tiny      |10-40 m      |Under 1,000 m³         |Under 400 t             |10          |F-16 fighter (15 m)                        |
|Small     |40-110 m     |1,000-22,000 m³        |400-9,000 t             |100         |Visby-class corvette (73 m)                |
|Medium    |110-450 m    |22,000-1.5 million m³  |9,000-600,000 t         |10,000      |Nimitz-class aircraft carrier (333 m)      |
|Large     |450-1,200 m  |1.5-30 million m³      |600,000-12 million t    |100,000     |1.4 to 3.6 Nimitz-class carriers end to end|
|Gargantuan|1,200-4,000 m|30 million-1 billion m³|12 million-400 million t|100,000+    |O'Neill's "Model 2" space habitat (3.2 km) |

These are design targets, based on a hull about six times as long as it is wide
with an average density of 400 kg/m³, close to that of the International Space
Station. Real designs will vary around them.

Crew follows from the modules fitted and how automated they are. The real
supertanker _Sirius Star_ was 332 m long and sailed with about 25 people, while a
Nimitz-class carrier of the same length carries about 6,000.

A ship's size is fixed when it is built. A refit can reshape a ship within its
size, but moving to another size means trading it in or buying a new one.

### How Size Feels

|              |Smaller ships                                  |Larger ships                                               |
|--------------|-----------------------------------------------|-----------------------------------------------------------|
|Acceleration  |High, limited mostly by what the crew can bear.|Low. Mass grows faster than the area available for engines.|
|Turning       |Quick.                                         |Slow, since the mass sits farther from the centre.         |
|Heat          |Easy to shed.                                  |Hard to shed. Volume grows faster than surface.            |
|Armour        |Thin for the same share of mass.               |Thick for the same share of mass.                          |
|Sensors       |Small apertures and a small signature.         |See farther, but are seen from farther away.               |
|Usual shortage|Volume and mass.                               |Hull surface, mostly for radiators.                        |

## Sections

A _section_ is a large piece of hull. Sections connect to each other at their
faces and along their sides, and together they form the ship's silhouette.

|Section    |Purpose                                                        |Slots it favours                     |
|-----------|---------------------------------------------------------------|-------------------------------------|
|Command    |The bridge, computers and sensors.                             |Systems, Instrument                  |
|Habitat    |Living space for crew and passengers.                          |Crew                                 |
|Cargo      |Holds, propellant tanks and craft bays.                        |Cargo, Access                        |
|Engineering|Power generation and storage.                                  |Core, Radiator                       |
|Drive      |Sublight engines and FTL drives.                               |Engine, Core                         |
|Weapons    |Heavy weapons and their magazines.                             |Weapon, Cargo                        |
|Mission    |Whatever the ship's role calls for, such as mining or research.|Flexible, Access                     |
|Frame      |Spines, trusses, wings and booms.                              |Any external slot; few internal slots|

Each section has:

- **A shape**, such as a cylinder, box, wedge or sphere.
- **Dimensions**, which can be stretched and tapered within limits.
- **Armour**, set by its material and thickness. It can be varied by side, so a
  ship can carry heavy armour on its bow and little at its stern.
- **Slots**. The section's volume determines its internal slots, and its surface
  determines its external slots.

Sections can be rotated, mirrored across the ship's centreline and copied as a
group. Mirroring is on by default but can be turned off for asymmetric designs.

## Ship Modules

Ships are comprised of _modules_ installed into _module slots_ that, together with
the ship's sections, determine the look and characteristics of the ship.

_Internal_ slots are inside a section. _External_ slots are on its surface, and
the player chooses exactly where each external module sits and which way it faces.

|Slot      |Location|Example Modules                                                                        |Panels                                                                               |
|----------|--------|---------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------|
|Core      |Internal|Reactors, energy storage, heat sinks, FTL drives, shield generators, gravity generators|Power, Thermal, FTL Planner, Route Planner                                           |
|Crew      |Internal|Quarters, life support, medical bays                                                   |Life Support, Endurance                                                              |
|Cargo     |Internal|Holds, magazines, propellant tanks, craft bays                                         |Ship Inventory, Mass & Balance, Endurance, Hangar                                    |
|Systems   |Internal|Bridge, backup bridge, computers, laboratories, workshops, ore processors              |Avionics & Data, Maintenance & Repairs                                               |
|Flexible  |Internal|Any internal module                                                                    |As above                                                                             |
|Engine    |External|Main engines, manoeuvring thrusters                                                    |Propulsion, Manoeuvre Planner, Primary Flight Display                                |
|Weapon    |External|Cannons, rail guns, missile launchers, torpedo tubes, lasers, countermeasures          |To be defined with combat                                                            |
|Radiator  |External|Fixed and folding radiators                                                            |Thermal                                                                              |
|Instrument|External|Cameras, telescopes, mapping imagers, star trackers, antennas                          |External Camera, Telescope, Mapping Imager, Primary Communications Panel, Link Status|
|Access    |External|Docking ports, airlocks, landing gear, fuel scoops, mining equipment                   |Refuelling, Trade / Barter Interface                                                 |

The [panel system](../frontend/panel-system.md) is still being designed, so this
table only names panels defined so far. Every module should eventually be operated
from, or at least shown on, a panel.

### Modules and Ship Size

Slots grow with the ship's size, so a design has at most about 50 slots whether it
is small or gargantuan. Tiny ships have fewer.

- On larger ships, a module may stand for a group of machines. A gargantuan
  ship's reactor module might be a complex of forty reactors. As parts of the
  group are damaged, the module loses output instead of failing all at once.
- A slot can hold one module of its own size or a group of smaller ones. A large
  weapon slot could hold one heavy gun or a battery of point-defence turrets.

### Choosing Between Modules

Modules of the same kind should differ by trade-off, not just by being better. A
lighter reactor might run hotter, for example. Rare materials should give a module
a new ability instead of only improving its numbers.

### Where Modules Go

|Module             |Why its position matters                                                                                                  |
|-------------------|--------------------------------------------------------------------------------------------------------------------------|
|Weapons            |The hull blocks part of each weapon's field of fire. Any blind spots become the helm's problem.                           |
|Main engines       |Thrust should pass through the centre of mass. If it doesn't, thrusters must constantly correct for it.                   |
|Thrusters          |The farther they are from the centre of mass, the faster they can turn the ship.                                          |
|Radiators          |They need a clear view of empty space. They work poorly when facing the hull or each other, and are fragile when extended.|
|Cameras and sensors|The hull blocks part of their view. Infrared instruments must be kept away from radiators.                                |
|Reactors           |The farther they are from the crew, the less radiation shielding they need.                                               |
|Tanks and holds    |Emptying one shifts the centre of mass, unless it is near the centre or balanced by another.                              |
|Anything important |Modules deep inside the ship are better protected, but fire and explosions spread to their neighbours.                    |

### Weapons

There are three core types of weapon:

|Type   |Weapons                         |Uses                                                |Strengths                                                                |Weaknesses                                                                   |
|-------|--------------------------------|----------------------------------------------------|-------------------------------------------------------------------------|-----------------------------------------------------------------------------|
|Kinetic|Cannons, rail guns              |Shells or slugs. Rail guns also need a lot of power.|Rounds never slow down in space, and are hard to shoot down.             |Rounds take time to arrive, so a distant target can move out of the way.     |
|Missile|Missile launchers, torpedo tubes|Missiles or torpedoes                               |Large payloads, and little power needed to launch them.                  |Bulky to store, and can be shot down on the way.                             |
|Energy |Lasers and other energy weapons |Power, with no ammunition                           |Lasers hit at the speed of light, and never run out while there is power.|Beams spread out and weaken with distance, and firing produces a lot of heat.|

The module defines the weapon itself. What it fires is chosen separately, from
compatible ammunition in the ship's inventory:

- **Cannons and rail guns** fire any ammunition made for their type and calibre. A
  200 mm cannon fires 200 mm shells, which could be high-explosive,
  armour-piercing and so on.
- **Missile launchers** each define the set of missiles they can launch.
- **Torpedo tubes** are general-purpose and can launch any torpedo.
- **Energy weapons** draw on the ship's power instead of ammunition.

Ammunition takes up mass and volume like any other cargo, and has to be restocked.
It can be stored in any hold, but a magazine protects it better. A hit on stored
ammunition can set it off.

#### Missiles and Torpedoes

|            |Missiles                           |Torpedoes                                     |
|------------|-----------------------------------|----------------------------------------------|
|Speed       |Faster                             |Slower                                        |
|Guidance    |Guided. They follow the target.    |Unguided. They travel in a straight line.     |
|Payload     |Smaller                            |Much larger                                   |
|Best against|Small or agile ships, at long range|Large, slow ships and stations, at close range|
|Countered by|Decoys, jamming and point defence  |Moving out of the way, and point defence      |
|Relies on   |Sensors keeping track of the target|The helm getting close and lining up the shot |

### Gravity

Most ships have a gravity generator, an internal module that needs power. Ships
without one, or whose generator has failed, rely on magnetic boots.

Ring-shaped sections that rotate to provide gravity may be added later.

## Finish

The finish is purely cosmetic. It has no cost in mass, power or performance, and
includes:

- **Style** - the shape language of the hull: its panel lines, edges, windows and
  surface detail. Each procedurally-generated shipbuilder has its own style, and
  any section can be given any style the crew has access to.
- **Colours and materials** - base colours, accents, and how worn or polished the
  hull looks.
- **Markings** - the ship's name, registry number, faction insignia, stripes and
  emblems.
- **Lights** - navigation lights, floodlights and window lighting.
- **Decorative parts** - fins, fairings, sculpted panels and other details. These
  can't cover a working module or be mistaken for one.

The game generates fine detail to match the chosen style, on every part of the
hull the player hasn't detailed by hand.

## Design Limits

A design is balanced by the following limits. None of them can be maximized
without giving up another.

|Limit       |Provided by                       |Used by                                                     |
|------------|----------------------------------|------------------------------------------------------------|
|Mass        |Engine thrust, structural strength|Everything, armour and propellant most of all               |
|Volume      |Sections                          |Internal modules                                            |
|Hull surface|Sections                          |External modules, radiators most of all                     |
|Power       |Reactors, energy storage          |Most modules                                                |
|Heat        |Radiators, heat sinks             |Reactors, engines, weapons and anything else that is powered|
|Crew        |Quarters, life support, automation|Modules that need people to run them                        |

Most ships can't run everything at once. Deciding what to power, and when, is
part of flying the ship.

### Checks

The designer checks a design continuously, highlights each problem on the ship
and explains it.

**Errors** prevent the ship from leaving the dock:

- it has no bridge, power source or engine;
- sections overlap or aren't connected;
- there isn't enough life support for the crew;
- the ship can't shed the heat it produces while idle;
- the structure can't withstand the ship's own thrust.

**Warnings** are allowed, and may be deliberate:

- not everything can be powered or cooled at once;
- thrust isn't aligned with the centre of mass;
- weapons or sensors have blind spots;
- there is no backup bridge;
- another essential system has no backup;
- a weapon has no compatible ammunition aboard;
- the ship can't land, dock or refuel itself.

## Ship Classes

A ship's class describes its role. It is used in two ways:

1. **As a request.** When registering or buying a ship, the class tells the
   generator what kind of ship to build.
2. **As a qualification.** Each class has requirements, and a ship can be
   registered as any class whose requirements it meets. A big enough refit can
   make a ship qualify for a new class, or no longer qualify for its old one.

Classes don't give bonuses. A courier is fast because it couldn't qualify as a
courier otherwise. The registered class is what ports, factions and other ships
see, so it affects how they treat the crew.

|Class      |Role     |Description                                     |Qualifies With                                       |Allowed Sizes       |
|-----------|---------|------------------------------------------------|-----------------------------------------------------|--------------------|
|Fighter    |Combat   |Small fighter craft deployed from larger ships. |Weapons and high acceleration                        |Tiny                |
|Interceptor|Combat   |Optimized for speed and stealth.                |Weapons, high acceleration and a low signature       |Small               |
|Corvette   |Versatile|Adaptive to multiple playstyles.                |Many flexible slots, with no single role dominating  |Small, Medium       |
|Frigate    |Combat   |Defensive combat ship.                          |Strong armour, shields and countermeasures           |Small, Medium       |
|Destroyer  |Combat   |Offensive medium/long range combat ship.        |Long-range weapons making up much of its mass        |Medium, Large       |
|Battleship |Combat   |Balanced short/medium range combat ship.        |Heavy weapons and heavy armour in balance            |Medium, Large       |
|Dreadnought|Combat   |Massive combat ship.                            |Battleship requirements at the largest scale         |Gargantuan          |
|Carrier    |Combat   |Larger ship specializing in deploying fighters. |Craft bays making up much of its volume              |Medium to Gargantuan|
|Courier    |Travel   |Fast and agile. Optimized for speed.            |High acceleration and a fast FTL drive               |Small               |
|Cruiser    |Travel   |Optimized for efficiency.                       |Long range and endurance without resupply            |Small to Large      |
|Transport  |Travel   |Smaller craft used for transportation.          |Room for passengers or cargo, and the ability to land|Tiny, Small         |
|Freighter  |Travel   |Optimized for hauling cargo over long distances.|Cargo holds making up most of its volume             |Small to Gargantuan |
|Liner      |Travel   |Carries passengers or colonists.                |Quarters making up most of its volume                |Medium to Gargantuan|
|Surveyor   |Science  |Explores and studies stars, planets and life.   |Powerful instruments, laboratories and survey craft  |Small to Large      |

### Example

A crew registers a medium Freighter: a command section, a habitat, four cargo
sections, engineering and a drive, all on a central spine. After a few run-ins
with pirates, they return to a shipyard and replace two cargo sections with a
weapons section and a mission section.

The new weapons run hot, so the ship needs more radiators. The best place for
them is along the spine, where they block part of the upper turret's field of
fire. The crew moves the turret forward and accepts the warning about the blind
spot that remains. With less than half of its volume now given over to cargo, the
ship no longer qualifies as a Freighter, so the captain registers it as a
Corvette.

## The Ship Designer

The crew can use the Ship Designer panel while the ship is docked. How deep they
go is up to them:

1. **Generate** - describe the ship and let the game design it.
2. **Refit** - keep the hull and swap its modules.
3. **Rework** - add, remove, move or reshape sections.
4. **Build from scratch** - start from an empty space and a single section.

At any point, the designer can fill the remaining slots automatically, or generate
a finish.

The designer includes:

- an exterior view for sections, external modules and finish;
- a cutaway view for internal modules and their neighbours;
- overlays for fields of fire, sensor coverage, heat, armour and centre of mass;
- a comparison of the ship's performance before and after the changes;
- tests that predict how the ship behaves under a full burn, in combat, or with a
  module disabled.

Anyone in the crew can propose changes to the design, but the captain approves the
refit and its cost.

Designs can be saved, shared, and used as the starting point for others. A refit
costs credits and time, and depends on what the shipyard can build or has in
stock.

## Damage and Repairs

The ship's layout is also its damage map. There is no global hit point value; each
module and section has its own health.

1. A hit lands at a particular point on the hull.
2. Any shield covering that point absorbs what it can, followed by the section's
   armour.
3. Whatever gets through damages the modules nearest the point of impact.
4. Damaged modules may leak, catch fire or explode, which can spread to their
   neighbours.

Damage appears in the same place on the hull, in the Structure panel and in the
performance of the affected module. The crew can make repairs in the field, but a
badly damaged module only returns to full condition at a shipyard.

A section that is destroyed breaks away from the ship, taking with it anything
attached only through it. Long, thin designs are therefore riskier than compact
ones. The players' ship is whichever part still has a working bridge.

### Shields and Armour

Shields and armour each stop some weapons better than others, so neither a single
weapon type nor a single defence is enough on its own.

|Weapon   |Against shields                               |Against armour                                                   |
|---------|----------------------------------------------|-----------------------------------------------------------------|
|Kinetic  |Heavy impacts strain them.                    |Stopped by thick armour, though armour-piercing rounds go deeper.|
|Missiles |One is absorbed. Many at once can strain them.|Damage thin armour, but do little to thick armour.               |
|Torpedoes|Can overwhelm them in one hit.                |Can break through even thick armour.                             |
|Energy   |Absorbed well.                                |Burn through slowly, if held on the same spot.                   |

- **Shields** need power and recover over time while their generator is working.
- **Armour** needs no power, but adds mass and stays damaged until it is repaired.

Small ships can't carry thick armour, so they rely on shields and on not being
hit. Larger ships can depend on both. A ship under fire from a laser can also roll
to spread the burn across its hull.

## Losing a Ship

A ship is lost when its last bridge is destroyed. For its crew the game is over, and
the players must register a new ship to continue.

The new ship is a fresh start. Nothing carries over from the old one: not its
credits, cargo, reputation or discoveries.

The galaxy carries on without them. As with a fallen or abandoned fortress in Dwarf
Fortress, the lost ship becomes part of the world's lore:

- The wreck stays in the galaxy, damaged as it was when it was lost, and can be
  found, surveyed and salvaged by later crews. Its logs, photos and discoveries are
  still aboard, and can be recovered if they survived.
- Its name, crew, deeds and final moments become part of the galaxy's history,
  which others may know of and talk about.

A crew can also choose to abandon its ship, which is remembered in the same way.

## Procedural Generation

The generator builds ships the way a player would:

1. Take the class, size and faction, along with the shipbuilder's style.
2. Arrange sections into a layout that suits the class and style.
3. Fit the modules every ship needs, then those its role needs. Ships with room for
   a backup bridge get one.
4. Swap modules one at a time to better suit the role.
5. Run the same checks the designer uses, and fix or retry anything that fails.
6. Apply a finish and generate the fine detail.

Shipbuilders differ in more than their finish. One might favour long spines with
exposed tanks, while another builds compact armoured wedges. This keeps two ships
of the same class from looking alike. The same inputs always generate the same
ship.

## Open Questions

- What does a lack of gravity do to the crew, if anything?
- What energy weapons are there besides lasers?
- How do shields and stealth work? These depend on the design of combat.
- What are the exact requirements for each class?

## Sources

- F-16: <https://en.wikipedia.org/wiki/General_Dynamics_F-16_Fighting_Falcon>
- Visby class: <https://en.wikipedia.org/wiki/Visby-class_corvette>
- Nimitz class: <https://en.wikipedia.org/wiki/Nimitz-class_aircraft_carrier>
- _Sirius Star_: <https://en.wikipedia.org/wiki/MV_Sirius_Star>
- O'Neill's Model 2:
  <https://nss.org/the-colonization-of-space-gerard-k-o-neill-physics-today-1974/>
- International Space Station:
  <https://www.nasa.gov/international-space-station/space-station-facts-and-figures/>
