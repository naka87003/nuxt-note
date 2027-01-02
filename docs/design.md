# Figma and Implementation Workflow

## Designs

The Production page in [Nuxt Note](https://www.figma.com/design/gkpXsU7QuoSzpXxo3QC99n) contains representative screens, compact state examples and shared components.
See [Landing page and GitHub sign-in](https://www.figma.com/design/gkpXsU7QuoSzpXxo3QC99n?node-id=92-1009) for responsive layouts and [Account states](https://www.figma.com/design/gkpXsU7QuoSzpXxo3QC99n?node-id=670-4928) for sign-in feedback, the profile menu and the theme dialog.

Use the published Nuxt UI v4 library for standard controls and local components
for Nuxt Note-specific content and layouts.

## Responsibilities

- The [specification](specification.md) defines features, interactions, and permissions.
- Figma defines appearance and layout. Keep screen inventories and measurements there.
- [Asset notes](assets/README.md) describe illustration, logo, and social image exports.
- Record change-specific implementation and verification results in pull requests.
  Keep documentation focused on current behavior and repeatable procedures.

Update Figma when screens, interactions, navigation, major layouts, or mobile
behavior change. Small spacing, copy, and hover changes can be reconciled when
the feature is complete. State in the pull request whether the specification,
implementation, and Figma need updates and which have been updated.

## Canvas organization and review

Keep representative screens, compact state examples, and shared components in
separate sections. Document interaction rules in the specification. Move retired
frames to Archive and preserve their node IDs so links remain valid. Use editable
layers, shared components, and color, spacing, and text styles. Use placeholders
for account data and tokens.

Render desktop, medium, and mobile views to check overlap, clipping, text, and
navigation. Use the [responsive specification](specification.md#responsive-interface)
for breakpoints and state preservation. Use editable UI layers for screens and
SVGs for artwork.

## Visual conventions

- Inter, a dark gray palette, and Nuxt green (`#00c16a`). Reuse the application's
  Nuxt UI controls, Lucide icons, and palette tokens.
- Use a 64px header in the workspace and settings, a 28px GitHub avatar,
  and a 288px desktop category sidebar.
  Bottom-align the brand symbol and title, trimming lower text whitespace.
- Navigation uses Inter 14px / Medium; active items use primary text and an
  elevated background. Use bold button labels and at least 44px mobile touch targets.
- Pin the **Notes** and **Chats** tabs to the navigation footer with bottom
  safe-area spacing. Only categories scroll above them. Use Nuxt UI `UTabs`
  with `variant="pill"`, `color="primary"`, `size="sm"`, and `:content="false"`.
- Tabs have a 36px visual track, 28px triggers, 16px icons, and 12px Medium labels.
  Preserve 44px mobile hit areas independently of the visual track. Derive the
  active tab from the route and respect unsaved-edit confirmation before navigation.
- Use GitHub Dark syntax colors for illustrative code, bound to local
  `syntax/github-dark/*` variables. The application uses the shared Comark renderer;
  source editing uses a plain textarea. See the [Markdown specification](specification.md#markdown).

Keep detailed behavior in the specification rather than repeating it on the canvas
or in this guide. Use the [visual testing guide](visual-testing.md) for regression
checks and the [deployment guide](deployment.md#deployment-verification) for
hosted/device checks, including on-screen keyboards and safe areas.
