# Changelog

The section for each version becomes the release notes on GitHub — see
`.github/workflows/build.yml`, which extracts it by heading and refuses to build
a release without one.

Headings must be exactly `## vX.Y.Z` to be found.

## v1.3.0

Easier to read, and easier to start.

**Text size.** More → Display now has Standard, Large and Extra large. Every
menu, panel and reading in the app grows with it; the first-run screen offers
the same choice before you have had to read anything small.

**Day colours that cover the whole app.** The old day/night icon only
recoloured the map — every panel, the menu and the readings along the bottom
stayed dark — and it forgot your choice on every launch. Display → Colours now
offers Night, Day (dark ink on warm paper, like a printed topo sheet) and Auto,
which switches at sunrise and sunset where the map is centred, worked out
offline. Your choice is remembered. Night vision still wins: turning it on
always goes red-on-black.

**A clearer start.** The welcome screen now says the one thing that matters
before you lose signal — download your state — and its big button takes you
straight there. Until you have a state, a banner on the map and the first item
in the menu say the same, instead of a notice that disappeared after nine
seconds. Menu headings carry a plain-words hint ("Instruments — measure,
compass, line of sight"), and Viewshed is now called Line of sight.

**Find my state.** Map packs has a Find my state button that uses your
location to show the state you are in — or the two or three you are near the
border of — instead of a fifty-name list. It only asks for location when you
tap it. An empty start or destination in Get there now says what tapping it
offers, and the map's layer chips explain themselves on hover.

**Safety notices.** The first time you open the Handbook or Plants, a "Read
this first" notice says plainly that this is not medical advice or plant
identification: call 911 in an emergency, take a first-aid course, check with
a professional or someone who knows local plants, and call Poison Control
(1-800-222-1222) for a suspected poisoning. After you tap "I understand", a
shorter warning stays at the bottom of both panels, and the field manual now
opens with a note that it is a 2002 Army manual with outdated parts.

**More of the field manual corrected.** Eleven more passages that current first
aid overturns now carry a warning saying what to do instead: the Universal
Edibility Test (it does not catch the plants that kill), inducing vomiting or
giving salt water for poisoning, ice and tannic acid on burns, a blind finger
sweep before rescue breaths instead of compressions first, pressure points
before a tourniquet for life-threatening limb bleeding, guessing antibiotic
doses, urine on wounds, maggot therapy, resetting dislocations, tick removal,
and waiting for a heatstroke victim to stop sweating. The poison hemlock card
no longer says its sap blisters skin in sunlight — that is a different plant.

**Fixes.**
- A kit item was flagged expired on its printed date; it is now good through it.
- Standing inside a lake, Camp check measured the distance to the far shore.
- Handbook search finds British spellings (diarrhoea, litre, haemorrhage) and
  ignores accents.
- Printed maps carried tomorrow's date on any US evening.
- Find showed a Clear pin button when there was no pin.
- With Auto colours, the switch at sunrise or sunset waits for the map to stop
  moving rather than redrawing it mid-pan.
- In season promised a salmon run anywhere west of Kansas; now only on the
  Pacific slope.
- Going to a fine grid reference (100 m or 10 m) zoomed out to the coarse view;
  an MGRS reference with unequal digit groups is now rejected rather than
  misread.
- Turning a plan's stops into marks could duplicate marks already saved.
- Elevation lookups across the antimeridian (western Aleutians) read the wrong
  tile.
- Exported GPX files with control characters in a name could not be re-opened.
- A failed save left a half-written file behind; deleting a state left its
  scratch files.
- The Back up everything button showed an empty box instead of its icon on
  some systems. The map's attribution line no longer grows into the legend.

## v1.2.4

A full review, and what it found.

**The field manual told people to drink kerosene.** The handbook reproduces FM
3-05.70, and some of that manual is decades out of date in ways that hurt
people: kerosene, saltwater and tobacco as dewormers, "limit fluids" for
diarrhoea, cutting and sucking a snakebite, releasing a tourniquet every ten
minutes. Worse, extraction had flattened two of its tables, so the snakebite
"Do not" list now read "Give morphine or other CNS depressors" and the frostbite
"Don't" column sat under "Do" — "Rub injury with snow". The tables are rebuilt,
and every passage that current guidance overturns now has a warning in front of
it saying what to do instead. Potassium permanganate, elderberry and oak got the
same treatment.

**The bleach dose for 8.25% was half what it should be.** The quick card said
one drop per litre; EPA says two, the same as for 5–6%. Modern bleach is mostly
8.25%, so this was the common case.

**Cancelling an edit erased what you were editing.** Tapping outside the
"Allergies" prompt while fixing someone's phone number deleted their
allergies; cancelling a kit item's unit or expiry deleted those. Cancel now
leaves a field as it was.

**A restore could report success and save nothing.** When the marks file
couldn't be read — the one situation where the app tells you to restore — the
restore put your pins on screen, said "Backup restored.", and then failed to
write them. It now saves first and only then says so. A failed read also stays
failed until a restore or restart, rather than being cleared by a later read
while panels still held empty copies that their next save would write over
everything. A marks file damaged by a crash now falls back to the last good copy
instead of locking the app — and the damaged file is kept beside it as
`marks.damaged-….json` rather than saved over, since it is one change newer.
Both copies are flushed to disk before they are renamed into place.

**Routes were sometimes not the shortest.** The route search's priority queue
changed an entry's priority without moving it, so occasional trips came back up
to 14% longer than the best road. A destination right next to the road end you
were already at reported "no route". A route still being computed when you
asked for another, or pressed Clear, could finish afterwards and be labelled
with the wrong destination or undo the Clear.

**"Days of food" was multiplied by the household.** A three-day go bag for three
people said nine days. It is now divided by the people it feeds, the way water
already was. A four-person go bag also no longer packs four stoves.

**Rotating a phone to landscape left the menu dead.** The parked sheet kept
`inert` when the window crossed into the desktop layout, so nothing in the menu
answered taps until you turned the phone back.

**Teammates' dots stopped ageing while the mesh panel was closed**, so a radio
that had gone quiet stayed green. Distances to teammates were measured from the
middle of the map rather than from you, and a radio whose clock ran fast showed
as live forever.

**Deleting a state mid-download.** Delete stayed available while terrain or
forest roads were downloading, and the download carried on writing into the
deleted pack, then reported "terrain ready". It is now refused until the
download ends. Terrain with failed tiles no longer marks itself complete, so
"Finish terrain" is offered. Exported packs are written under a temporary name
until complete, and import refuses a truncated pack instead of replacing a good
one with it.

Also: Camp check says when it could only search what is on screen instead of
claiming there is no water within two miles; a GPX export can no longer be
broken or injected into by a malformed backup; dialogs keep keyboard focus and
only the top one answers Enter; expiry dates are checked; ramps are no longer
suggested in the West; a national preserve no longer says hunting is
forbidden; and the magnetic model is no longer applied past its 2030 expiry.

**Looks.** The screen-mode icons are drawn rather than typed. The day/night sun
was a full-colour emoji on Linux and the night-vision half-moon was a speck;
they are now one size and weight everywhere and go red under night vision with
everything else. The Sun & moon icon draws the lit side of tonight's moon, not
just how much of it there is. The map's scale bars are no longer hidden behind
the menu on a desktop; panels slide in from the edge; keyboard focus is visible;
and the overview is called "US overview" instead of repeating the app's name
under its own title.

**Corrections to the manual now look like corrections.** Each warning in front
of an outdated passage was set as one more section heading, in a chapter full of
them. It is now a callout in the warning colour, with what to do instead beneath
it, so it is read before the passage it overrides. The snakebite aftercare got
two more: no heat on the bite at any stage, no breaking the blisters, and water
by mouth only to someone awake enough to swallow — never forced.

**Plants know where they grow in every state, not eighteen.** "Recorded here"
came from USDA's per-state lists, which exist for only 18 states and are thin in
some of those — Pennsylvania's held 77 species, so ramps, the plant the state is
known for, showed as recorded in North Dakota and Oklahoma and nowhere else. The
ranges now come from USDA's per-species distribution, which covers all fifty
states and DC: ramps in thirty eastern states, water hemlock in every state but
Hawaii. Fungi still have no range, because USDA does not hold them.

**Seasonal forest roads say when they are open.** Get there's warning read the
dates for cars, high-clearance vehicles and ATVs only, so a seasonal motorcycle
or OHV trail came back as "Seasonal: 123" with no dates at all. It now finds the
season from whichever vehicle class has one.

**iOS 15.4 or later is now required.** iOS 14 is no longer supported. That is
what let the map engine move to MapLibre 6, which needs WebGL2 — something iOS
14 never had — and which closes a security advisory in the code MapLibre uses to
clean up attribution text. 15.4 rather than 15.0 because MapLibre 6 relies on
JavaScript that arrived in 15.4. Every iPhone that ran iOS 15 can update to
15.8, so this drops no hardware that iOS 15 supported.

**Under the hood.** Built on Tauri 2.12 and MapLibre GL JS 6. The map's worker
is now bundled with the app and transpiled for the oldest supported WebKit, so
nothing reaches a phone in a form it cannot parse. The release workflow
writes the auto-update manifest once, after both platforms have built, instead
of letting the Linux and Windows jobs race to write it — and refuses to publish
if either platform is missing from it. Every action that handles the signing key
is pinned to an exact commit.

## v1.2.3

**A backup you can still restore after deleting the app.** On iPhone, "Back up
everything" wrote the file into GridDown's own storage. The Files app shows that
as "On My iPhone → GridDown", which reads like a folder outside the app. It is
not one: iOS deletes it along with the app. So the backup was being kept inside
the very thing it insures against — delete GridDown, and the pins, tracks, plans,
checklists and roster went, along with the copy that was supposed to bring them
back. This was found the way these things usually are.

Backing up on a phone now opens the system save sheet, so the copy goes where you
put it — iCloud Drive, On My iPhone, a memory stick, another app — and stays
there when GridDown doesn't. Restoring already read from anywhere, so getting it
back is unchanged.

**It will not tell you a backup is safe when it isn't.** Dismissing the save
sheet is not a backup and is no longer recorded as one, so the readiness check
keeps asking rather than reporting a file that will not survive. Picking
GridDown's own folder in that sheet is refused outright, because that is exactly
the copy that goes missing. And the app no longer says "Saved to Files → On My
iPhone → GridDown" before the sheet opens — it read like an instruction, and it
was one worth not following.

**The Marks panel says what is in the file.** Your pins, tracks, plans,
checklists and the roster — names and medical details included. That is worth
knowing before you decide where to put it, and it is the reason this file is
worth treating like a document rather than like a map.

**A comms plan on its own counts as something to back up.** The check for
"anything worth saving" looked at pins, tracks, plans, checklists and the roster,
but not at how you have agreed to raise each other. A household that had filled
in only that was told there was nothing to back up.

## v1.2.2

**On iPhone, the crosshair was not where the app thought it was — until you
turned the phone.** The map measured itself a frame too early. WKWebView lays
the page out once more after the app's script has run, with the final window
bounds and the safe-area insets, and MapLibre discards exactly one notification
that its container has changed size — on the assumption that it can only be
repeating the measurement just taken. On iOS the discarded one is the real one,
so the map spent the rest of the session drawn at the size it was built at,
pinned to the top left of the screen.

The location dot sitting off the crosshair was the visible half of it. The
centre of the map is not the centre of the screen once the two are different
sizes, and the centre of the map is where every crosshair reading comes from:
the grid reference and the elevation in the collar, the camp check, the
viewshed origin, a pin dropped at the crosshair, a stop added to a plan. Each of
those was answering for a point beside the one you had lined up — the same
offset, in the same direction, every time, and how much ground that covers
depends on how far in you are zoomed.

Turning the phone to landscape and back genuinely fixed it, because rotating
fires two more of those notifications and neither of them is the first one. The
app now holds the map to the size of the window rather than trusting that it
will be told.

## v1.2.1

The rest of the review that 1.2.0 shipped without.

**A grid reference with digits missing dropped a confident pin.** `10T DK 12345
67890` names a 1 m square and `10TDK` names a **100 km** one, and both parsed to
a single lat/lng shown to five decimal places — so a reference read over a radio
with numbers dropped put a mark up to 70 km from where the person was, with
nothing on screen saying which of the two you had. Find now says the square size
("10 km square"), rounds the coordinates to match, and stops zooming in past
what the reference can support. A reference with an odd number of digits is
refused outright rather than split somewhere arbitrary.

**"No route" where a road 160 m away was perfectly reachable.** Components are
labelled undirected, so a destination on the far side of a one-way — the other
carriageway of a divided highway, the wrong end of an exit ramp — shares a
component with you and cannot actually be driven to. The search that fails
already knows everything it *can* reach, so instead of giving up it now finishes
at the nearest place it can get to and says how far short that leaves you.

**An interrupted track recording is no longer lost.** It lived only in memory
until you pressed Stop, and iOS kills a backgrounded app whenever it likes — a
phone in a pocket is a backgrounded app. Each fix is now mirrored to local
storage, and the next launch offers the recording back with its length and when
it started. Offered, not saved: only the person who walked it knows whether it
is worth keeping.

**The elevation profile sampled one line and labelled it with another's
distances** — linear in lng/lat while measuring along the great circle, which is
508 m apart at the midpoint of a hundred-mile leg. And a corrupt DEM tile
decodes to −32,768 m under the terrarium encoding; that was being returned as a
real elevation instead of the "no data here" the gap warnings depend on.

Also: prompts keep their OK and Cancel above the software keyboard on short
phones, where they used to sit underneath it; the plan and checklist rows
announce and operate as controls for VoiceOver instead of being silent divs; and
the viewshed and the measure tool now say in the code why they disagree about
target height by 1.7 m, which is deliberate — one asks what ground you can see,
the other whether you could see a person standing on it.

## v1.2.0

**The app now holds the plan, not just the map.** Everything GridDown did before
answered a question you ask standing in the weather. This release adds the half
you are meant to answer at the kitchen table, months earlier: where you are
going, how you get there, what you do when that way is shut, what is in the bag,
and where you meet if you are apart.

**Get there forgot every route the moment you closed the panel.** It computed a
road-following path from the map pack and then threw it away — so the one thing
you could never do was work out the way out while you still had power, signal
and a clear head, and *keep* it. There is now a **Save to plan** button on every
result, and what it saves is frozen: the geometry, the turn list, the distance,
and a note of which map pack and which build produced them. A frozen route
redraws with the pack deleted, the app offline and the router never invoked.
Recomputing is offered. It is never required.

A plan holds more than one route, because one blocked bridge should not end it —
the primary draws solid in the overprint magenta, alternates dashed in the
lifted hue. It also holds **stops** (rally points, caches, fuel, water, shelter,
medical, and ground to avoid), the **go/no-go conditions** decided while calm
rather than at 3am, and one sentence for what happens if you are not together.

**Stops can be on the route rather than beside it.** Add a fuel stop, a cache or
a rally point and the plan offers to rebuild the route through it; accept and it
is routed start → via → destination, one leg per span, joined into a single
route with the road either side of the stop shown once rather than twice. Stops
stay in the order you added them and can be taken back off the route, which
re-routes without them. **Avoid** stops are never offered — that kind names
ground to stay off, and routing through it would be precisely backwards.

It offers rather than does. The rebuild needs the map pack and takes seconds,
and a rebuild that fails leaves the old route exactly where it was — the same
rule Get there already follows, for the same reason: you must never end up with
less than you had a moment ago.

Routes are always made by **Get there** — the plan's **Add a route** opens it,
and the route you work out comes back to the plan you started from without
asking which one. There is no hand-drawing: a line laid down with a fingertip
knows nothing about one-way streets, road classes or the Forest Service
overlay, and it would sit on the map looking exactly as authoritative as one
that does.

**Kit** is the new checklist panel: a 72-hour go bag, a vehicle kit, a
shelter-in-place list running from thirty days to a year, medical, documents and
comms. Tick what you have, and put a date on anything that lapses — because
rotation is what actually kills preparations. A bag packed once and never opened
is a bag of expired water tablets, flat batteries and medication that stopped
working two years ago, and the tickbox will still say you are ready. The
progress bar goes red when something has expired, whatever the percentage says.

**The menu has been re-ordered around what you reach for.** Plan and Kit join
Find and Get there at the top, and in the command bar on a phone. Marks moves
in with the instruments. The **Handbook** leaves the Library group — it was
styled quiet there on the grounds that a library is read before you leave, which
is wrong for the one book you open when something has already happened — and
becomes a button of its own. There is also a **Clear route** in the menu, shown
only when there is a line to clear: a route from Get there and a plan drawn on
the map could each previously only be taken off from inside the panel that drew
it, which meant first working out which of the two it was.

**Readiness now checks all of it**, which is the whole point of that panel: it
exists to be read while things are still fixable. It will tell you that a plan
has no alternate route, that a route was built from a map pack you no longer
have downloaded, that a route is over a year old and the roads may have moved,
that four items in the go bag expired, and that nobody has written down an
out-of-area contact — the one distant number everybody calls when the local
lines fail together, which is how a scattered group finds itself again.

**The Handbook has twenty new guides.** FM 3-05.70 is a superb reference and a
useless plan: it answers "how do I purify water" and not "it is day three and
the taps are off". The new **playbooks** are that missing half, in order — the
first hour, the first day, the first week, the first month, the first year, go
or stay, and coming home. The **guides** cover what a military survival manual
has no reason to: sanitation and human waste, water at household scale, food
preservation, growing and seed saving, medical beyond first aid, dental, power
and fuel, comms discipline, barter, children and the elderly, and morale.

Everything here is stored on this device and nowhere else, in the same
atomically-written file as your pins and tracks, and it is included in **Back up
everything**. Note that a backup now contains the roster — names, and the
medical facts a stranger would need — so treat that file like a document rather
than like a map.

### And a review of the whole app before shipping it

**Restoring a backup destroyed things it never mentioned.** The confirmation
named pins, tracks and plans, and the restore also wrote the roster, both
checklists and the comms plan — so recovering a deleted pin from a March backup
silently deleted every person's blood group, allergies and medication. It now
names every slice it is about to overwrite, with counts both ways. A corrupt
entry in a restored file could also brick the Marks panel permanently; bad
entries are dropped now, not the panel.

**Turning an iPhone 8 sideways removed the entire menu.** The bottom-sheet
layout switched on at one screen width and the command bar that raises it at
another, and between the two there was no way to reach anything. The sheet also
overshot the top of the screen on a notched phone, putting its drag handle out
of reach, and GET THERE was cut off by the bottom edge at 320pt. All measured,
all fixed.

**The elevation profile bridged gaps by counting samples rather than measuring
ground.** Over a hundred-mile line of sight that was 1.9 km of invented ridge
presented as a measurement. The router treated the rare "one-way, the other
way" tag as a two-way street, and fused the two carriageways of a divided
highway into one road you could drive the wrong way up. Area was 1,799x too
large for anything drawn across the antimeridian, which in the US means the
Aleutians.

**And a pass over every word of survival content.** The foraging card's plant
button opened the field manual's Universal Edibility Test — taste it and wait
eight hours — which contradicts this app's own standing rule and does not work
on the things in its own dataset. It opens the plant panel now. Every wild food
the card names carries what will hurt you if you get it wrong, held by a test
the way the plant dataset's own pairing rule is. Heat stroke was described by
the wrong sign; the tourniquet card omitted "never over a joint"; hypothermia
omitted "handle them gently"; choking and CPR were missing from the card headed
"the big ones"; pool shock had no purity spec, dose or oxidiser warning; and
Readiness said "You're ready to go dark" on the strength of map packs and a
backup date. It now says what it actually checked, and what it cannot.

## v1.1.8

**Terrain that half-downloaded no longer claims to be there.** If a terrain
download was killed rather than failed — the app closed, the machine slept, the
process went away — the tiles it had already written stayed on disk and the app
counted them as terrain installed. Pressing **Terrain** then did visibly nothing,
on a state the list said had it.

Found on a real install: one state's terrain directory held 390 MB of zoom 12 and
no other zoom at all, beside another state holding a complete pyramid. The tile
queue is worked from the deepest zoom back, so a run that dies leaves exactly
that: the bottom of the pyramid and none of the rest.

Everything downstream of "is terrain installed?" was reading bytes on disk, so
all of it pointed the wrong way. The state row stopped offering to add terrain,
which removed the only way to finish it. The Terrain button appeared and toggled
as though it worked. And hillshade asked for elevation at whatever zoom the map
was on — a state opens at zoom 7 — found nothing there, and drew nothing, while
the contour lines, which start at zoom 11, had nothing either. Terrain could only
appear if you were already zoomed most of the way in.

A finished download now says so, in a marker recording the zoom it built to, and
the state row offers **Finish terrain** with how far it got. That resumes: every
tile already on disk is kept and checked without being fetched again.

Terrain you have already downloaded in full will ask to be finished once, because
it predates the marker. That run reads the tiles it already has, downloads
nothing, and completes in seconds.

## v1.1.7

**A forest-road download that fails tells you why.** The Forest Service's own
server went to completing the TLS handshake and then resetting every request,
which is theirs and not this app's — but two things here made it land worse than
it had to.

**The download gives up less easily.** Counting the roads in a state is the first
thing it does, before a byte of road is asked for, and it was the one step with no
second attempt: a single dropped connection there ended the whole download, while
the very same blip three pages deep would have been ridden out. The paging loop
has retried with backoff all along. The count does now too.

**And the message says which failure it was.** It used to read `error sending
request for url` followed by the entire query — three hundred characters of
geometry and field names in a toast, and not one word about what went wrong,
because the actual cause sits one layer below what gets printed. For the outage
above it was "connection reset by peer", four levels down.

You now get one of four sentences, and never the URL:

- no internet — the server couldn't be found;
- the Forest Service server closed the connection, which is their trouble and not
  yours, so try later;
- it took too long to answer;
- it answered with an error status.

A download that dies because the wifi dropped no longer reads exactly like one
the Forest Service refused.

## v1.1.6

**The bottom of the screen, and where you actually are.** The dock gives back
21pt of map and stops painting a strip of dead bar under the buttons; the
location dot stays on the crosshair instead of walking off it; and a route
recomputed from where you are standing no longer leaves the map marking you
somewhere else.

**The command bar owns its own edge.** The home-indicator inset was reserved
*below* the bar — 34pt of bar-coloured surface past the end of the button
dividers, which reads as a gap that is not part of the bar. It was not inert,
either: that strip belongs to the dock, which ignores pointer events, so a thumb
landing at the very bottom of the screen fell through to the map and could open
an identify card. The bar carries the inset itself now, so its dividers, its
press state and its active indicator all reach the glass.

- **The dock is 116pt, against 137.** The bar is 44pt — the height of an iOS tab
  bar's items — against 58, and the collar 38 against 45. 87.9% of the screen is
  map, against 85.7%.
- **The labels sit in the bar rather than at the top of it.** Shortening the bar
  alone made that worse, not better: the glyph and label come to under 30px, and
  the inset cannot hold content, so the shorter the bar the bigger a share of it
  that dead space became. The buttons hold out half the inset instead of all of
  it — 19pt of air above the labels against 35 below, with 21pt of daylight over
  the indicator.
- **The grid reference keeps its 44pt tap target** on a 38pt strip by reaching up
  over the map, where nothing is painted and nothing else is underneath.

**Locate puts the crosshair on you, and keeps it there.** A sharpened GPS fix
landing during the flight to your position was being thrown away. The test for
"has the user panned away?" read the camera *mid-animation*, where it is
somewhere between start and destination by definition, concluded they had, and
dropped the refinement — after the dot had already been redrawn at it. The dot
walked off the crosshair and stayed there, 46px out in the case this was
reproduced from. The whole decision now waits for the camera to arrive.

- **A tap on a lit locate button brings you back.** It used to advance to
  heading-up regardless, and on a phone whose compass permission has been denied
  that fails, switches locate off, and moves the map neither time.

**Get there finds you as fast as the map button.** The two were on different
calls. The button has watched-and-sharpened since 1.1.5 — the position the phone
already has arrives in about a second, and the GPS refines it in place — while
the panel still asked for a single high-accuracy fix, which from cold means
waiting for CoreLocation to actually acquire GPS. Ten to thirty seconds reading
"Getting your location…". Both are on the fast path now: in a harness where the
single shot answers at 14 seconds, the panel has a position at 0.9. Routing
starts on that first fix and the refinements move the dot without recomputing
under you — and if the fix it started from was rougher than 100m, the result says
so, because a start that loose can snap to the wrong road.

**One place to record where you are.** The dot, the accuracy circle and the
position every panel reads now move together, or none of them do. Only the
locate button used to draw it, so a route recomputed from your real position
drew its line setting off from a spot the map still marked as you, and the water
card took a fix without drawing anything at all.

**The legend reads like a key.** Specimens sit in a fixed gutter, so every label
starts on the same column — the 9px spring-and-well dot used to pull its label
11px left of the line samples above it. Labels are set in the collar face, which
is where the width came back: 198px against 244. What a row is *for* reads first
and its qualifier second, instead of both sharing an em dash. A hairline marks
where one overlay's block ends, and one "Who may drive" heading replaces the
`MVUM:` that was repeated down five rows.

**The recompute button is out of the legend's way.** It used to clear the legend
by a hand-measured 110px, which was the legend's height with its three base rows
and nothing else — switching on public land, or the forest roads, grew the legend
straight up through it, 195px of overlap with every overlay on. It sits centred
now, in a band between the map's bottom furniture and the legend, and the legend
steps up by exactly that band when a route is drawn. Neither measures the other.

**Fixes**

- Drumming on the zoom button no longer zooms the whole app. iOS reads two quick
  taps as double-tap-to-zoom, and page zoom is deliberately on — the viewport
  lock that would suppress it also costs pinch-zoom, which WCAG 1.4.4 requires.
  Controls now decline the double-tap gesture and keep pinch-zoom, which also
  drops iOS's 300ms delay after every tap.
- Tapping "My location" in Get there twice no longer leaves two GPS watches
  running. The picker does not disable itself, and the watch outlives the fix it
  resolves from.
- A route recompute no longer reuses a position up to five minutes old on desktop
  or in a browser. The five-minute window is right for a dot that goes on
  sharpening under a following camera, and wrong for a question asked once.
- The legend cannot grow past the top of the screen, however many overlays are
  added to it.
- Night vision and battery saver now dim the recompute button along with
  everything else, instead of leaving one bright white control on a red screen.
- **The scale bar leads with miles and feet.** Both bars are still there, the way
  a quad prints them, but imperial is the one on top — MapLibre stacks controls in
  a bottom corner in reverse, so the imperial bar had been sitting underneath the
  metric one since it was added.
- **The camp check reads in feet and miles.** It was the one card still telling
  you water was "about 300 m away" while the collar above it read in feet. The
  thresholds it scores against stay metric, because that is the unit the terrain
  and water layers arrive in; only the sentence converts.

## v1.1.5

**Find actually finds things, routes stop lying, and the GPS lets go of the
radio.** A maintenance release, but a large one: the place index was missing
most of the map, long routes refused outright, and a location fix kept the GPS
running long after it had the answer.

**Find knows six times as much.** The index read the pack's `places` layer down
to zoom 10, on the assumption that villages appear by then. They don't — in this
basemap most localities arrive at zoom 12, and everything outside `places` was
being decoded and thrown away. Oregon went from **372 findable names to 24,000**:
wilderness areas, glaciers, reservoirs, state parks, named highways, cliffs and
rims, plus **10,732 Forest Service road names** from the MVUM overlay, which had
been sitting on disk unsearchable.

- **Results say what they are.** "Green Lakes Trailhead — parking" and "Mallard
  Marsh Campground — camp_site" now read *trailhead* and *campground*. Where the
  data's own word is a generic bucket, the name decides: a `water` polygon called
  Cougar Reservoir is a reservoir.
- **Repeated names are told apart.** Oregon has seven Clear Lakes. Each row now
  carries its distance, direction and the nearest town — *lake · 40 mi WNW · near
  Sisters* — and the nearest is listed first.
- **Accented places are reachable.** Cañon City answers to "canon city", which
  matters when there is no way to type ñ on the keyboard this app is used with.
- The destination picker in Get there now describes and orders results the same
  way Find does, instead of printing raw data tags in arbitrary order.

**Routes go further and wander less.** Bend to Burns, Portland to Bend and
Newport to La Grande all answered *"that's too far apart"* while sitting on a
pack that contained the whole road. They route now. The gaps the router bridges
are an artifact of tile resolution, and treating them as fixed made it detour
around every seam it couldn't cross — Bend to Government Camp came out **151
miles against a real drive of about 105**, and now comes out 115.

- **Recalculate without opening the panel.** A route is a snapshot from where you
  were standing when you asked for it. A ↻ Recalculate button now sits on the map
  whenever a route is drawn, and falls back to the crosshair — saying so, clearly
  — when there is no fix.
- **The whole route is framed**, instead of its southern end sitting behind the
  command bar.
- Forest Service seasonal dates are read from the right column. Three of the nine
  vehicle classes stored theirs under a different name, so a road open only June
  to October could print as **open**.

**The GPS stops when it has the answer.** Location watches were never being torn
down — the permission to cancel them was missing from the iOS build, so every fix
you ever took kept the radio running for the life of the process. Locate now
shows the first position the phone can give and sharpens it in place, then lets
go. Repeated taps join the running fix instead of stacking another watch.

**Under the hood.** Route graphs build 2.6–5.1× faster and use 4.5–5× less
memory (a long route held 408 MB of adjacency; it now holds 91), and route
search itself is 2–4× faster. The search index build allocates far less. All of
it verified against the real Oregon pack as byte-identical output — the same
routes, the same places, in the same order.

**Fixes**

- Text you couldn't reach: the fishing card ran off the bottom of the screen with
  no way to scroll, every identify card sat 73px under the command bar, and the
  Sun & moon panel hid a third of itself.
- Tap targets across the app meet the 44px minimum the stylesheet already
  claimed twice — including the layer chips, the legend and the map controls.
- Pinch-zoom works again.
- The viewshed overlay was drawn up to 330 m north of the ground it describes.
- Printed grid labels on the right-hand margin could name the wrong square.
- A downloaded pack stays on the Map packs list, at the top, so terrain and
  forest roads can be added while you still have a connection.
- Waypoint and track timestamps survive a GPX round-trip; imported routes are no
  longer named after their first waypoint.
- Security: a feature name from a map pack, or a Meshtastic node's name, could
  inject markup into the Get there panel. Escaped, and the webview no longer
  exposes its command surface as a global.

## v1.1.4

**Edible and dangerous plants, with pictures.** A new **Plants** reference under
Off the land: 33 plants, photographed, with what each one looks like, where and
when it grows, and — the part that matters — what it is confused with.

Nothing edible is ever shown on its own. Open wild carrot and you meet water
hemlock first, before a word about eating it. Open wild onion and death camas is
right there, with the one test that separates them: *if it does not smell of
onion, it is not an onion*. Every entry carries a "How to tell" — a single thing
you can check in the field, not a paragraph of description. A true morel is
hollow from tip to base; a destroying angel has a cup around its buried stem;
water hemlock's root is chambered and no edible root in that family is.

The deadly plants come first in the list, always, because the cost of missing
them is not the same as the cost of missing a meal.

- **Marked for your state.** Plants recorded where your map pack is get a
  "Recorded here" tag. Nothing is ever hidden on that basis — the official state
  records are patchy, so an unmarked plant may still grow at your feet.
- **Wild food links through.** Plant names in the Wild food card are now
  tappable and open the full entry, so a habitat guess leads to the warnings
  rather than stopping at a name.
- **84 photographs**, every one public domain or CC0, credited. Where a picture
  is of a close relative rather than the exact species, it says so on the caption.

The safety warning stays pinned to the bottom of the panel rather than sitting
at the end of a long scroll. This is a reference, not an identification — it
cannot tell you what you are holding, and it never pretends to.

## v1.1.3

**A new look, and public land you can tap.**

The interface has been redesigned around the thing it actually is — a map sheet.
A USGS topographic quad puts its instruments in the printed margin, so that is
where GridDown puts them now: a **collar** along the bottom edge carrying your
grid reference, your elevation, and a live **declination diagram** showing the
angle between true north and where a compass needle actually points here. You
cannot take a bearing off a map without that number, and it is computed offline
like everything else.

The old green console colouring is gone. The map is full of meaningful colour —
brown forest roads, cyan water, green public land — and chrome that was also
green competed with it. Everything around the map is now neutral, so the map
reads first. One colour is reserved: **magenta marks what you added to the
sheet** — your pins, your recorded tracks, your route. It is the overprint colour
a real quad uses for exactly that, and no terrain feature ever uses it.

- **Public land — tap to identify.** Turn on Public land and tap any area to see
  which unit you are standing in, what kind of public land it is, who runs it,
  and whether you may camp, hunt, or light a fire there. Wilderness areas are
  called out as wilderness — no vehicles, no bicycles — and military land is
  reported before anything else, whatever you tapped it for. Where the map has no
  name for a patch of forest, it says the ownership is unknown rather than
  guessing.
- **A command bar on phones.** Find, Get there, and Mark are now permanently
  under your thumb, with everything else behind **More**. The menu starts out of
  the way instead of covering the map.
- **Real typefaces, bundled.** The app asked for fonts it never shipped, so on
  Windows and Linux it silently fell back to Arial. It now carries its own.

Fixes: the blur behind the legend and dialogs never worked on iPhone; five of the
nine slide-out panels ignored the notch, putting their close button under the
status bar; six panels had long lists push their own content off-screen instead
of scrolling; and the legend could sit on top of the map attribution.

## v1.1.2

**Saving files works on iPhone and iPad again.** Back up everything, Export GPX,
and the PDF map export all failed with "Operation not permitted" — they were
saving to a Downloads folder, which iPhones don't have. They now save into
GridDown's own folder, which you can open in the Files app under **On My iPhone
→ GridDown**, and the app tells you to look there rather than printing a long
internal path. Sharing a map pack was broken the same way and is fixed too.

Your pins and tracks were never affected — they live elsewhere on the device and
are included in the normal iCloud backup.

## v1.1.1

A small fix: every overlay chip now shows the same green highlight when it's on.
Terrain, Public land, Water, and Wild food previously only dimmed when off and
had no "enabled" fill, so an active Water chip looked different from an active
Shelter or Forest roads chip. Now the whole Overlays row is consistent.

## v1.1.0

**Finding food off-grid.** This release is about staying fed and watered when the
map is all you have — and it all works with no signal, on your device.

- **Water** — turn on the Water layer and every lake, river, and creek stands out.
  Tap one to see what fish are likely there, how to catch them, and how to make
  the water safe to drink. Springs and wells show on the map too.
- **Wild food** — the land twin of Water: tap woods, meadows, or farmland for the
  wild plants and game likely there this season, with a hard warning about
  poisonous lookalikes and a link to the handbook.
- **Camp check** — point the crosshair at a spot and get a verdict — good, fair,
  poor, or avoid — from the slope, how far the nearest water is, tree cover, and
  whether the land is public or off-limits.
- **In season** — what's worth fishing, foraging, and hunting where you are this
  month, plus the season's main hazard to watch.
- **Nearby water** — a distance-sorted list of the named lakes, reservoirs,
  rivers, and creeks closest to you; tap one to head there.
- **Find** now searches lakes and rivers by name, and shows your saved pins the
  moment you open it.

**A cleaner, bigger survival handbook.** Rebuilt from a clean, born-digital
edition of the U.S. Army Survival Manual (FM 3-05.70) — no more garbled scan
text — and expanded with nine field appendices, including a large edible and
medicinal plant guide, ropes and knots, venomous snakes, and dangerous fish.

Your location still never leaves the device.

## v1.0.0

**GridDown is 1.0.** A topographic map of every US state that keeps working with
no signal, no Wi-Fi, no internet at all — for the backcountry and for when the
grid is down. This is the public release; the app you have been testing, now on
the App Store and downloadable for desktop.

Everything runs on your device once a state is downloaded: streets, Forest
Service roads, trails, terrain with hillshade and contours, a true-north
compass, an offline route overview, waypoints and tracks, a survival handbook,
and more — with your location never leaving the phone.

No new features over v0.1.12; this is the same build, versioned for launch.

## v0.1.12

**The compass goes to your location first.** Opening the Compass panel now finds
where you are and centres the map there, so the needle and the declination
figure are for your actual spot — not wherever the map happened to be left.

**Your location dot sits exactly on the centre crosshair.** After locating, the
blue dot drifted a pixel or two off the crosshair; it's drawn as part of the map
now instead of as an overlay, so it lands precisely where the map is centred.

## v0.1.11

**One location button, like other map apps.** The map's locate button now
cycles: tap to find yourself, tap again to turn the map to face the way you're
pointing (centred on you, not the crosshair), tap once more for north up. The
separate compass button is gone, and "My location" has been removed from the
menu — it was the same action, in a place the map already covers.

**On iPhone, only the system location prompt now.** Asking for your location
used to bring up two boxes: the real iOS one, and a second "localhost would like
to use your location" from the web layer underneath. The app now reads location
natively on a phone, so there is just the one iOS prompt. Nothing about where
your location goes has changed — it still never leaves the device.

**The mode buttons at the top of the menu have labels.** Theme, night vision,
battery saver and sun/moon now say what they are under each icon, all the same
size and with room to breathe.

**The corner map controls and scale bars match the app.** The zoom and locate
buttons, and the distance scales, were plain white boxes; they are dark with
green markings now, like everything else.

**The legend no longer overlaps the coordinates.** On a phone the legend card
sat on top of the position readout at the bottom; it now sits clear above it.

**The Readiness page's close button clears the status bar.** Its × was tucked
under the clock and battery where it couldn't be tapped, like the other panels
already handle.

## v0.1.10

**The legend on the map is readable, and stays out of the way.** It shipped in
v0.1.9 with near-invisible text and, on a phone, floating on top of the menu.
Now it has proper light text in the app's own font, and sits behind the menu so
raising the menu covers it.

**The map turns to face the way you're pointing.** A new button by the zoom
controls: tap it and the map rotates so your heading is up, following as you
turn, like orienting a paper map. It uses the compass only — no continuous GPS —
so it costs almost no battery, and one more tap puts north back up.

**The menu fits its content.** With the legend moved onto the map, the bottom
sheet was left with a big empty gap under it that showed the map through. It now
ends right at the last item. The menu is either up or minimized to its handle;
drag or flick between the two.

**The map controls match the app.** The zoom and locate buttons in the corner
were plain white boxes; they're now dark with green icons like everything else.

**The two "add" buttons line up.** Add terrain and Add forest roads under an
installed map pack were different shapes and colours; they're now the same
button, told apart by colour alone.

## v0.1.9

**How do I get there is easier to use.** Start and destination are now two clear
slots. Tapping either opens one picker that searches the towns in your map pack,
lists your saved pins to reuse, and lets you drop on a point on the map or your
own location — instead of the old scatter of buttons. Your pins are finally
explained where you'd look for them.

**The legend is on the map, not buried in the menu.** A small card in the
corner, which you can collapse to just its title. Its public-land and forest-road
rows still appear and disappear with those overlays.

**Recording a track tells you what's happening.** While it runs you see the
distance, point count and time so far, and that it keeps recording if you close
the panel. Finished tracks now show their length and date, with a button to
frame them on the map — so you can actually find what you recorded.

**Searching moves the menu out of the way.** Pick a place and the bottom sheet
drops down so you can see where the map jumped to, instead of it hiding behind
the menu.

**The update button is gone on iPad, as it should be.** iPhone and iPad update
through the App Store, so a check-for-updates button never belonged there. It was
showing on iPad because iPadOS pretends to be a desktop; it's now decided by what
the app actually is, not what the browser claims.

**Top buttons clear the notch.** The zoom and locate controls no longer hide
under the clock and battery on the status bar, where they couldn't be tapped.

**The Map packs list is tidier.** A pack that's downloading extras keeps its name
and controls on one line, with the downloads shown as a clean list below.

## v0.1.8

**The map shows up before you download anything.** A fresh install opened on a
grey screen: the bundled overview map of the whole country was there, and simply
never drew. Downloaded states were fine, which is what made it look like the
overview map was missing rather than unreadable.

The two are loaded by different machinery, and only one of them could serve a
map. A map pack is read in pieces — a few kilobytes at a time, wherever you have
scrolled to — and asking for a piece of the bundled copy returned the whole
11 MB file instead, which the reader refuses rather than guess at. Downloaded
packs were always read by the part that handles pieces properly; the bundled one
now goes the same way.

It never showed up in development because the development server does support
reading files in pieces. It only breaks in a real build, which is why it took
running it on a phone to find.

**The compass stops spinning the wrong way past north.** Walking through north
sent the needle almost the whole way around backwards, then unwound it again
coming back. The needle is turned by handing an angle to the browser, and 359°
to 1° is a difference of minus 358 unless you say otherwise. It now always takes
the shorter turn — two degrees, in the direction you actually turned.

**The menu scrolls at the half-open position.** Pulled halfway up, everything
below the fold was unreachable without dragging the sheet all the way open. The
sheet is full height and slides rather than resizes, so the lower half was
genuinely off the bottom of the screen, and the menu had no idea it needed to
scroll. It is now told how much of it is actually on screen.

**The sheet moves better.** A quick flick now carries it to the next position
instead of springing back — a fast throw barely moves the sheet before your
finger leaves it, so it used to look like the gesture had been ignored. And the
animation now lasts as long as the distance deserves, rather than one fixed
duration that was slow for a nudge and abrupt for a full-height throw.

**The four buttons along the top are the same size.** Night vision was a
half-inch taller than its neighbours, left over from when it was a full-width
button with a label on it. The whole row is now one size, and a touch-sized one.

**Renaming a pin and importing a pack work on iPhone.** Both asked a question
through the browser's own text prompt, which iOS does not implement — it answered
"cancelled" instantly, every time, so renaming a waypoint quietly did nothing and
importing a pack from a file whose name we could not read just stopped. Neither
reported an error, because as far as the app could tell you had pressed cancel.

**Questions are now asked by the app itself.** v0.1.7 fixed confirmations that
were being skipped rather than shown; this replaces the last of the borrowed
machinery. Every yes/no and every "type a name" is now drawn by GridDown, looks
the same on a phone and a desktop, takes Enter and Escape, hands focus back where
it came from — and, unlike anything routed through the platform, is covered by
tests. The bug in v0.1.7 was invisible precisely because that path could not be
tested.

## v0.1.7

**Downloading a state is one file now.** It never was a file: the app rebuilt
each state on your phone out of a shared archive of the whole planet. Oregon
took 65,160 separate requests averaging 8 KB each, and most of the wait was
round trips, not data. All 52 states are now cut ahead of time and published as
finished packs, so downloading one is a single request. Oregon takes seconds.

**Downloads survive a dropped connection.** A half-gigabyte file over a phone
connection will be interrupted, so a download now resumes from the bytes already
on disk instead of starting over, and a retry re-sends only what was lost. Every
finished pack is checked against a fingerprint published alongside it before it
counts as installed; one that arrives damaged is discarded rather than kept.

**A fresh install opens on a real map.** v0.1.6 drew the states as outlines,
which was better than an empty screen but still not a map. The app now ships a
coarse map of the whole country — 11 MB — so a new install opens on real coast,
rivers and roads, and you can find the state you want before downloading it.

**Alaska builds at all.** It could not be prepared: it is fourteen times the
work of California, not through any fault of its own but because it genuinely is
that large that far north. It is now cut one zoom level shallower, which is a
quarter of the work. The map still zooms in; detail simply stops sharpening a
step earlier — a fair trade for Alaska existing.

**Every yes/no prompt was skipped, not shown.** Deleting a map pack, restoring a
backup of your pins and tracks, and installing an update all went ahead without
asking. The confirmation was being requested in a way that could never return an
answer, and the check treated "no answer yet" as yes — so the action always
proceeded and an error was logged after the fact. Plain messages were unaffected,
which is why nothing looked wrong. The restore is the one that mattered: it is
the guard standing in front of replacing every pin and track you have, and it
had stopped standing there.

**Interrupted downloads no longer leave hundreds of megabytes behind.** A
download that died partway left scrap that nothing would ever read or clean up —
323 MB of it on the machine this was found on. It is now cleared before a
download starts, so the space comes back before it is needed rather than after.

**The app icon has rounded corners** on Windows, Linux and macOS. iOS and
Android are left square on purpose: both round icons themselves, and a
pre-rounded image shows its own dark corners inside the system's mask.

_Also: fixed a packaged build made on a developer's machine swallowing their
local map and terrain data — 953 MB of app where 13 MB was correct — and the
app refusing to start in development at all since the pack builder was added._

## v0.1.6

**The app shows a map on first launch.** A new install has no map data — a
single state is hundreds of megabytes, so you choose what to download — and
until now that meant opening to an empty screen with a notice over it. It now
draws the states as outlines, so there is something to look at and something to
aim at. It costs no extra download: the outlines come from the state list the
app already ships.

**The bottom sheet moves properly.** It was animating its own height, which
relaid out the entire menu on every frame of a drag and felt rough. It now slides
instead, which never touches layout. The part you can grab went from a 4-pixel
line to a 30-pixel strip, plus the title bar.

**Menu items are tiles instead of a long list.** Two columns rather than one,
which roughly halves the length of the menu, with tap targets at Apple's 44-pixel
minimum.

**No hamburger button on phones.** The sheet is the control — drag it down to get
it out of the way, up to use it. The button did the same job as the gesture and
left a pill in the corner that collided with the map controls.

**Downloads are faster again, and this time it was measured.** Raising how many
requests run at once had barely helped. Giving each worker its own connection
took a Rhode Island download from 21.4 to 14.0 seconds. Sixteen at once is where
it stops helping — thirty-two is slower — and the benchmark that established
that ships as a test.

> **Correction (v0.1.7).** This entry originally blamed HTTP/2 multiplexing.
> That was wrong: HTTP/2 is not in this build at all, which `cargo tree` shows
> plainly and which nobody checked before publishing. The real cause was the
> blocking HTTP client — every client owns one background thread, so sixteen
> workers sharing one client funnelled sixteen "parallel" downloads through it.
> The fix and the numbers above are unchanged; only the explanation was wrong.
> See v0.1.7 for what the measurements eventually turned up.

## v0.1.5

**The menu now fits a phone.** It used to be a fixed panel pinned to the
top-left, which on a phone covered most of the screen and sat on top of the
scale bar and coordinates. On narrow screens it is now a sheet along the bottom:
drag it between a peek, half screen and nearly full, with the map visible above
it throughout. The ☰ button still means what it always did — the menu disappears
completely and leaves the small corner pill.

iPad and desktop are unchanged. The narrowest iPad is 744 px and the breakpoint
is 700, so only Split View ever sees the sheet.

**State downloads are much faster.** Every request used to wait for the one
before it, which a wired desktop hid and a phone did not: a phone's round trip is
several times longer, and that delay multiplied straight through. Two phases were
sequential — working out which tiles to fetch, which meant hundreds of directory
reads one at a time, and the download itself. Both now run six requests deep.

Fixed along the way:

- The rule meant to lift the scale bar clear of the sheet never applied, because
  MapLibre ships the same selector at the same specificity and loads later
- The sheet's heights used `dvh`, which needs Safari 15.4, in a build targeting
  iOS 14 — the sheet would have had no valid height at all there
- A second finger on the drag handle hijacked the drag and stranded the first

## v0.1.4

**The iOS app became real.** It compiles on every push against a macOS runner —
no Mac required — and a signed build now goes to TestFlight on demand, so it can
be installed on a real iPhone.

- The app ships as **GridDown**. The project was still named `tauri-app`
  underneath, and iOS takes the home-screen name from exactly there
- The `go-pmtiles` sidecar is gone. Extracting a state happens in-process, which
  iOS requires — it forbids spawning subprocesses — and takes 57 MB off every
  desktop build
- Build checks that fail loudly rather than quietly: the permission usage strings
  must survive into the built app, and the app icon must be ours and not Tauri's

## v0.1.3

- The compass reads true north, correcting for magnetic declination with NOAA's
  World Magnetic Model, offline
- US Forest Service roads and trails, colour-coded by what you may legally drive
  and marked where access is seasonal
- Teammate positions over Meshtastic LoRa radio, with no cell towers involved
- Printed map sheets carry a real MGRS grid, labelled in both margins
- The menu folded down from five sections to four, and Find now accepts a place
  name, a grid reference, coordinates, or one of your own saved pins
