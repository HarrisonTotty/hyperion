# Ship Modules in Detail

This is the companion to [Ship Design](ship-design.md). That document says how a
ship is put together from sections and modules. This one looks inside the
modules: what each has to define, how each of the ship's systems is run and goes
wrong, and how three machines behave from start-up to failure.

It is written for someone building the game, and for a player who wants to know
how deep the machines go. As in Ship Design, a **design target** is a number
chosen for play, to be adjusted once the game can be played.

## What Every Module Defines

Each kind of module has one definition. The simulation, the panels, damage, the
ship designer and the generator all read it, and nothing about the module is
written anywhere else. The player reads it too, as the module's data sheet.

| Part                    | What it states                                                                                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Body**                | Its slot type, volume, mass, shape, mounts and openings. The space it needs kept clear, for its exhaust, arc of fire or view. How many machines a group of them holds.                              |
| **Connections**         | What it takes and gives on each network, the hottest coolant it accepts, and what it does when supplies run short.                                                                                  |
| **States**              | Which of the [eight states](#states) it has, what moves it between them, and how long that takes.                                                                                                   |
| **Controls**            | Each setting or command, its range, and whether it needs `ARM` and then `EXECUTE`, the two steps that guard anything that can't be taken back.                                                      |
| **Readings and limits** | Each value it shows, with its unit, and where caution, warning and automatic trip lie.                                                                                                              |
| **Performance**         | How its output follows from its size, settings, supplies and condition.                                                                                                                             |
| **Stores**              | What it holds or uses up: charge, fuel, rounds, heat, starts, working life.                                                                                                                         |
| **Faults**              | Each way it can fail: the part, the cause, the effect, the first symptom, what the crew can do, and whether it can be put right in flight. If it can, how long that takes and which spares it uses. |
| **Procedures**          | How it is started, stopped and made safe. Each step is one command and one result to wait for.                                                                                                      |
| **Crew**                | How many people it needs in each state, whether a computer can stand in for them, and whether it can be worked by hand.                                                                             |
| **Trade-offs**          | What this model gives up for what it gains, its [options](#options), its signature and its cost.                                                                                                    |

A procedure is written once. The checklist a player follows is the same list
that `AUTO` runs and the designer tests.

A module without a panel of its own gets a standard page made from its
definition, so nothing aboard is ever out of sight.

### States

Every module uses the same eight states, so someone who has learned one can read
them all. A module may leave some out, but never adds its own.

| State      | What it means                                                                                 |
| ---------- | --------------------------------------------------------------------------------------------- |
| `OFF`      | Not running.                                                                                  |
| `STARTING` | Working through its start procedure.                                                          |
| `STANDBY`  | Ready, but not doing its job yet.                                                             |
| `RUNNING`  | Working inside its normal limits.                                                             |
| `OVERLOAD` | Giving more than its normal limit, for a time and at a cost in wear.                          |
| `STOPPING` | Working through its stop procedure.                                                           |
| `TRIPPED`  | Has shut itself down to prevent damage. Someone has to find out why before starting it again. |
| `FAILED`   | Broken. It needs a repair before it does anything.                                            |

### How Much Detail

Depth is worth having when the crew can see a consequence coming and act on it.
The number of switches isn't the measure. So a detail is only modelled if:

1. someone on the bridge can see it;
2. they can do something about it, in flight or in the designer;
3. it changes what happens to the ship;
4. the console can explain it in one line.

Anything else is folded into a larger figure or left out:

| System       | Modelled                                                                                             | Folded into one figure                                         | Left out                                           |
| ------------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------- |
| Power        | Buses, the ties that join them, breakers, priorities                                                 | Cables and converters, as a bus's capacity                     | Voltage, frequency, lighting and sockets           |
| Heat         | Each loop's temperature, flow and leaks                                                              | All the coolant in a loop                                      | Pressure along pipes, the temperature of each room |
| Reactor      | Output, temperatures, heat after it stops, core life                                                 | Control of the reaction, as a limit on how fast output changes | Control rods and the physics of the core           |
| Propulsion   | Feeds, chilling, chamber temperature, swivel, starts, life                                           | Turbopumps, as one condition                                   | Mixture, valve timing, slosh                       |
| Weapons      | Charge, heat, ready rounds, wear, feed                                                               | Hoists and loaders, as a rate                                  | The handling of each shell                         |
| Life support | Air, pressure, temperature, smoke and people, by section                                             | Food and water, as days left                                   | Plumbing, single rooms, one person's needs         |
| Computers    | Tasks, capacity and data paths                                                                       | Software, as running or not                                    | Files, processors, the network inside a computer   |
| Crew         | Named officers, and for each section, the number of people and the dose of radiation they have taken | Watches, as people available                                   | Where each person is walking                       |
| Structure    | Load and breaches, by section                                                                        | Stiffness, as a limit on acceleration                          | Bending and vibration                              |

There is also a ceiling on each module: **6 controls, 8 readings, 6 faults and 6
steps in a procedure**. A pair of opposites, such as start and stop, counts as
one control, and `AUTO` and `MAN` aren't counted because every module has them.
A module that needs more is split in two or simplified. These are design
targets, to be adjusted after the first three modules are built.

## Options

Reactors, main engines, FTL drives, shield generators, radiators and heavy
weapons each have two to four options, fixed at a shipyard. Other modules have
none. This is what a choice of model or option trades:

| Choice           | What it trades                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| Armour           | Stopping impacts, resisting lasers, mass, cost, solid or spaced                                 |
| Reactor          | Output for its mass, running temperature, shielding, time to start, what happens after it stops |
| Radiators        | Hot and small or cool and safe, fixed or folding                                                |
| Energy storage   | How much it holds against how fast it empties                                                   |
| Heat sink        | Closed and reusable, or open, longer-lasting, visible and used up                               |
| Main engine      | Thrust against reach                                                                            |
| FTL drive        | Warp or wormhole, then range, accuracy, spin-up, holding time and energy                        |
| Shield generator | Strength against the area it covers and its time to recover                                     |
| Gun              | Damage a hit against rate of fire and rounds carried. For rail guns, length against speed       |
| Laser            | Mirror size, which sets its range, against mass and how fast it swings round                    |
| Telescope        | Aperture against mass and how fast it swings round, and the band it sees                        |

### The Comparison

The designer compares a draft with the present ship, any saved design or any
class's requirements. The list is always the same, so that a crew learns to read
it:

- acceleration, delta-v and turning, each with tanks full and empty;
- FTL range;
- spare power and spare cooling;
- combat endurance;
- how long the shields last, beside how long the FTL drive takes to spin up;
- crew, days of supplies and signature;
- cost, and days in dock.

### Small Changes Away From a Shipyard

With a workshop, spares and time, a crew can change its own ship in small ways:

- run a module below its limit;
- move cargo and propellant to restore balance;
- lay one temporary line to replace one that was cut, which carries half as much
  (a design target);
- replace armour plates;
- move a small module to a slot of the same type.

The result works less well than a shipyard's, and shows as a fault until it is
put right. Lines are otherwise fixed in flight, though ties, valves and
priorities can always be changed.

## Ship Conditions

The captain can set every module's state and priority at once by choosing a
condition for the whole ship. There are four to start with, and the crew can
edit them or add more:

- _Docked_ runs only what an idle ship needs: life support, one computer,
  communications and the reactor's own needs. The designer's checks mean this
  when they say "idle".
- _Cruise_ is for ordinary travel.
- _Quiet_ is for [hiding](ship-design.md#signature). Engines, transmitters and
  shields are off, and radiators are folded or turned away.
- _Battle_ puts people on watch at the backup bridge, raises shields towards any
  known threat, and asks a player whether point defence may fire freely.

`AUTO` then keeps each module to its new state.

## Making Repairs

A repair clears a fault. It doesn't restore a module's condition, which takes a
shipyard. Every repair goes the same way:

1. **Find the cause.** An alert gives the symptom. A player works out from the
   readings, or by testing, which part is at fault. A party sent to the wrong
   part finds nothing wrong, and the time is lost.
2. **Send a party.** A ship has one repair party or more, up to about six,
   depending on its crew (a design target). On a large ship a party is a whole
   department. Each does one job at a time.
3. **Make it safe.** The machine is stopped and its lines are shut off before
   anyone touches it. Powering it up too soon injures the party.
4. **Do the work.** The fault's definition says how long it takes and which
   spares it uses.
5. **Test it**, before relying on it again.

Where the work is done changes how fast it goes. When two of these apply, only
the slower one counts. The speeds are design targets:

| Where                                | Speed                                 |
| ------------------------------------ | ------------------------------------- |
| With air and gravity                 | Full.                                 |
| Without gravity                      | Three quarters.                       |
| Without air, in suits                | Half.                                 |
| In a fire, or in dangerous radiation | None, until the danger is dealt with. |

Repair parties have suits, and so does the bridge. Nobody else does, so a
section that loses its air loses its watch too, and its modules need a computer
task to stay in `AUTO`.

Left alone, repair parties fight fires, patch holes and clear any fault whose
cause is known, in the order of the ship's priorities. They never lay a
temporary line or make other small changes without an order.

## The Ship's Systems

Each system below lists what it needs, what the crew can do with it, where its
limits lie, how it is run and how it fails. These are the starting lists for the
modules' definitions.

### Power

Reactors make electricity, stores hold it, and buses carry it. There are two
kinds of reactor, and they are different machines:

- **Fission** changes its output slowly, and has to be cooled even after it
  stops.
- **Fusion** needs a large charge to start it and makes almost no heat after it
  stops, but fails violently if its magnets lose their cooling.

As a design target, both shed at least about 3 W of heat for each watt of
electricity.

- **Supplies**: reactor fuel, start-up power from storage, cooling.
- **Controls**: output, ties between buses, what is switched off first, charging
  and discharging stores.
- **Limits**: each bus's capacity, how fast stores fill and empty, time in
  overload.
- **Procedures**: cold start, change over from dock power, bring back a dead
  bus.
- **Faults**: bus shorted, converter lost, storage cell on fire, reactor
  tripped.

#### Combat Endurance

For a while, a ship can fight on stored energy, with its heat going into sinks
instead of radiators. **Combat endurance** is how long that lasts before the
sinks are full or the stores are empty. Four things stop it being the answer to
every fight:

- Stores have a limit to how fast they empty and refill.
- The FTL drive charges from the same stores. A typical jump takes at least half
  of what a typical ship holds (a design target), so a crew that fights on its
  stores is spending its way out.
- Charged stores are dangerous to hit, and more so the fuller they are.
- Sinks have to be cooled again afterwards. An open sink boils its coolant
  overboard instead. It lasts about three times as long (a design target), but
  it can be seen and its coolant is used up.

### Heat

Each coolant loop runs at the temperature of its most delicate module. A hot
radiator sheds far more than a cool one: at 1,000 K, over a hundred times as
much as at 300 K. So reactors can share a hot loop with small radiators, while
crew and computers need a cool one with large radiators. Putting both on one
loop is allowed and usually a mistake, and the designer shows why.

Radiators unfold away from the hull, so the hull's surface doesn't limit them.
What limits them is how much open space they can see. Panels that face the hull,
each other or the star do little.

- **Supplies**: coolant, power for the pumps.
- **Controls**: flow in each loop, radiators out or folded, fill or dump a heat
  sink, isolate or join loops.
- **Limits**: the hottest coolant each module accepts, how much a sink holds,
  sunlight on the panels.
- **Procedures**: start a loop, fold the radiators before a fight, isolate a
  leak.
- **Faults**: leak, pump failed, panel holed, folding radiator jammed.

### Propulsion

Without FTL, a ship can go as fast as its engines take it and its bow can stand.
Gas and dust strike the front of a fast ship, so the designer works out a **safe
speed** from the thickness and layout of the armour there. Paper designs for
crewed fusion ships reach hundreds of km/s. The boldest uncrewed ones reach
about a tenth of lightspeed after years of thrust, and even there clocks barely
differ. Going faster takes a
[warp drive held below lightspeed](ship-design.md#engines-and-ftl-drives).

The designer shows delta-v with the tanks full, half full and with cargo aboard.
It also shows what each fuel scoop gains with the engines fitted. Scooped gas
has to be brought up to the ship's speed, and if that is faster than the
engine's exhaust, scooping loses more propellant than it gains.

- **Supplies**: propellant from named tanks, cooling, power for pumps and
  swivelling nozzles.
- **Controls**: throttle, tank selection, joining feeds, shutting down one
  engine of a group.
- **Limits**: chamber temperature, starts left, engine life, the load on the
  structure, the g the crew can bear.
- **Procedures**: chill, start, burn, cool down.
- **Faults**: one engine out, nozzle jammed, feed leaking, valve stuck.

### FTL Drives

|           | Warp drive                                                             | Wormhole drive                                                   |
| --------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Cost      | Grows with the ship's longest dimension, since the bubble encloses it. | Grows with the ship's mass. The mouth must pass its widest part. |
| Suits     | Short, round hulls.                                                    | Long, thin hulls.                                                |
| Under way | Can't steer.                                                           | No time passes under way.                                        |
| Arrival   | Releases a burst of particles ahead of the ship.                       | Keeps its old velocity. Radiators must be folded to go through.  |

The warp drive's burst is a hazard and not a weapon. It fades within a few
thousand km, which is less than the error in where a warp drive arrives, at any
speed (both are design targets). So nobody can aim it, though it can still hurt
whoever happens to be there. Raised shields absorb it as they would a particle
beam. The drive can't arrive near a planet, so a station in orbit round one is
out of its reach. A bubble that meets anything solid collapses first, so the
drive can't ram either. A port treats an arrival pointed at it as an attack.

A charged drive can be **held** ready, which lets a careful captain prepare to
leave. It makes heat all the while. After some minutes (a design target, not yet
set) it must be used, or its charge dumped. A ship can carry both kinds of
drive.

- **Supplies**: a large charge from the ship's stores, cooling, a position fix,
  distance from planets and stars.
- **Controls**: target and arrival, rate of charge, hold, abort.
- **Limits**: how long a charge can be held, cooling between trips, the drive's
  own hazards.
- **Procedures**: plan, charge, arm, go, or abort and dump the charge.
- **Faults**: charge leaking, drive hot, arrival less accurate than planned.

### Attitude Control

This system turns the ship and holds it steady, with thrusters for large turns
and momentum wheels for fine ones.

- **Supplies**: thruster propellant, power, a computer, a navigation set.
- **Controls**: control mode, thruster groups on or off.
- **Limits**: how fast the crew and hull can be turned, momentum wheels full.
- **Procedures**: align the navigation set, unload the wheels, change to backup
  control.
- **Faults**: thruster stuck open, thruster group lost, motion sensor drifting.

### Life Support

A breached section loses air at a rate set by the size of the hole. In a large
section, bulkheads close around the damage. A crew can also vent a section on
purpose to put out a fire. That starves the fire, though the rushing air can fan
it first, and it kills anyone still inside without a suit.

- **Supplies**: oxygen, water, filters to clean the air, power, cooling.
- **Controls**: for each section, seal it, vent it, refill it or move the crew
  out. For the whole ship, send everyone in danger to the
  [shelters](#nuclear-torpedoes).
- **Limits**: oxygen, carbon dioxide, pressure, temperature, smoke, hours in
  reserve.
- **Procedures**: seal a breach, starve a fire by venting, refill a section.
- **Faults**: leak, filter failed, fans stopped, smoke in the ducts.

### Shields

A shield turns what it stops into heat in its generator, and passes the push on
to the ship. That is why lasers, which carry almost no push, are absorbed well
but heat the generator, while heavy impacts strain it. The generator's emitters
are mounts on the hull, and each covers one **face** of the ship, up to six.

- A raised face keeps heat in as well as weapons out. Radiators under it can't
  shed, and sensors and antennas under it see less far.
- It opens for an instant to let out a round, a missile or a thruster's push,
  and for as long as a laser or a main engine fires through it.
- It is easy to detect.
- An overloaded face collapses, and the generator must cool before raising it
  again. A lost emitter leaves a gap until it is repaired.

As a design target, full shields hold against one opponent of the ship's own
size, nuclear torpedoes aside, for longer than the fastest FTL drive that fits
the ship takes to spin up.

- **Supplies**: power, cooling.
- **Controls**: standby, and each face raised or lowered.
- **Limits**: how fast it can absorb, how much heat it can hold, and how hard a
  blow its mounts can take.
- **Procedures**: raise, change faces, reset after a collapse.
- **Faults**: emitter lost, generator tripped.

### Weapons and Ammunition

- **Supplies**: rounds from a magazine, charge, cooling, a target tracked by a
  sensor.
- **Controls**: arm and make safe, fire, ammunition, rate of fire, charge.
- **Limits**: temperature, wear, ready rounds, where the hull blocks the arc of
  fire.
- **Procedures**: make ready, load, fire, clear a jam, make safe.
- **Faults**: jam, mount seized, charge store damaged, magazine on fire.

Each **payload** does its work in its own way:

| Payload         | Works by                                  | Notes                                                                                                 |
| --------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Slug            | Speed and mass                            | Can't explode in storage. Its damage grows with the square of the speed at which it meets the target. |
| Armour-piercing | A dense, long core                        | Goes deeper than its weight suggests, and does little on the way through thin parts.                  |
| High-explosive  | Contact, or fragments from a burst nearby | There is no blast wave in space.                                                                      |
| Nuclear         | X-rays and other radiation                | [Torpedoes only](#nuclear-torpedoes). It doesn't have to hit, and it harms friends too.               |
| Fragmentation   | A cloud of small fragments                | Strips radiators and sensors. Spaced armour stops it.                                                 |

Missiles carry fragmentation, explosive or small penetrating warheads. Torpedoes
carry very large explosive or penetrating ones, or a nuclear one.

A laser's range is set by the size of its mirror. A laser used as point defence
has to hold its shield face open, while a cannon opens it only for an instant.

As a design target, one point-defence laser can destroy a missile or torpedo
about 50 km from a Small ship, 100 km from a Medium one and 200 km from a Large
one, and farther from a station. It deals with one at a time, and needs about
five seconds for each, including the time to swing round. So three torpedoes
that arrive together at 3 km/s are one more than a Small ship's laser can stop
before they are within 10 km. A Medium ship's laser stops six, and a Large
ship's twelve.

A longer rail gun fires faster rounds, so the most powerful ones are too long
for a turret. One weapon on each ship may be a **spinal mount**. It uses one
Weapon slot, but runs in a straight line through several sections, takes its
volume out of each, and is aimed by turning the ship. A hit in any of those
sections can damage it, and losing one of them ends it.

Two more **energy weapons** are planned, after lasers. Shields absorb both well:

- _Particle beams_ reach through thin armour to harm crew and electronics. Mass
  stops them, such as a full tank, and they spread quickly.
- _Microwave beams_ blind sensors and upset computers, and do nothing to armour.

#### Dodging

A shot is aimed at where its target will be, so a ship that keeps changing
course is hard to hit from far away. The helm chooses a level of evasion ahead
of time, and the flight computer flies it: _Steady_, _Evasive_ or _Hard_. For
each level the panel shows the range beyond which guns can't hit the ship, and
the delta-v it costs a minute.

For example, with assumed numbers, take a ship 75 m long and 12.5 m wide that
can accelerate at 2.7 g. Side-on to the enemy, it dodges along its own length,
so a shot aimed at its middle misses once it has moved half of that, about 38 m.
With a tenth of its thrust, slugs at 10 km/s can't hit it from beyond about 53
km. It spends about 160 m/s a minute, so ten minutes cost 1.6 km/s, or about
half of the delta-v it might carry. At full thrust it could dodge from as close
as 17 km, but its propellant would last only two minutes.

Bow-on, the same ship is a narrower target and only has to move about 6 m, but
only its thrusters can push it sideways. At an assumed 0.5 m/s², it is safe from
beyond about 50 km, for only 30 m/s a minute, and it can't do any better. Its
main engines can only push it towards the enemy, so it can't slow down or run
without turning its stern to them.

These ranges are for one shot, aimed at where a steady ship would be. A spread
of shots, or a gunner who guesses well, can hit from farther away.

Evading also smears the telescope and spoils the ship's own aim. It uses
whichever engines can push the ship _across_ the line of fire, and the panel's
two numbers are for the way the ship is facing now. Weapon ranges are given as
the time a shot takes to arrive, to set against the time the target needs to
move.

A target that can't move can be hit from very far away. Stations are built for
that, with shields, lasers and patrols that a ship can't match.

#### Who Does What in a Fight

Every attack needs at least two stations. These are the usual jobs, though a
crew can divide them as it likes:

| Station        | In a fight                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------- |
| Captain        | Range, target, which ship condition to set, when to leave, and terms                              |
| Helm           | Evasion level, which side faces the enemy, lining up guns, spinal mounts and torpedoes            |
| Weapons        | What to fire, what to load, and when to charge                                                    |
| Engineering    | Combat endurance, which shield faces are up, and charging the FTL drive                           |
| Sensors        | Holding tracks for missiles and lasers, and reading what the enemy carries from its hull and heat |
| Communications | Decoys, jamming, talking to the enemy, and calling for help                                       |
| Damage control | Sealing sections before a hit, and repair parties after it                                        |

#### Nuclear Torpedoes

Only torpedoes carry nuclear warheads. There is one size to start with, equal to
about a million tonnes of TNT. From 1 km away, such a burst boils about 4 mm of
steel off whatever faces it. Its effect falls with the square of the distance.
The other figures here are worked out from that or chosen for play, and all are
design targets.

There is no air to carry a blast. Most of the energy leaves as X-rays, which
strike the whole side of a ship that faces the burst. The rest includes
radiation that goes through hulls and harms people.

| Burst         | What it does to things                                                                                                                                                                                                        |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Direct hit    | Destroys the section it hits, and any other that lies wholly within 100 m of the burst. What is left may [break apart](ship-design.md#breaking-apart).                                                                        |
| Within 300 m  | Burns through 50 mm of armour, shield or no shield. From 200 m it burns through 100 mm, and from 100 m, 350 mm.                                                                                                               |
| Within 1 km   | Ruins every radiator, sensor, antenna and light turret on that side, folded or not, and opens a thin hull. A raised shield face saves what is behind it once, then collapses.                                                 |
| Within 10 km  | Damages radiators, sensors and antennas on that side, unless they are folded or covered. Restarts every computer, which takes about a minute. A raised face prevents both. Destroys missiles, torpedoes and drones in flight. |
| Within 100 km | Blinds telescopes and cameras that are looking at it, for about a minute. Radar can still see.                                                                                                                                |

A burst makes a bridge [untenable](ship-design.md#losing-a-ship) if it destroys
the section around it, or burns through both the section's armour and the
capsule's own. Once the bridge's two minutes are over, a later burst can destroy
it, but only from close enough to burn through the armour that is left.

**People** are in danger from much farther away. Each place aboard has a **safe
distance**, which the designer shows: how far off a burst has to be for at least
half of the people there to live. It depends on how much mass is around them. A
raised shield face in the way halves it.

| Where                                        | Typical safe distance          |
| -------------------------------------------- | ------------------------------ |
| A small craft, or just inside a hull         | 100 km                         |
| Deep inside a Medium ship, outside a shelter | 30 km                          |
| A shelter in a Small ship                    | 10 km                          |
| Deep inside a Large ship, outside a shelter  | 10 km                          |
| A shelter deep inside a Large ship           | 1 km                           |
| A bridge's capsule                           | Any that the capsule survives. |

Half of those who take a dose of 2.5 to 5 gray die, and nearly all of those who
take more than 10. It isn't at once. They fall ill within hours and work at half
speed, and the deaths come over days or weeks. At the safe distance the dose is
about 2.5 gray, and halving the distance multiplies it by four. Anyone within a
third of their safe distance collapses in the first hour. A medical bay saves
about half of those who would have died.

A **radiation shelter** is a Crew module with heavy walls. People reach it from
its own section and the ones joined to it in about a minute, or half that in
_Battle_. A bridge's capsule has room for about ten, so a very small crew needs
no other. The same shelters serve in a stellar flare. While people are in them,
they make no repairs, and a machine without a computer
[loses its watch](ship-design.md#who-runs-the-machines).

##### Who Has Them

About one in four of a faction's warships has some. A **warship** is a ship of a
combat class in a navy's service. These are design targets for the generator,
and a faction may keep to anything from half to twice these rates:

| Ship                                            | How many have any                          | Torpedoes each |
| ----------------------------------------------- | ------------------------------------------ | -------------- |
| Small warship                                   | One in ten                                 | 1              |
| Medium warship                                  | Two in five                                | 2 to 4         |
| Large or Gargantuan warship                     | Three in four                              | 4 to 12        |
| Frigate                                         | Half as many as other warships of its size | As its size    |
| Fighter                                         | Only from a carrier that has some          | 1              |
| Pirate or mercenary                             | One in fifty                               | 1              |
| Civilian ship, or a patrol from a civilian port | None, unless it is smuggling them          |                |

No warship carries more of them than one laser on a ship of its own size can
stop. So between equals, they decide nothing until one side has lost its lasers.

A crew can judge the odds before a fight. A ship's size, class and colours are
plain to see, and a ship with no torpedo tubes can't fire one. Only a scan
counts them, from within about 100 km and with no raised shield face in the way
(a design target). A navy won't say, and a pirate may lie. A crew that knows
there are none can keep everyone at work when a torpedo comes.

##### Who Fires Them

Having one is ordinary for a navy, and firing one isn't. One costs about as much
as a new Tiny ship (a design target), so it is wasted on anything small. It can
kill friends 100 km away, and it frees the other side to answer in kind. So
captains threaten with one far more often than they fire it. The ones likeliest
to fire are at war and face a larger ship, a fleet or a station, or are cornered
with nothing else left. So leaving an enemy a way out is a real defence.

Firing one near a port or an inhabited world, or at a ship that isn't a warship,
is a crime to every faction. Those that hear of it hunt the ship that did it.
That goes for the players too (assumed, until factions are designed).

##### Firing One

The captain releases it and Weapons fires it, each with `ARM` and then
`EXECUTE`. `AUTO` never does either, and no standing order allows it. The
warhead arms itself a minute after launch, which is as long as people need to
reach a shelter. It bursts at its closest approach to the target or at a set
time, and makes itself safe after an hour.

It leaves only about 1 km/s faster than its ship. When it arms it is only about
60 km ahead, however fast the two ships are closing. So people just inside the
firing ship's hull need a raised face between them and the burst, or have to
shelter as well. A target that it reaches sooner is safe from it. A second one
has to follow more than 10 km behind, or the first destroys it.

##### When One Is Coming

It looks like any other torpedo until a ship scans it from close by, so the crew
has to guess, unless it knows that the other ship [has none](#who-has-them). One
that will miss by 50 km can still kill people just inside the hull, so they take
shelter from any that will pass within 100 km, or 50 km behind a raised face.

A crew that is watching has at least a minute's warning. At 3 km/s, a torpedo
covers 180 km in that minute, and takes over five minutes from 1,000 km.

An ordinary torpedo can **bluff** a crew into its shelters. It has to come from
as far away as a real one, because one that arrives within a minute of its
launch hasn't armed yet. On a Medium or larger ship, people deep inside can stay
at work, as long as a laser destroys each torpedo before it reaches their safe
distance. A Small ship in _Battle_ loses its repair parties and part of its
watch for about a minute and a half each time. The players and the computers
keep its main machines running, or the captain can take the risk.

| Station        | Before the burst                                                                               | Afterwards                                              |
| -------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Sensors        | Says when and how close it will pass. Then turns the telescopes away, and follows it by radar. | Finds the enemy again, and any second torpedo.          |
| Captain        | Decides when to send people to the shelters, and whether to leave.                             | Decides whether to fight on, run or ask for terms.      |
| Helm           | Burns across its path, then turns the side with the most mass or shield towards it.            | Regains control, if the flight computer had to restart. |
| Weapons        | Frees point defence. Lasers can reach it far enough out, and cannons seldom can.               | Finds out which turrets still turn.                     |
| Engineering    | Raises the face on that side, unless a laser has to fire through it. Folds the radiators.      | Resets the generator, and unfolds what is left.         |
| Communications | Calls back the ship's own craft, and talks to the enemy.                                       | Calls for help, and for a port with a hospital.         |
| Damage control | Moves people to the shelters, and seals the sections they leave.                               | Reads each section's dose, then sends out the parties.  |

Shooting it down doesn't set it off. Getting clear takes engines that are ready.
At full thrust, the 75 m ship [above](#dodging) gets its hull 1 km clear of the
path in 9 seconds, and 10 km clear in 28. The longer burn costs 730 m/s, nearly
a quarter of its delta-v. An 800 m ship at an assumed 0.25 g takes 34 and 92.
Turning across the path comes on top, and so does starting the engines, which
takes 80 seconds for a cold [nuclear thermal one](#a-main-engine). So small
ships that are ready run from it, and large ones rely on lasers, armour and
their own bulk.

##### Carrying Them

A crew can get them in two ways. The navy of a faction that trusts it issues
them, but only to a ship registered in a combat class, and wants every one
accounted for. Or the crew takes them from a warship's wreck. Damage doesn't set
them off, and about half survive with their magazine (a design target). Their
navy comes looking, so an old wreck has usually been emptied. The navy pays to
have its own back, and selling them to anyone else is a crime.

Civilian ports scan for them, and turn away any ship that has some. A combat
ship is expected to have them, and goes to a naval port instead. Any other ship
is taken for a smuggler.

Nuclear torpedoes use ordinary tubes and magazines. A hit on the magazine can't
cause a nuclear burst. But the torpedo's ordinary explosive can go off, and
scatter radioactive dust through the section. Nobody can stay there or make
repairs in it until a shipyard has cleaned it, so its machines need computers.
The crew can also cut it loose.

They don't replace other weapons. An ordinary torpedo is cheap, and can be used
close in or near friends. Missiles follow a target that dodges. And a crew that
wants cargo or a ship to salvage will find little left after a close burst. A
more distant one can leave the ship whole, but it kills only people who aren't
sheltered, and leaves few prisoners.

##### Planets and Stations

Thick air protects the people under it from a burst in space, though electronics
over a wide area may be upset (assumed). Torpedoes have no heat shielding and
break up in thick air, so they can't be used on the ground below. On a world
without air, they can. A station can't dodge, so it relies on lasers, patrols,
shields and shelters of its own.

### Sensors

- **Supplies**: power, cooling for cold detectors, a computer.
- **Controls**: where to point, passive or active, which targets to track.
- **Limits**: how near the star it may look, detector temperature, range against
  giving the ship away.
- **Procedures**: calibrate, search, acquire, hand a track to a weapon.
- **Faults**: blind sector, cooling lost, drift, track lost.

### Computers and Data

Each module that runs without people takes one computer task, so computers are
what [automation](ship-design.md#who-runs-the-machines) costs.

- **Supplies**: power, the coolest cooling, a data path to each thing they
  control.
- **Controls**: assign tasks, restart, isolate.
- **Limits**: how many tasks run at once, among tracking, flying and automation.
- **Procedures**: hand over to a backup, restart, drop tasks.
- **Faults**: computer down and its automation with it, data path cut, one
  sensor giving false readings.

### Communications

- **Supplies**: power, an antenna, a clear direction to point it.
- **Controls**: antenna, power, band, silence.
- **Limits**: signal against distance, the hull in the way, the delay of light.
- **Procedures**: find a signal, change antenna, go silent.
- **Faults**: antenna jammed, transmitter failed, jamming by an enemy.

### Gravity

A gravity generator is rated in g, and its pull adds to the ship's own
acceleration. A 1 g generator can cancel 1 g of thrust or hold the floor down,
but not both at once. It pushes on the ship as hard as it pulls on the crew, so
it can't move the ship. Its power grows with the space it covers and with the
square of its field, so 2 g costs four times as much as 1 g.

Each ship also has a **deck direction**. Decks can lie across the line of
thrust, like the floors of a tower, so that the engines give weight even without
a generator. Or they can lie along it, like an airliner's, which suits landing.

- **Supplies**: power, cooling.
- **Controls**: on or off, and how strong.
- **Limits**: its rating, against the ship's acceleration.
- **Procedures**: secure the ship, then switch off.
- **Faults**: a trip. In a hard burn, the crew feels all of the thrust at once.

Magnetic boots let people stand and walk without gravity, on decks of magnetic
steel. They don't stop the rest:

| When           | Effect of no gravity                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| At once        | Loose things drift, and the simulated crew works about a quarter slower (a design target).           |
| First few days | About half the crew are space-sick.                                                                  |
| After weeks    | Muscle and bone waste, and the g the crew can bear falls. Medical bays and exercise space slow this. |

### Docking and Landing Gear

- **Supplies**: power, a sensor to measure distance, and the dock's own power,
  coolant and propellant.
- **Controls**: extend, latch, release, dock supplies on or off.
- **Limits**: closing speed, misalignment, load on each leg, slope of the
  ground.
- **Procedures**: approach, capture, latch, check for leaks, connect supplies,
  and the reverse.
- **Faults**: latch failed, leg not locked, seal leaking.

## Three Machines, From Start to Failure

These examples show how a definition turns into something a crew has to manage.
**Their numbers are assumed.** They were chosen to be plausible and to agree
with each other, not to set the game's balance.

All three machines are aboard the same Small ship. It is 60 m long, encloses
3,600 m³ and weighs 1,440 t loaded. Its reactor feeds power bus A directly, and
bus B through a converter beside it. A tie further forward, normally open, can
join the two. An essential bus has a 150 kWh battery. Three coolant loops carry
its heat. The FTL drive and shields are left out to keep the example short.

| Loop | Runs at | Carries                                                | Radiators                  |
| ---- | ------- | ------------------------------------------------------ | -------------------------- |
| Hot  | 1,000 K | The reactor's 15 MW                                    | 147 m²                     |
| Warm | 500 K   | Gravity, engine pumps and weapons: 0.4 MW, plus bursts | 120 m², which shed 0.77 MW |
| Cool | 300 K   | Crew, computers and sensors: 0.1 MW                    | 121 m²                     |

The cool loop carries less than a hundredth of the reactor's heat, and needs
almost as much radiator.

### A Reactor

`RCTR-1` is a fission reactor that makes 20 MW of heat and turns 5 MW of it into
electricity.

| Part        | Definition                                                                                                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Body        | Core slot. One machine with two coolant pumps and two generators. A radiation shield covers the side facing the crew.                                                             |
| Connections | Gives 5 MW of power. Takes 210 kW for its pumps and controls, from the essential bus until it can feed itself. Gives 15 MW of heat to the hot loop. Needs a data path for `AUTO`. |
| Controls    | Output, from 20% to 100%. Start and stop. Each pump on or off. Allow overload (`ARM`, `EXECUTE`). Emergency stop (`ARM`, `EXECUTE`).                                              |
| Readings    | Electrical output, output available now, core temperature, coolant temperature, coolant flow, core life left, radiation in the crew sections.                                     |
| Limits      | Coolant leaving the core: caution at 1,055 K, warning at 1,060 K, trip at 1,070 K. Output changes by at most 5% of full power a minute.                                           |
| Stores      | Core life. The fuel lasts for years, so it is counted but not managed.                                                                                                            |
| Crew        | Four to start it and two on watch. In `AUTO`, one computer task can stand in for the watch.                                                                                       |
| Trade-offs  | 20% lighter than a heavier model, but shielded on one side only.                                                                                                                  |

| Phase        | What happens                                                                                                                                                                                                                                                                                                                           | What the crew sees and decides                                                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Starting** | 20 minutes from cold to the end of step 4, or 3 if still hot. (1) Essential bus on. (2) Pumps on, flow above 90%. (3) Start, and wait for the core to warm. (4) First generator up to speed, so the reactor feeds itself. (5) Connect it to its bus. (6) Raise the load, 5% a minute, which takes 16 more minutes to reach full power. | With the crew and computers still running, a cold start takes about 100 of the battery's 150 kWh. The ship can't try twice.                                           |
| **Running**  | Output follows demand. 15 MW leaves by the hot loop.                                                                                                                                                                                                                                                                                   | It is quiet. What matters is output available against output wanted. A 3 MW step takes 12 minutes to meet, so large loads need warning, or stored energy.             |
| **Overload** | Up to 120%. Radiators only shed more by running hotter, so the loop rises to 1,047 K, close to the caution. Each minute uses ten minutes of core life.                                                                                                                                                                                 | "You can have one more megawatt for ten minutes. What for?" With a quarter of the radiators lost, there is little left to offer.                                      |
| **Damaged**  | A quarter of the hot radiators is lost. At full power the loop would head for 1,075 K, and trip on the way. Held to 1,050 K, safely under the caution, it can run at 91%. With half of them lost, 61%.                                                                                                                                 | `AUTO` cuts output to 91% and says why. In `MAN`, the engineer has to do it before the trip. Someone has to find 0.44 MW to switch off, or let the priorities decide. |
| **Stopping** | A normal stop takes 10 minutes. An emergency stop takes a second, but the core goes on making heat: 720 kW after ten seconds, 180 kW after an hour, 64 kW after a day.                                                                                                                                                                 | **The hot loop must keep running after the reactor stops.** With no flow, the core gains 300 K in about 11 minutes. That is the clock the engineer works to.          |

| Fault           | Effect                                             | First symptom                              | What the crew can do                                                    |
| --------------- | -------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------- |
| Pump failed     | Output limited to 60%.                             | Flow drops, and that pump's speed with it. | Run on the other pump, and repair it.                                   |
| Coolant leaking | The loop slowly empties.                           | Flow falls while pump speed stays steady.  | Isolate the leak.                                                       |
| Generator lost  | Half the electricity.                              | Output halves while the core stays hot.    | Turn the core down, and shed load.                                      |
| Sensor false    | The reactor can't be trusted to look after itself. | Two core temperatures disagree.            | `AUTO` turns it down and reports. Someone works out which one is right. |
| Shield damaged  | The nearest crew are exposed.                      | Radiation rises in their section.          | Move them, or turn the reactor down.                                    |

### A Main Engine

`MAIN ENG` is a group of four nuclear thermal engines, which heat hydrogen and
throw it out at 9 km/s.

| Part        | Definition                                                                                                                                                                                    |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Body        | Engine slot, at the stern. Four machines, each 2 m from the ship's centreline. Its exhaust must be kept clear, and craft must stay out of the cone behind it that has no radiation shielding. |
| Connections | Takes 133 kg/s of hydrogen at full thrust, 100 kW from bus B, and a place on the warm loop. The heat of its own reactors leaves with the exhaust.                                             |
| Controls    | Throttle, from 50% to 100%. Start and stop (`ARM`, `EXECUTE`). Shut down any one of the four. Nozzle angle. Which feed to use.                                                                |
| Readings    | Thrust, the four chamber temperatures, propellant flow, nozzle angle, starts left, time to the end of the burn.                                                                               |
| Limits      | Chamber at 2,700 K normally, and 2,850 K for three minutes. Trip above that. Nozzles swivel 4°. 20 cold starts between overhauls.                                                             |
| Performance | 1.2 MN from all four, which is 0.085 g on this ship. A burn of 300 m/s takes 354 seconds and 47 t of hydrogen.                                                                                |
| Stores      | Starts, and chamber life.                                                                                                                                                                     |
| Crew        | One on watch during a burn. In `AUTO`, one computer task can stand in.                                                                                                                        |
| Trade-offs  | Twice the exhaust speed of a chemical engine, but slow to start, radioactive, and still using propellant after the burn.                                                                      |

| Phase        | What happens                                                                                                                                                                                                  | What the crew sees and decides                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Starting** | 80 seconds. (1) Thrusters push gently for 10 seconds to settle the hydrogen in its tanks. (2) Chill the lines for 30 seconds, using 80 kg. (3) `ARM`, then `EXECUTE`. (4) Climb to full thrust in 40 seconds. | The helm can't have thrust the moment it asks. Keeping the engine chilled and ready costs hydrogen every minute, and that is the captain's decision.                 |
| **Running**  | The burn follows the plan, and ends when the ship has changed speed by the right amount.                                                                                                                      | The helm watches the time left and where the ship points. Engineering watches four temperatures.                                                                     |
| **Overload** | 110% thrust at 2,850 K, for up to three minutes. Each minute uses ten of chamber life.                                                                                                                        | Used to escape. Over a 300 m/s burn it saves only 18 seconds, so it is worth most when seconds matter.                                                               |
| **Damaged**  | Engine 3 trips. Thrust falls to 75%, and now passes 0.67 m from the centreline. Swivelling the nozzles by 1.3° points it back through the centre of mass, 30 m ahead.                                         | The burn grows from 354 to 472 seconds, and the plan must be redone. If the nozzles are jammed too, the engine opposite must be shut down as well, which leaves 50%. |
| **Stopping** | Throttle down, then keep hydrogen flowing to carry away the leftover heat. The first hour takes about 1.5 t, and pushes the ship by a few metres a second.                                                    | The planner allows for it. Cutting the flow early saves propellant and risks the engine. An engine started again within the hour skips the chill.                    |

| Fault            | Effect                                    | First symptom                                     | What the crew can do                               |
| ---------------- | ----------------------------------------- | ------------------------------------------------- | -------------------------------------------------- |
| Engine tripped   | Three quarters of the thrust, off centre. | The ship starts to turn.                          | Swivel the nozzles, or shut down the one opposite. |
| Nozzle jammed    | Thrust can't be steered.                  | Nozzle angle stops following the command.         | Steer with thrusters.                              |
| Pump worn        | The engine runs hot.                      | Temperature rises at a steady throttle.           | Throttle down.                                     |
| Feed leaking     | Propellant is lost.                       | The tank falls faster than the flow accounts for. | Isolate the feed, and use another tank.            |
| Valve stuck open | The engine won't stop.                    | Thrust continues after the command to stop.       | Isolate the feed. Nothing else stops it.           |

### A Gun

`RAIL GUN 1` is a turret that fires 5 kg slugs at 5 km/s. It fills a bank of
capacitors, which store charge and release it all at once.

| Part        | Definition                                                                                                                                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Body        | Weapon slot, with one mount 4 m above the centre of mass. Its capacitor bank has four segments and weighs about 31 t. Its place on the hull decides its arc of fire.                                                                                       |
| Connections | Takes up to 3 MW from bus A, with bus B as its second supply, at low priority. Gives 94 MJ of heat a shot to the warm loop, through a heat sink that holds ten shots' worth. Takes slugs from one magazine, and a target from a sensor over the data path. |
| Controls    | Arm and make safe (`ARM`, `EXECUTE`). Fire. Ammunition. Charge level, which sets the slug's speed. Charging power. Dump the charge.                                                                                                                        |
| Readings    | Charge, time to the next shot, rail temperature, heat sink fill, ready rounds, rail wear, and whether the target is inside its arc.                                                                                                                        |
| Limits      | Heat sink: caution at 90%, and full stops it firing. It can't fire where the hull is in the way.                                                                                                                                                           |
| Performance | Each shot takes 156 MJ of charge and gives the slug 62.5 MJ. At 3 MW it recharges in 52 seconds.                                                                                                                                                           |
| Stores      | Two shots of charge, ready rounds, heat, and 400 shots of rail life.                                                                                                                                                                                       |
| Crew        | Three on watch when ready to fire. In `AUTO` it charges and tracks, but fires only on a player's order.                                                                                                                                                    |
| Trade-offs  | Far faster slugs than a cannon's, but it needs power, sheds heat and carries its own bomb.                                                                                                                                                                 |

| Phase        | What happens                                                                                                                                                | What the crew sees and decides                                                                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Starting** | 90 seconds to `STANDBY`: coolant flowing, mount free, rounds loaded, bank empty. Charging for both shots then takes 104 seconds.                            | A full bank holds 312 MJ, as much as 75 kg of TNT. **Charging early makes a hit on the gun much worse**, so when to charge is a real decision. |
| **Running**  | Fires every 52 seconds. The warm loop sheds part of the heat, and the sink takes the rest.                                                                  | About 12 shots in 11 minutes, then one every 4 minutes as the loop catches up. The first ten minutes of a fight aren't like the next ten.      |
| **Overload** | Charging at 5 MW takes 31 seconds a shot, and the sink fills in 6 minutes instead of 11.                                                                    | That is everything the reactor makes. Weapons asks, engineering says what must go without, and the captain decides.                            |
| **Damaged**  | One of the bank's four segments is lost. Every shot draws on all of them, so slugs leave at 4.3 km/s and take 231 seconds to cross 1,000 km instead of 200. | Still useful against a station, and much less so against a corvette.                                                                           |
| **Stopping** | Make it safe, then empty the bank. The charge can go back to the bus, or into the heat sink, which it fills by a third.                                     | Cutting the power alone leaves the bank charged.                                                                                               |

| Fault                | Effect                                                                 | First symptom                      | What the crew can do                              |
| -------------------- | ---------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------- |
| Bank segment damaged | Slower slugs, and a danger to everything near it.                      | Charge stops short of full.        | Isolate the segment, which makes the bank safe.   |
| Jam                  | A round is stuck, and the bank is charged.                             | The gun doesn't fire when ordered. | Dump the charge, then clear it.                   |
| Mount seized         | The gun works but can't turn.                                          | It stops following its target.     | The helm points the whole ship.                   |
| Rails worn           | Shots spread wider.                                                    | Wear passes its limit.             | Fire at shorter range. New rails need a shipyard. |
| Coolant leaking      | The sink no longer empties. Ten more shots and the gun stops for good. | The sink stays full between shots. | Choose the shots, or repair the leak.             |

### One Hit, All Three

The ship is charging its rail gun when a slug passes through the engineering
section.

1. **Damage** follows the slug's path. It crosses a hot radiator's pipe and the
   line of bus A, and stops there.
2. **Heat.** The hot loop isolates the radiator, which was a quarter of the
   total, so `AUTO` cuts the reactor to 91%.
3. **Power.** Bus A is dead beyond the cut. The rail gun changes to bus B, its
   second supply, but bus B can't carry it as well, and it has the lowest
   priority. So it is switched off with 60% of its charge aboard, as much as 45
   kg of TNT. The gravity generator is on bus A too, with no second supply, so
   the crew slows down and loose cargo moves.
4. **Alerts** name the system, the cause and the action:
   `EPS-1 BUS A LOST: close tie A-B or shed load`.
5. **The crew.** Engineering can close the tie, but bus B can't carry
   everything. Weapons has to say whether to finish charging the gun or make it
   safe. The captain chooses.
6. **If the reactor had tripped instead**, the battery would feed the crew, the
   computers and the pumps, which can run slower for a stopped core. Together
   they take 160 kW, so it would last 56 minutes. A hot start needs about 16 of
   its 150 kWh, so the crew would have 50 minutes to find the fault and try.
   After that, the ship is dead until someone brings it power.

Nobody has to script any of this. It follows from connections, limits and stores
that the three definitions already state.

### Putting It Right

This repair follows the same hit. The ship has a workshop, spares and two repair
parties. The times are assumed.

1. **Find the cause.** The alert says that bus A is dead, not where. With the
   tie open, Engineering closes the bus's breakers one at a time, from the
   reactor forward. Even the first module stays dead, so the break is in the
   engineering section.
2. **Choose the order.** There are three jobs: the bus, the radiator's pipe and
   the hole in the hull. With two parties, one job has to wait. Until the pipe
   is mended, the reactor stays at 91%.
3. **Decide about the air.** The section's air has gone and its watch has left,
   so a computer is running the reactor. Laying a new line takes 20 minutes at
   full speed, 27 without gravity and 40 in suits. Patching the hole and
   refilling the section takes 15 minutes first, uses stored oxygen, and feeds
   any fire that is left. So bus A is back in 42 minutes that way, or 40 without
   waiting. But with air in the section, every other job there goes faster too.
4. **Make it safe.** Both ends of the line must be dead before anyone touches
   it. Engineering opens the reactor's breaker to bus A. If the tie was closed
   to feed the rest of the bus, it has to be opened again. Either way, gravity
   is off until the job is done.
5. **Mend and test.** The party lays a temporary line past the break and gets
   clear. Engineering closes one breaker and watches the load before closing the
   rest.
6. **Live with it.** The temporary line carries half of what the old one did.
   The gun has the lowest priority, so it gets what the rest of the bus leaves,
   and charges more slowly. The line shows as a fault until a shipyard replaces
   it.

## Sources

- Nuclear thermal engines: <https://ntrs.nasa.gov/citations/20120003776>
- Crewed fusion ships: <https://ntrs.nasa.gov/citations/20050160960>
- Uncrewed fusion ships: <https://arxiv.org/abs/1005.3833>
- X-rays from a nuclear burst:
  <https://www.atomicarchive.com/resources/documents/effects/glasstone-dolan/chapter1.html>
- Energy to boil steel, worked out for iron:
  <https://webbook.nist.gov/cgi/cbook.cgi?ID=C7439896&Mask=2>
- Doses of radiation:
  <https://www.cdc.gov/radiation-emergencies/hcp/clinical-guidance/ars.html>
- No blast wave in space, and radiation that kills from far away:
  <https://www.nasa.gov/wp-content/uploads/static/history/conghand/nuclear.htm>
- Spaced armour: <https://ntrs.nasa.gov/citations/20030068423>
- Energy of TNT:
  <https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b8>
- Venting a fire: <https://ntrs.nasa.gov/citations/20260003546> and
  <https://ntrs.nasa.gov/citations/19970020617>
- Magnetic steel:
  <https://bssa.org.uk/bssa_articles/magnetic-properties-of-stainless-steel/>
- Space sickness: <https://ntrs.nasa.gov/citations/19850012345>
- Bone and muscle loss:
  <https://www.nasa.gov/humans-in-space/the-human-body-in-space/>
