# The design standard

How every screen of the site, the client app, the technician app and the console looks and works. Where another page says something else, this one wins.

Screens move to it one pull request at a time. Until a screen has moved, its code and its tests say what it does today.

## The rules

### Look

| Rule | About           | What it says                                                                                                                                                                           |
| ---- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Type styles     | Eight: display (site only), page title, section, card, body, secondary, caption, figure. IBM Plex Sans. The console uses the same eight, smaller. The website keeps its headline sizes |
| 2    | Corners         | Three sizes: 10 px for buttons and boxes, 14 for cards and pictures, 20 for sheets and drawers. Full pills only for filters and states                                                 |
| 3    | Colours         | Red for wrong, green for done, amber for waiting, grey for nothing to do. Navy is press or chosen. Gold is the brand’s, never a state                                                  |
| 4    | Sizes and space | Steps of 4, 8, 12, 16, 24, 32, 48, 64. Main button 52 px on the site and client app, 56 for the technician’s gloves, 40 on the console at a desk, never under 48 on a phone            |
| 5    | Movement        | A press answers at once. Drawers come from the right, sheets from the foot, and leave the same way                                                                                     |
| 6    | Icons           | Each action has one icon, and no icon is used for two actions                                                                                                                          |

### Acting

| Rule | About          | What it says                                                                                                                                                                                                                  |
| ---- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7    | Opening        | The whole row opens. People and suppliers get a page, the rest the right drawer. A row that only breaks into lines unfolds. On a phone, a sheet or a page                                                                     |
| 8    | Editing        | A step in the right drawer, or a sheet on a phone: the name, the box with its unit, the value now, Cancel, Save                                                                                                               |
| 9    | Adding         | The page’s main button opens a form in the right drawer, or a sheet on a phone                                                                                                                                                |
| 10   | Buttons        | Whatever you press to do something has a button’s box. Underlined words only go to another page. One main button on each page and drawer, in words. A drawer’s or sheet’s buttons stand at its foot, Cancel or No on the left |
| 11   | Asking first   | Money, stock, messages, anything permanent. The button repeats the act: Refund Rs. 2,000. A chat reply and an item logged during a visit don’t ask                                                                            |
| 12   | Saved and Undo | Everything else saves at once, with one message and Undo                                                                                                                                                                      |
| 13   | Errors         | In a form, just above its buttons. After a single press, in the message at the foot. Every failure shows                                                                                                                      |
| 14   | Not ready yet  | The button stays live, and a press marks what is missing. No hint stands under it. It is greyed only without signal or while a clock runs                                                                                     |
| 15   | Choosing       | A choice keeps the form it has today, drawn by the shared part. In a form it waits for Save                                                                                                                                   |
| 16   | Going back     | Back returns to where you came from. One cross, top right                                                                                                                                                                     |

### Showing

| Rule | About             | What it says                                                                                                                                            |
| ---- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 17   | Numbers and dates | Each app keeps its own way of writing them. [The table below](#numbers-and-dates) settles the strays                                                    |
| 18   | Facts and figures | Name left, value right. A tile that counts things opens that list, in the colour of its badge                                                           |
| 19   | States            | The same state has the same colour on every screen                                                                                                      |
| 20   | Lists             | Search, filters and period keep their places. Column heads stay in view                                                                                 |
| 21   | Loading and empty | Title and filters always drawn, so nothing jumps. Empty keeps today’s words                                                                             |
| 22   | Page shape        | Every page keeps today’s blocks, order and tabs. A new page follows the nearest one like it                                                             |
| 23   | Words             | A label beats a sentence, and a line nobody would miss goes. Nothing repeats its title or says what the screen shows. A button is a verb and its object |
| 24   | Pictures          | One before-and-after part. Every picture keeps its shape. The picture part draws the AI label                                                           |
| 25   | One library       | Every element comes from it. A screen places parts and sets nothing else                                                                                |

And four that hold everywhere:

- Buttons at the foot of a question or a drawer stand with Cancel or No on the left and the act on the right.
- A share is whole from 10% up, with one decimal below 10%: 12%, 1.3%.
- The site keeps its layout, its headline sizes and its words.
- A phone’s buttons are never under 48 px.

## What each action does

The same action gives the same result on every screen. Nothing you edit opens in the centre. What asks first is listed in
[`packages/ui/asks.ts`](../packages/ui/asks.ts).

| Action                                     | Console                                                                                   | Both apps                                 |
| ------------------------------------------ | ----------------------------------------------------------------------------------------- | ----------------------------------------- |
| Open something                             | The whole row opens the right drawer. A client, lead, technician or supplier opens a page | A row with an arrow opens its page        |
| Change a value                             | A step in the same right drawer                                                           | A sheet from the bottom                   |
| Add something                              | Right drawer                                                                              | A sheet from the bottom                   |
| Decide a request                           | Right drawer, No and Yes at its foot                                                      | No and Yes side by side at the foot       |
| Go a step further in                       | Same drawer, with Back                                                                    | Same sheet, with Back                     |
| Save                                       | One message at the foot, with Undo                                                        | One message at the foot, with Undo        |
| Remove                                     | At once, with Undo                                                                        | At once, with Undo                        |
| Money, stock, messages, anything permanent | Asks first, in the drawer                                                                 | Asks first, in the sheet                  |
| Several ticked rows                        | One bar at the foot, then the same right drawer                                           | None                                      |
| Press a button                             | Always has a box                                                                          | Always has a box                          |
| Go to another page                         | Underlined words                                                                          | Underlined words, or a row with an arrow  |
| Something is missing                       | The button works, and marks the empty box                                                 | The button works, and marks the empty box |
| Close                                      | Cross, Esc or a click outside                                                             | Cross, swipe down or Back                 |
| Search                                     | Stays in the centre, the only thing that does                                             | None                                      |

## Numbers and dates

| What                | Written                                          | Not               |
| ------------------- | ------------------------------------------------ | ----------------- |
| Money               | Rs. 2,000 and −Rs. 500                           | Rs. -500          |
| Paise               | Only on a single payment, refund or invoice      | Totals with paise |
| Time                | 9:00 am, 12:00 pm, 12:30 pm                      | 9 am, 12 noon     |
| Day                 | Sat 12 Dec, with the year when it isn’t this one | Sat, 12 Dec       |
| Day and time        | Sat 12 Dec, 12:30 pm                             | 12 Dec · 12:30 pm |
| Count and share     | 1,693 and 94%                                    | 1693, 94.0%       |
| Distance            | 240 m, 1.4 km                                    | 0.24 km           |
| Phone number        | +91 98100 00001                                  | 9810000001        |
| Unit in an edit box | Beside the box                                   | In the label      |

## The bar

A part joins the library when it passes all seven.

1. **States:** rest, hover, pressed, focus, busy, not ready, error and empty are each drawn.
2. **Touch:** 48 px on a phone, and nothing that only shows on hover.
3. **Keyboard and screen reader:** arrows, Escape and Back work, and every control has a name.
4. **Motion:** it enters and leaves at one speed, and fades when reduced motion is on.
5. **Room:** long words, large text and a 320 px screen never cut a word or push the layout around.
6. **Look:** type, colour, corner and space come from this page.
7. **One job:** no other part does the same thing.

## How it stays this way

Each of these is a test that stops a merge, added with the parts it checks.

- No screen sets a type size, colour, border, corner, height or padding. The count of those that do may only fall, and ends at zero.
- A shared part takes no styling from a screen.
- Money, dates and times come only from the shared writer.
- Every change a person makes shows a result.
- Whatever is on the ask-first list asks. Nothing else does, but for the questions `docs/patterns.md` ("Asks first") says stay.
- No icon is used for two actions.
- The library’s page is photographed on every change, and a difference needs a yes.

Every page keeps its own layout. Its buttons, text and colours come from the library.
