# Runway design system

The landing page sets the rules: the hero (sky, serif headline, pill search, the product rising behind green hills,
white logo marks) and the "How it works" section below it (pill chip, serif heading, toggle bar, ink card that comes
forward). Every other page uses the same pieces. Light mode only.

**The idea:** know how long the runway is before you build. The sky says open space ahead; the ink card is the one
thing in focus, the evidence.

## Type

| Role | Face | Where it comes from |
| --- | --- | --- |
| Display (page and section titles) | Hedvig Letters Serif, weight 400, tight tracking | `font-serif`, `PAGE_TITLE`, `SECTION_TITLE`, `PageTitle`, `SectionHead`, `Group` |
| Text, UI, numbers in tables | Instrument Sans (400 to 600, never 700) | `font-sans` (default) |
| Labels, slugs, dates, index pills | JetBrains Mono | `font-mono`, `.eyebrow` |

- Hero h1: `clamp(42px, 5.4vw, 72px)`, line height 1, tracking -0.035em.
- Page title (`PAGE_TITLE`): `clamp(32px, 4.2vw, 48px)`, one per page.
- Section title (`SECTION_TITLE` and `Group`): `clamp(24px, 3vw, 34px)`.
- Serif is for headings and short display numbers (`StatTile` values up to 14 characters). Long values, body text and
  controls stay sans.
- Text sizes: `text-caption` 12, `text-body` 14, `text-h3` 16, `text-h2` 22.

## Colour

- **Paper:** window `#f6f5f1`, cards `#fdfcfa`, ink `#15130f`. The text tones are `label`, `label-2` and `label-3`.
- **Accent:** runway orange `#ff5a1f`, used for the current-page underline, list diamonds and focus rings. Links use `#b83800`.
- **Sky:** `#67bedc` to `#9fd5ea` to a warm horizon `#fbf3e4`. It appears only in the hero image and in `SkyBand`.
- **Hills:** `#4f8a1c`. It appears in the hero logo strip on phones and the footer status dot.
- **Status tones:** the paired `green`, `blue`, `amber` and `red` tokens, each with a `-bg` pair. Use them for badges and banners, never for decoration.
- No raw Tailwind palette classes; `tests/ui.test.ts` enforces this.

## Shape and depth

- **Radii:** controls and buttons are pills (`rounded-full`). Cards are 16px (`Card`). Feature cards and step cards
  are 20px. Page headers and window-like panels are 24px.
- **Shadows:**
  - `shadow-card` is soft lifted paper, the default.
  - `shadow-pop` is for floating marks and popovers.
  - `shadow-window` is for the one panel in focus: the active step card and the page header.
- Hairline borders (`border-hairline`) on every surface. Use `divide-separator` between rows.

## Components

- **Chip** is the pill above a heading. It has an optional ink disc with an icon.
- **Eyebrow** (`Eyebrow`) is the index over every section heading: a paper pill with a small green code tile and the label. `Group`'s `index` uses it (`01 / Path` becomes 01 | Path; a plain label takes its first letter as the code), and so do the numbered sections of /report and /ops.
- **SectionHead** combines a chip, a serif title, a caption and optional actions on the right. It can be centred, as
  on the landing page.
- **SkyBand** is the hero sky as a band. Use it for the guide header, 404 and error. /report and /ops use a green campaign tile instead (below).
- **Buttons:** pills. `primary` is ink, `secondary` is a paper card. The hero search is the large pill with an ink
  "Look up" button.
- **Ink card:** the one item in focus (the active step). It sits on an ink panel inside a paper frame and is lifted
  with `shadow-window`. Others sit 24px lower as paper cards. Hover, focus or the toggle bar moves the focus
  (`HowItWorks`).
- **Toggle bar:** a paper pill holding buttons. The active one is ink, with `aria-pressed`.
- **Logo marks:** full colour on paper tiles (`AppLogo`). On the hero image they are white silhouettes
  (`public/logos/white/`) next to the name in white.
- **Grade runway** (`GradeRunway`): the A–E scale as an aerial photograph of a runway running down the page, after a real overhead shot of a 737 holding at the threshold. It has weathered asphalt with darker side strips and concrete shoulders (`public/runway/asphalt.webp`, `concrete.webp`), mown fields (`field.webp`), greener on the watered verge either side, with faint mowing stripes, white paint only (piano keys, 18 and 36, centreline, touchdown bars, a yellow hold line), a crossing taxiway at E closed with yellow Xs, and a Boeing 737-800 top view (white, orange tail) with the long shadow of a low sun (`public/plane/`, CC BY-SA 3.0, credited in the footer). Edge-light fixtures line the shoulders and fine grooving crosses the asphalt. Cloud shadows drift slowly over the whole scene (`.cloud-shadow` in globals.css, off under reduced motion). A photographic grade sits over it: warm light, a vignette and grain (`grain.webp`). Each grade is a frosted-glass panel, as on macOS: a dark translucent pane (backdrop blur 28px) with a lit top edge, a 22px radius and a thin white border. It holds a large serif letter, the grade's name, one line of meaning and the apps as white pills, joined to the runway by a thin leader line. Scrolling moves the plane down the runway; the camera follows and the plane eases after the scroll in both directions. The annotation it has reached is fully legible and the rest rest dimmed. Nothing glows or changes colour, and there is no takeoff. Per frame only the plane's transform changes.
- **Guide tile** (`GuideTile`): each library guide on the home page, as an editorial campaign card set. A square of grainy green field (`#5b9d57`, `field.webp` and `grain.webp` over it), full bleed, 18px radius. One aerial element: a runway cut into the field, seen from above, whose length is the grade (A short to D long; E short and closed with yellow crosses; a range paints the uncertain stretch pale). One warm accent: an orange ball at the runway's threshold. The app's name in large white sans (medium weight, tight), a few words of small serif text (the grade and its reason) and the white Runway mark (`LogoMark white`) in a corner. Four layouts rotate across the set: title top-left, bottom-right or centred, with the mark in a different corner. No plane, no grade pill, no icons. Agent guides stay a plain list in a card.
- **Report and Ops header** (`DocView`): a wide campaign tile in the guide-tile style: green field, one long runway cut on a diagonal at the right with the orange ball, small serif text top-left, the white mark top-right and the title in large white sans bottom-left. The stat tiles below are green field tiles: mono label, big white sans figure, serif line.
- **Footer:** the brand and link columns on white, rising into the sky-and-hills picture (white at its top, so there is no edge), with a giant white "runway" sunk behind the front hills (`public/footer/hills.webp` plus `hills-front.webp`, the hills cut out). No icons.

## Motion

- Hovers take 150 to 200ms, ease-out.
- Focus changes (the step cards) take 500ms with `cubic-bezier(0.22, 1, 0.36, 1)`. Everything respects
  `motion-reduce`.
- Nothing bounces. Cards lift 2px on hover at most, except the focused step card.

## Imagery

- The hero is one picture, `public/hero/hero.webp` (3200×1801), with the product screen built in.
- The dither art (`Dither`) remains only where it means something moving: the live agent run.
- Icons come from lucide-react only, 16px, stroke 1.5 (`ICON`). No emoji.
