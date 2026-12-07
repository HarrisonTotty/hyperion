# HYPERION Spaceship Bridge Simulation Game

HYPERION is a spaceship bridge simulation game that is a mixture between Artemis
and No Man's Sky. Players work together as positions on a ship as they navigate
an actual-size procedurally-generated galaxy.

## Core Features

### Powered By Rust, Electron, and Typescript

The game server (`hyperion-server`) is written in Rust, while HYPERION's frontend
(`hyperion`) is written as an Electron+React typescript application.

### Everything is Procedually Generated

Alien races, factions, languages, civilization history, planets and their
biomes, solar systems, stars, ships - all of it is procedurally generated with
realistic parameters. Nothing feels copy-paste.

### Embedded LLMs for Dynamic AI & Enrichment

Local models are invoked to generate detailed descriptions where needed. Chat
models roleplay as other ships and use tools exposed to them to directly steer
gameplay AI.

### Extensive Realism

Every aspect of the simulation and the frontend is crafted to provide a
exceptionally realistic experience. Plant size, behavior, and composition
reflects real astrophysical expectation. Each station console offers
flight-simulator-level attention to detail. Aliens and their civilizations feel
genuinely unique and evolved from their host planet.

### A True Space Sandbox

#### Explore the galaxy

* Travel anywhere in a life-sized galaxy.
* Experience the effects of time dilation and the old light of distant stars.
* Explore and survey planets with scans and remote-controlled vehicles.
* Mine them for valuable resources.
* Catalog features, events and lifeforms.

#### True-scale Tactical Space Combat

* Engage other ships at huge distances or warp in close.
* Command allied ships and fighters to aid you in combat.
* Leverage a variety of energy and kinetic weapons with realistic parameters.
* Deploy countermeasures, launch decoys, and take the fight to the surface of
  planets to outmaneuver and outsmart your opponent.

#### Expansive Customization, Trade, & Diplomacy

* Trade with ships, stations, and cities on planets.
* Customize your starting ship with new weapons and modules when docked.
* Trade in your ship or purchase a new one.
* Complete quests for factions to improve your relationships.

## Documentation Layout

* `docs/agent/brainstorming/` - Agentic brainstorming documents.
* `docs/agent/plans` - Agentic action plans for implementing new features.
* `docs/frontend/ux-guidelines.md` - Visual/UX design guidelines.
* `docs/development/` - Developer docs: prerequisites and platforms, running and configuring the
  server and client, and the checks (`just ci`, `just smart-ci`, the hooks).
