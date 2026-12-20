# STARK UI style guide

This is the reference for **patterns**. [Shared CSS](../packages/shared/src/brand.css) is the source for the **values**. Change a token there, not in two entry stylesheets. Admin and Kiosk share design tokens and UI primitives, not a runtime: Admin wraps MUI controls in [`admin-controls.tsx`](../apps/admin/src/admin-controls.tsx); Kiosk and Enrollment use native controls and shared CSS. Keep React Admin and MUI out of those bundles.

## Units and vertical rhythm

| Use | Shared spacing token at the default root size |
| --- | --- |
| Icon and label; small related details | `--stark-space-1` (4px) |
| Label and control; lines within an intro | `--stark-space-2` (8px) |
| Adjacent controls or cards | `--stark-space-3` (12px) |
| Panel inset; summary to tab actions | `--stark-space-4` (16px) |
| Separate sections; disclosure content after its trigger | `--stark-space-6` (24px) or more |
| Larger breathing room | `--stark-space-8` (32px) |

Use the tokens in `gap` and padding, not ad hoc spacer elements or hard-coded margins. The spacing scale uses `rem` so it follows user text size. Use unitless line height and `rem` for type, CSS pixels for hairlines and minimum touch targets, and viewport/container units only for responsive layout. Use the shared gutter and safe-area insets rather than a phone-specific offset.

Use `--stark-control-height` for Kiosk controls, single-line fields, selects, and square icon buttons: **44px minimum**, growing with larger text. Center mixed controls vertically in a toolbar. Use shared control padding, control/panel radii, and visible focus. Use library variants as-is. Admin uses Radix Themes for all rendered controls and ra-core for data and caching. Use solid Add buttons, quieter status badges, and built-in cards, tables, switches, fields, dialogs, and callouts. Use library props and theme settings; app CSS is limited to shell layout and content, not component visuals. Admin alerts use Radix Text and controls keep Radix focus styles. Scope native form, focus, and alert styles away from Radix surfaces. A checkbox can have a small glyph, but the label row is a full-sized target. Let rows wrap without shrinking the targets.

## Kiosk browser compatibility

Use native controls and established CSS: plain selectors, standard grid/flex layouts and shared tokens. The Kiosk must not require container queries, CSS anchoring, subgrid, `:has()`, scroll-driven animations, or newer color functions for layout or meaning. Keep critical spacing independent of flex gap on Kiosk; use ordinary margins or Grid gutters as appropriate. Add a usable default before fluid type, use `100vh` before dynamic viewport heights, feature-gate enhanced custom-property values, and keep a keyboard focus outline even without `:focus-visible`. Use the shared spacing tokens in fallbacks, too.

The Kiosk build targets conservative CSS output and CI checks the resulting asset and its gzip budget. This is not a promise to run the whole app on unsupported browsers. Verify startup, pairing, and scanner behavior on the actual supported device before approval; no browser or OS downgrade is needed.

## Color, type and feedback

- Admin and Enrollment follow the system theme; Kiosk stays dark. Keep the document, header, dock, and Home Screen theme color in sync. Use semantic tokens instead of local hex values.
- Use the accented **STARK** wordmark followed by a neutral role label. Keep headings and body copy neutral. One page-level heading; use subordinate task headings. Kiosk can enlarge its main prompt for monitor distance without creating a new spacing system.
- Filled primary actions use deep orange and white text. Active tab labels and focus use the theme’s accent (bright orange on dark surfaces, darker orange on light). Plain secondary controls use the neutral surface. Use labeled destructive actions with error-colored border/text; don’t rely on color alone.
- Match the state with a text label: **Active**, **Standby**, **Pairing**, **Offline**, or **Unavailable**. Only verified Active is green. Keep feedback beside the action that caused it; announce a real state change, not every background poll. Keep text contrast at least 4.5:1 and meaningful non-text control/focus contrast at least 3:1. Respect reduced motion.
- Use a verb for action labels. Use **Add** consistently for Add-dialog submissions; use **Save** for existing edits, and clear labels like **Revoke** for destructive actions. Omit trailing periods on short standalone labels, hints, empty states, and feedback messages. Use normal punctuation for longer prose and multi-sentence instructions. Use **Admins** for the account tab, **Mentor** and **System Admin** for roles, and reserve **Settings** for actual system configuration.

## App headers

- Use `.stark-heading` and one `.stark-page-title` for the accented **STARK** wordmark plus the neutral app name. Keep header actions in the title row.
- Put a person or device name under the title in `.stark-header-meta` with `.stark-header-subheading`. This is supporting text, not another heading. Use the name by itself, with the Admin role pill or kiosk Reset alongside it. Let long names wrap without squeezing the adjacent control or badge.
- Use `.stark-header-pill` for the compact pill shape, type, and spacing. Roles stay neutral and use title case. Use **System Admin** consistently on the badge, in account settings, and in UI copy. Keep the role labels in the [Admin role label map](../apps/admin/src/role-labels.ts). Kiosk status colors and responsive status sizing are app-specific; keep the status next to the main title. Use shared CSS rather than recreating the subheading or pill in each app.

## Reference patterns

See the [Admin management screen](ui/ui-admin-example.png) and [native Kiosk setup screen](ui/ui-kiosk-example.png), captured at phone width with synthetic data. Treat these as examples of the patterns below, not the source of exact values.

| Pattern | What to repeat |
| --- | --- |
| [Admin shell](../apps/admin/src/main.tsx) | Keep Reload and Sign out on the right of the title, with identity below. On sign-in, center the wordmark and Google button, then put “Keep me signed in” below the button. Keep the sign-in progress visible and let short views scroll. |
| [Management tabs](../apps/admin/src/main.tsx) | Use Radix Tab Nav for section links, the active underline, and the divider. Keep stickiness, the opaque background, and safe-area spacing in the app shell. The active tab replaces duplicate visible headings; preserve an accessible section heading. If a tab has summary copy, keep it above the actions with a shared 16px gap. No summary means no spacer. Put the orange Add button with a plus icon at left and the single Refresh button with its Last updated timestamp at right. Keep the clock together and label the refresh control. Tab Refresh updates data; header Reload refreshes the app. |
| [Forms and dialogs](../apps/admin/src/add-dialog.tsx) | Put the action heading and instructions inside the panel, labels above fields, and status beside the action. Use the shared Add dialog with focus return. Honor the draft guard on Close and Escape. Keep existing Student edits in a split view when there’s room, above the list when narrow. Size search and filters from their own column; stack, use a wide search above paired filters, then align on one row as space allows. |
| [Cards, actions and disclosures](../apps/admin/src/kiosks.tsx) | Keep lists full width with accessible names. Use Radix tables and cards, backed by the same ra-core data layer. Keep Status in its own column on wide screens, stack details on phones, and align row actions to the right. On phones, group kiosk action buttons together below the details. Keep kiosk Test mode outside Edit; show the labeled barcode icon next to the toggle only during a test. Revoke stays destructive, and Active is distinguished by a jade badge. Keep an audit trigger and its revealed content in one panel, with an expansion indicator and space before the content. |
| [Kiosk shell](../apps/kiosk/src/main.tsx) | Use one responsive screen for monitor and phone. Use the top icon to refresh status and the roster without navigating on a paired kiosk. Put the quiet Reset button beside the kiosk name; it does a full reload using the same safeguards as keypad +. Keep the top reload icon on the setup screen. Keep the status badge beside the title when space allows; let it wrap rather than clipping it at high zoom. Show the paired kiosk name as supporting text below the title row. Keep all station actions usable from the number pad after URL entry (Admin approval is separate). In the setup/status shell, keypad Enter runs the visible primary action and keypad + uses the normal reload guards. Show a small text hint and keep ordinary keyboard and touch controls available. Use the same scanner and roster copy in Test mode and normal operation. The header status badge identifies Test mode; keep training details in Admin and explain the test restriction only when an input is rejected. In kiosk Test mode, number-pad digits begin manual entry, minus deletes one digit, multiply or decimal cancels, and separate Enter presses review and confirm. Show the entered digits and proposed action clearly only while that draft is active. Listen for prefixed scans anywhere in the foreground kiosk instead of requiring a scanner textbox. Show the text field only for manual entry, and focus it on the first keypad digit or the manual-entry button. Show the full-width button on touchscreens and a typing hint on non-touch kiosks; keep the button available on keyboard focus. Keep prefixed scans one-step and follow the [keypad input contract](PRD.md#barcode-and-numeric-entry). Use the same native input and button styles, with larger task type where reading distance calls for it. |

Build new pages inside `.stark-ui` using shared headings, panels and states. Match the closest reference before introducing a new pattern. Check 320px portrait and a wide layout, light/dark where supported, larger text, wrapped copy, and keyboard focus. Test Home Screen safe areas and fold/rotation on hardware when layout at those edges changes. See the [cross-entry design checks](../tests/e2e/design-system.spec.ts) and [responsive Admin checks](../tests/e2e/admin-responsive.spec.ts).
