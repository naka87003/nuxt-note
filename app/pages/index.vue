<script setup lang="ts">
import { useEventListener } from "@vueuse/core";
import { headline, siteDescription, siteTitle, tagline } from "~/utils/seo";

definePageMeta({ layout: false });
const { loggedIn } = useUserSession();
const route = useRoute();

if (loggedIn.value) await navigateTo("/notes", { replace: true });

const signingIn = ref(false);

async function signIn() {
  if (signingIn.value) return;
  signingIn.value = true;

  try {
    await navigateTo("/auth/github", { external: true });
  } catch (error) {
    signingIn.value = false;
    throw error;
  }
}

// Restore the button when returning from GitHub via the browser's back button.
useEventListener("pageshow", () => {
  signingIn.value = false;
});

const features = [
  {
    icon: "i-lucide-file-text",
    title: "Markdown notes",
    description: "Write what you learn in Markdown.",
  },
  {
    icon: "i-lucide-folder-search",
    title: "Categories and search",
    description: "Organize and find your notes easily.",
  },
  {
    icon: "i-lucide-messages-square",
    title: "AI chat",
    description: "Refine your knowledge with AI.",
  },
  {
    icon: "i-lucide-plug",
    title: "MCP integration",
    description: "Connect your notes to your AI tools.",
  },
];

useSeoMeta({
  title: siteTitle,
  description: siteDescription,
});
</script>

<template>
  <div class="landing bg-muted">
    <a href="#main-content" class="skip-link">Skip to content</a>
    <header
      class="flex h-16 items-center justify-between border-b border-default"
    >
      <AppBrand />
      <ThemePopover />
    </header>
    <main id="main-content">
      <LandingBackgroundDots />
      <div class="hero">
        <h1>
          {{ headline }} <span class="block text-primary">{{ tagline }}</span>
        </h1>
        <p>{{ siteDescription }}</p>
      </div>
      <section id="login" class="access-panel" aria-label="Sign in">
        <UAlert
          v-if="route.query.error === 'github'"
          color="error"
          variant="soft"
          role="alert"
          title="GitHub sign-in could not be completed."
          description="Please try signing in again."
        />
        <UButton
          type="button"
          :loading="signingIn"
          size="xl"
          block
          class="min-h-12"
          @click="signIn"
        >
          <img
            v-if="!signingIn"
            src="/images/github-invertocat.svg"
            width="20"
            height="20"
            alt=""
          />
          Sign in with GitHub
        </UButton>
        <p class="small-copy">Your notes are private by default.</p>
      </section>
      <section id="features" class="feature-grid" aria-label="Features">
        <article
          v-for="feature in features"
          :key="feature.title"
          class="feature-card grid grid-cols-[auto_1fr] gap-x-3"
        >
          <UIcon :name="feature.icon" class="row-span-2 size-6 text-primary" />
          <h2>{{ feature.title }}</h2>
          <p>{{ feature.description }}</p>
        </article>
      </section>
    </main>
    <footer>
      <a
        href="https://github.com/naka87003/nuxt-note"
        class="inline-flex min-h-11 items-center gap-2 text-sm text-muted hover:text-highlighted hover:underline"
      >
        <img
          src="/images/github-invertocat.svg"
          width="16"
          height="16"
          alt=""
          class="invert"
        />
        Source code on GitHub
      </a>
    </footer>
  </div>
</template>

<style scoped>
.landing {
  --column-gap: clamp(48px, 7vw, 112px);
  --login-width: 440px;
  --features-width: 560px;
  --content-width: calc(
    var(--login-width) + var(--column-gap) + var(--features-width)
  );
  --gutter: max(16px, 5vw, (100% - var(--content-width)) / 2);
  position: relative;
  display: grid;
  grid-template-rows: auto 1fr auto;
  min-height: 100dvh;
}
header,
main,
footer {
  padding-inline: var(--gutter);
}
footer {
  padding-bottom: calc(8px + env(safe-area-inset-bottom));
}
main {
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: minmax(0, var(--login-width)) minmax(
      0,
      var(--features-width)
    );
  place-content: center;
  align-items: start;
  gap: clamp(40px, 4vw, 64px) var(--column-gap);
  padding-block: 32px;
  background: radial-gradient(
    ellipse 55% 36% at right top,
    color-mix(in srgb, var(--ui-primary) 25%, transparent),
    transparent
  );
}
.hero {
  grid-column: 1 / -1;
}
h1,
h2 {
  color: var(--ui-text-highlighted);
}
h1 {
  font-size: clamp(36px, 3.7vw, 56px);
  line-height: 1.16;
  letter-spacing: -0.04em;
  font-weight: 800;
}
.hero p {
  text-wrap: balance;
  margin-top: 20px;
  font-size: 18px;
  line-height: 1.6;
  color: var(--ui-text-muted);
}
.access-panel {
  display: grid;
  gap: 12px;
  text-align: center;
}
.small-copy,
.feature-card p {
  font-size: 14px;
  line-height: 1.55;
  color: var(--ui-text-dimmed);
}
.feature-grid {
  display: grid;
  align-items: start;
  gap: 24px;
}
.feature-card p {
  text-wrap: balance;
}
.feature-card h2 {
  font-weight: 700;
  margin-bottom: 4px;
  font-size: 16px;
  line-height: 1.3;
}
.skip-link {
  position: absolute;
  top: -80px;
  left: 16px;
  z-index: 2;
  padding: 12px;
  background: var(--ui-bg);
}
.skip-link:focus {
  top: 12px;
}
@media (prefers-reduced-motion: no-preference) {
  .hero,
  .access-panel,
  .feature-grid {
    animation: fade-in 350ms ease-out;
  }
}
@keyframes fade-in {
  from {
    opacity: 0;
  }
}
@media (min-width: 1200px) {
  .feature-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    row-gap: 36px;
  }
}
@media (max-width: 959px) {
  .landing {
    --content-width: 600px;
  }
  main {
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
  }
  h1 {
    font-size: clamp(22px, 6.9vw, 46px);
    text-wrap: balance;
  }
  .hero p {
    font-size: 16px;
  }
  .access-panel {
    gap: 8px;
  }
  .feature-grid {
    margin-top: 16px;
  }
  .feature-card h2 {
    font-size: 14px;
  }
}
</style>
