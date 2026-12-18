# Design system

Content Studio uses the **Learnapy 2.0 brand** ("Sunlit Playground") from the Learnapy learning app (`learnapy-ai`), so staff tools feel
like the same product as the app learners use. This document is the reference for colours, type, components, mascot and icons, and
it records every place where Content Studio deliberately differs from the source brand.

- **Source of truth in learnapy-ai:** `src/design-system/design-system.css` (runtime `--lnp-*` tokens and `.lnp-*` components),
  `src/design-system/tokens.ts`, and `docs/learnapy-2/06-design-system.md`.
- **Source of truth here:** `packages/ui/src/styles/tokens.css`. Components in `packages/ui` and `apps/admin-web` use the semantic
  names or brand families defined there. They never use raw hex values (gradient stops for card tones are the one exception).
- **Light only.** The brand defines no dark theme, so none is shipped. `color-scheme: light` is set.

## 1. Tokens

`tokens.css` has two layers:

1. **Brand palette (`--lnp-*`)**: copied value for value from learnapy-ai, so the two can be diffed.
2. **shadcn/ui semantic variables** (`--background`, `--primary`, `--card`, `--ring`, `--sidebar-*`, …) that point at the brand
   palette. Tailwind v4 `@theme inline` exposes both as utilities (`bg-primary`, `text-grow-text`, `shadow-pop`, `rounded-card`).

| Role | Token | Value | Tailwind |
| --- | --- | --- | --- |
| Page background | `--lnp-canvas` | `#FFF8EE` (plus warm and sky radial washes) | `bg-background` |
| Text | `--lnp-ink` | `#1A1A1A` | `text-foreground` |
| Secondary text | `--lnp-ink-muted` | `#5A646E` | `text-muted-foreground` |
| Card | `--lnp-surface-raised` | `#FFFCF6` | `bg-card` |
| Input and popover | `--lnp-surface` | `#FFFFFF` | `bg-surface`, `bg-popover` |
| Well, chip, disabled | `--lnp-surface-sunken` | `#F4EBDA` | `bg-muted`, `bg-sunken` |
| Border | `--lnp-border` | `#E8DFD0` | `border-border` |
| Strong border, secondary 3D shadow | `--lnp-border-strong` | `#D4C4A8` | `border-border-strong` |
| Brand green (primary action) | `--lnp-primary` | `#58CC02` | `bg-primary` |
| Green 3D shadow | `--lnp-primary-deep` | `#3EA001` | `shadow-pop` |
| Active nav, success tint | `--lnp-primary-soft` / `-soft-border` / `-text` | `#E3F9CF` / `#89D348` / `#1A5200` | `bg-accent`, `*-grow-*` |
| Focus ring | `--lnp-sky-deep` | `#1A8BB8` | `outline-ring` |
| Links | `--lnp-primary-text` | `#1A5200` | `text-link` |
| Destructive | `--lnp-danger-deep` | `#B42323` | `bg-destructive` |

**Tone families.** Each family has a base fill, a deep shade for 3D shadows, a soft tint and an AA text colour: `grow` (green),
`sky`, `ember`, `gold`, `lilac`, `warning` and `danger`. Use them the way the brand assigns meaning:

- green: next action or success
- sky: information
- gold: environment or reward
- lilac: platform or organisation-level items
- amber: needs attention
- red: error or destructive action

**Shape and depth.**

- Radii: `rounded-sm` 10px, `rounded-md` 14px (controls), `rounded-lg` 18px (banners, menus), `rounded-card` 22px (cards), and `rounded-xl` 24px (dialogs).
- Borders are 2px everywhere and 1.5px on chips. Avoid 1px hairlines.
- Shadows are solid offsets with no blur: `shadow-card` (`0 6px 0 0 #E8DFD0`), `shadow-pop` (green), `shadow-pop-secondary` and `shadow-pop-destructive`.
- Overlays use the soft `shadow-raised` and `shadow-overlay`.
- Motion uses `ease-lnp` (`cubic-bezier(0.22, 1, 0.36, 1)`) at 120ms. Every animation is disabled under `prefers-reduced-motion`.

## 2. Typography

- **Lexend** (variable, weights 100–900, SIL Open Font License), self-hosted from `@fontsource-variable/lexend`. Only the Latin and
  Latin Extended subsets download (Latin Extended covers Maltese). It is self-hosted, not loaded from Google Fonts, because the
  Hosting CSP allows fonts from `'self'` only, and self-hosting avoids sending staff IP addresses to a third party.
- Weights: **800** (`font-extrabold`) for headings, buttons, nav, labels and chips; 600–700 for emphasis; 400 for body.
- Scale:
  - page title `clamp(1.5rem, 3vw, 2rem)`; overview greeting `clamp(1.75rem, 4vw, 2.25rem)`
  - card title 1.125rem; dialog title 1.25rem
  - body 1rem; meta and table text 0.875rem
  - chips and eyebrows 0.75rem / 800, uppercase eyebrows tracked 0.06em
- Global `letter-spacing: 0.01em` and antialiasing, as in the app. Numbers that matter use `tabular-nums`.

## 3. Components (`packages/ui`)

| Component | Brand treatment |
| --- | --- |
| `Button` | Pressable 3D: 2px border, solid offset shadow, `translate-y-[3px]` on press, and the shadow drops to 1px. 48px default height (`sm` 40px, `lg` 56px, `icon` 48px, `icon-sm` 40px). Variants: `default` (green), `secondary`/`outline` (white with a strong border), `ghost`, `destructive`, `sky`, `link`. Disabled buttons go flat (sunken fill, no shadow). A slight hover brightness is added for mouse users; the app itself has no hover state because it is touch-first. |
| `Input`, `Textarea`, `Checkbox` | 48px, 14px radius, 2px border. Focus gives a sky border plus a 3px sky outline with 2px offset. Invalid fields get a danger border and tint. |
| `Card` | `rounded-card`, 2px border, `shadow-card`, 20px padding. Tones `grow` / `play` / `reward` / `read` use the app's card gradients; `sunken` is flat. |
| `Badge` | Brand chip: pill, 1.5px tone border, soft fill, dark tone text, 800 weight. |
| `Alert` | Brand banner: 18px radius, 2px tone border, soft fill, tone text, lucide icon. |
| `Dialog` | 24px radius, 2px border, overlay shadow, warm scrim `rgb(28 20 8 / 0.42)`. |
| `DropdownMenu` | 18px radius, 2px border, raised shadow; highlighted items use the active-nav green tint. |
| `Table` | Sunken header row, 2px row dividers, uppercase 800 headings. |
| `EmptyState` | Dashed strong border on a card tint; accepts an `illustration` (the mascot) in place of the icon. |
| `Toaster` | Brand toast: 18px radius, 2px tone border, soft tint, overlay shadow. |

**App shell** (`apps/admin-web/src/layout`):

- A light sidebar based on the app's 2.0 `.lnp-sidenav`: translucent warm surface, 2px right border, and 44px nav items with 800 weight.
- The active item gets the green tint with a green border. Planned modules show a small clock chip; screen readers hear "Planned, available in phase N".
- The sidebar is 280px wide (the app uses 268px) so long labels such as "Learning Objectives" fit beside that chip.
- The header is a sticky translucent bar (`backdrop-blur`) with a 2px bottom border, like the app's top bar.

## 4. Logo, favicon and mascot

- **Logo:** the app has no logo file. As in the app, the logo is the waving dog mascot followed by the word "Learnapy" in Lexend 800 (`BrandLockup` in `apps/admin-web/src/components/brand.tsx`). Content Studio adds a "Content Studio" sub-label.
- **Favicons:** `favicon-32.png`, `favicon-48.png` and `apple-touch-icon.png` (on the canvas colour) in `apps/admin-web/public/`. They were generated from the app's `avatar/dog/waving.png`. Theme colour `#58CC02`.
- **Mascot** (`Mascot` component; WebP images in `apps/admin-web/src/assets/mascot/`, resized from the app's 1024px PNGs to about 15 KB each). It is always decorative (`alt=""`, `aria-hidden`), because the text next to it carries the meaning.

| Pose | Used on |
| --- | --- |
| `waving` | Sign-in, overview welcome card, full-page loading |
| `encouraging` | Planned-module pages, password reset, verify email |
| `peek` | Empty lists (members, audit log, organisations, recent activity), page not found |
| `worried` | Errors, no access, workspace unavailable, platform-admin-only |

The mascot artwork belongs to Learnapy. Lexend is licensed under the OFL (licence text ships in the npm package).

## 5. Icons

The app uses a hand-rolled set of 18 stroke icons. Content Studio uses **lucide-react** with the same visual grammar: 24px grid,
round caps, `strokeWidth` 2.2, shown at 18–20px in navigation and controls. Buttons apply stroke 2.2 automatically.

## 6. Accessibility and documented deviations from the brand

The target is WCAG 2.2 AA. `tests/e2e/a11y.spec.ts` runs axe-core with WCAG 2.0, 2.1 and 2.2 A/AA rules, colour contrast included, on
the sign-in page (including its error state), overview, members, the add-member dialog, settings, a planned module, organisations and
the no-access screen. Where a brand pairing fails AA, the brand shade that passes is used instead:

| Brand usage | Problem | Content Studio |
| --- | --- | --- |
| White text on green `#58CC02` buttons | 2.1:1 (AA needs 4.5:1 at 16px) | **Ink `#1A1A1A` on green** (8.3:1). The green fill and 3D shadow are unchanged. |
| Green `#58CC02` text and links on cream | 2.0:1 | Links and green text use `#1A5200` (8.9:1), the app's own success-text colour |
| Sky `#2EB5E8` focus ring | 2.2:1 against the canvas (non-text minimum is 3:1) | Ring uses sky-deep `#1A8BB8` (3.7:1). It is still 3px with a 3px offset. |
| Danger `#E23D3D` fill with white text | 4.2:1 | Destructive buttons use danger-deep `#B42323` (6.6:1) with a `#8A1212` 3D shadow |
| Input border `#D4C4A8` | 1.7:1 against white (component boundary needs 3:1) | Inputs and checkboxes use `#9C8A68` (3.4:1). Cards and dividers keep `#E8DFD0`, since they are decorative. |

All soft chips, banners and toasts use the app's tone-text colours, which are 6:1 or higher on their tints. Buttons, menu items and nav items
are at least 40px tall (48px for primary controls). Every interactive element has a visible focus outline. Decorative imagery is hidden from
assistive technology.
