# Designs come first, and the owner approves them

The owner, 20 December 2026: "check what the world class for that screen looks like before starting to design". Nothing
drawn new is built until the owner has approved its drawing: a component that is new or changed, a flow that changed,
and a new screen. Words change only as an approved list says.

## Before any drawing

A row of the design standard's plan has its drawing already: build that, and skip to After the yes. Nothing here lets a
screen gain, lose or move a block.

For any other design, the owner, 24 December 2026: "research what world class looks like and implement it". For each
screen, not once for the pull request:

1. The job: who opens it, what they decide or do there, and the two or three questions it must answer at a glance.
2. Eight or more of the best products at that same job, not only our kind of business, and what each does best. See six
   or more in pictures, saved and opened. Say what you could not see.
3. Today's screen held against them: what is missing and what is in the way. Every figure, column and button says who
   acts on it and how; one nobody acts on goes. Ask too what a figure is compared with, and whether it can be acted on
   from there.
4. What our data can support, checked in the code before it is drawn.
5. For a new screen, or one the owner asks to have redesigned: the whole screen thought again from its job, never a
   control added to the one there.

Put this at the top of the drawings' `index.md`, as "What world class looks like here", in ten lines at most. Where the
ticket asks for less, draw the ticket's version and the better one, and say which you would pick.

## The drawings

- Two directions that truly differ, A and B, for each new design, with the one you would pick and why.
- Ours beside the best of those products, and the owner told where it is still behind.
- Made from `packages/ui` and the words already in the app, with invented people and numbers only.
- Whole screens at 390 px, and at 1440 px where there is a laptop design, in every state a person can meet: empty,
  loading, refused, sending, done. Close-ups of the control itself, empty and filled. A flow's steps in order.
- A new or changed part in every state [the standard's bar](../../docs/design-standard.md#the-bar) names, and at 320 px
  with long words and large text.
- Scroll bars on, each picture its own file, and every picture looked at before it is sent.
- A question of meaning the ticket leaves open goes with them: plain words, numbered, with a suggestion.

## After the yes

Build exactly what was approved, and give `ui-reviewer` the approved pictures beside the built ones. Where the build or
a review needs something different, draw the difference and take it back to the owner before building it.
