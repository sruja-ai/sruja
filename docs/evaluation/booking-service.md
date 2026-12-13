# Booking service, inside (the Component design pack's sample)

*Drawn by the builder on 13 December as the sample of the Component design pack, which is the way into it for someone new. It is not one of the twenty systems, and nobody has judged it. Two things in it are drawn wrong on purpose, and the review asks about them and about nothing else. The questions are prompts for a conversation, not a verdict on the design. [The summary](SUMMARY.md) says how the other drawings were made and what they showed together.*

![Booking service, inside](images/booking-service.svg)

The picture is the app's own export of the drawing, with its key. The export does not draw the layer bands, so a table below says which layer each block is in.

| Drawing | Blocks | Connections | Questions | Cards | Marked noise |
| --- | --- | --- | --- | --- | --- |
| The pack's sample | 10 | 10 | 3 (High 0, Consider 3, Info 0) | 2 | Not judged |

## What was drawn

The inside of a booking service: ten blocks and ten connections, in the pack's four layers, with the two stand-ins that a diagram reached from another has.

| Layer | Blocks |
| --- | --- |
| Presentation | Booking screen (component), Booking (interface) |
| Application | Booking flow and Availability (components), Pricing (interface), Rooms held (in-memory state) |
| Domain | Price list (domain model) |
| Infrastructure | Ledger adapter (adapter) |
| In no layer, at the edge | Gateway and Ledger queue, which stand in for blocks drawn in full in the diagram of the system |

Each layer says what it needs from below as an interface of its own, and the layer below carries it out. The screen depends on the Booking interface, and the flow implements it. The flow depends on the Pricing interface, and the price list implements it. Nothing goes out of the program except through the ledger adapter.

Two things are drawn wrong on purpose:

- The flow and Availability depend on each other. The flow asks whether a room is free, and Availability asks the flow for the stay being booked.
- The flow depends on the ledger adapter directly, across two layers, where it should depend on an interface and let the adapter carry it out.

## What it is asked

Three questions in two cards, both from the pack. The core pack asks nothing: it leaves every line inside the program alone, and asks about a stand-in in the diagram where it is drawn in full.

1. **What breaks this circle?** Consider, of the flow and of Availability. "Booking flow and Availability depend on each other in a circle: Booking flow depends on Availability, and Availability back on Booking flow. A change in one comes back to it, and none of them can be understood or tested without the others."
2. **What does this layer need from the one below it?** Consider, of the flow's line to the ledger adapter. "The Application layer depends on the Infrastructure layer, which comes after it. What a layer needs from below is best said as an interface it offers, and carried out in the layer below: then that layer depends on this one, and not this one on it."

A press on the first card opens its list of the two blocks. A press on the second selects the line on the canvas.

## What it is not asked, and why

- **What takes some of these off this component?** The flow depends on four things, Availability on two, the screen and the price list on one each, and the most one component may depend on is seven.
- **What does going out from here leave out?** No component has a line of its own to the outside. The gateway's line arrives at the screen, and the line out starts from the adapter.
- **What happens when both write this state at once?** Rooms held is written by Availability alone.
- **What in here takes this?** Each stand-in is joined to something in the diagram.

## Rough edges

- **The picture export does not draw the layer bands.** A drawing whose point is its layers loses them in the picture. The data lake's sample is drawn in layers too.
- **The two stand-ins carry the marker of a diagram that is not there**, the one they were reached from. It is drawn hollow, and says so when the pointer rests on it, as it does for a file that was saved on its own.
- **The layer question is asked of any line from a layer to one that comes after it, the next layer included.** That is why each layer's needs are drawn here as interfaces of its own. A drawing in the more usual style, with the screen depending on the flow and the flow on the price list, would be asked it of those lines as well.
