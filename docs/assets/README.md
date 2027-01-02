# Brand and sign-in assets

## Logo and GitHub sign-in

The landing page, workspace, and settings headers use `AppBrand.vue`. The symbol and Note fills follow `--ui-primary`. See [Brand Assets](https://www.figma.com/design/gkpXsU7QuoSzpXxo3QC99n?node-id=238-1888) for the current logo and [Archive](https://www.figma.com/design/gkpXsU7QuoSzpXxo3QC99n?node-id=671-6810) for the retired landing illustrations.

The sign-in button and the source code link in the footer use `public/images/github-invertocat.svg` from the [GitHub Brand Toolkit](https://brand.github.com/foundations/logo).

## Social sharing image

All pages use `public/images/og-image.png` (1200 × 630) for Open Graph and Twitter/X cards. To update it, edit the [OG Image frame](https://www.figma.com/design/gkpXsU7QuoSzpXxo3QC99n?node-id=420-4057), export PNG at 1×, and replace the committed file. Builds need no image-generation dependency. Shared social titles and descriptions live in `app/utils/seo.ts`; the artwork contains no private Note or Chat content.

Absolute image URLs use the site origin configured in `nuxt.config.ts`. See [domain configuration](../deployment.md#domain-and-mcp-configuration) for environment overrides.
