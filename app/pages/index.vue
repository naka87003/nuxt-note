<script setup lang="ts">
import { useEventListener } from "@vueuse/core";
import { siteDescription, siteTitle } from "~/utils/seo";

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
    description: "Write and preview Markdown.",
  },
  {
    icon: "i-lucide-folder-search",
    title: "Categories and search",
    description: "Organize and find notes and chats.",
  },
  {
    icon: "i-lucide-messages-square",
    title: "AI chat",
    description: "Turn AI conversations into notes.",
  },
  {
    icon: "i-lucide-plug",
    title: "MCP integration",
    description: "Connect AI agents to your notes.",
  },
];

useSeoMeta({
  title: siteTitle,
  description: siteDescription,
});
</script>

<template>
  <div class="landing">
    <a href="#main-content" class="skip-link">Skip to content</a>
    <header class="public-header">
      <AppBrand />
    </header>
    <main id="main-content">
      <div class="hero">
        <h1>Keep your ideas.<span>Grow your thinking.</span></h1>
        <p>{{ siteDescription }}</p>
      </div>
      <section id="features" class="feature-grid" aria-label="Features">
        <article
          v-for="feature in features"
          :key="feature.title"
          class="feature-card"
        >
          <UIcon :name="feature.icon" class="size-5 text-primary" />
          <h2>{{ feature.title }}</h2>
          <p>{{ feature.description }}</p>
        </article>
      </section>
      <section id="login" class="access-panel" aria-labelledby="access-title">
        <div class="notebook-access">
          <h2 id="access-title">Your ideas, in one place.</h2>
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
          <p class="small-copy">Your notes are private to your account.</p>
        </div>
      </section>
    </main>
  </div>
</template>

<style scoped>
.landing {
  --gutter: clamp(32px, 5vw, 96px);
  --intro-width: 60%;
  position: relative;
}
.public-header {
  position: absolute;
  inset: 0 0 auto;
  display: flex;
  align-items: center;
  min-height: 84px;
  padding-inline: var(--gutter);
}
main {
  display: grid;
  grid-template-columns: var(--intro-width) minmax(0, 1fr);
  grid-template-rows: 53fr 47fr;
  min-height: 100dvh;
  background: var(--ui-bg-muted)
    radial-gradient(
      ellipse 55% 36% at right top,
      color-mix(in srgb, var(--ui-primary) 25%, transparent),
      transparent
    )
    left top / var(--intro-width) 100% no-repeat;
}
.hero,
.feature-grid {
  width: min(100% - 2 * var(--gutter), 600px);
  margin-inline: auto;
}
.hero {
  align-self: end;
  padding: 136px 0 48px;
}
h1,
h2 {
  color: var(--ui-text-highlighted);
  font-weight: 700;
}
h1 {
  font-size: clamp(36px, 3.7vw, 56px);
  line-height: 1.16;
  letter-spacing: -0.04em;
  font-weight: 800;
}
h1 span {
  display: block;
  color: var(--ui-primary);
}
.hero p {
  margin-top: 20px;
  font-size: 18px;
  line-height: 1.6;
  color: var(--ui-text-muted);
}
.access-panel {
  grid-column: 2;
  grid-row: 1 / 3;
  display: grid;
  place-items: center;
  padding: 96px var(--gutter);
  background: var(--ui-bg);
  border-left: 1px solid var(--ui-border);
}
.notebook-access {
  display: grid;
  gap: 24px;
  width: min(100%, 380px);
  text-align: center;
}
.notebook-access h2 {
  font-size: 28px;
  letter-spacing: -0.02em;
}
.small-copy,
.feature-card p {
  font-size: 14px;
  line-height: 1.55;
  color: var(--ui-text-dimmed);
}
.feature-grid {
  display: grid;
  align-content: start;
  padding: clamp(16px, 4vh, 48px) 0 32px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: clamp(24px, 5vh, 64px) 24px;
}
.feature-card h2 {
  margin: 6px 0;
  font-size: 16px;
}
.skip-link {
  position: absolute;
  top: -80px;
  left: 16px;
  z-index: 1;
  padding: 12px;
  background: var(--ui-bg);
}
.skip-link:focus {
  top: 12px;
}
@media (min-width: 960px) and (max-height: 740px) {
  .public-header {
    min-height: 68px;
  }
  .hero p {
    margin-top: 12px;
    font-size: 16px;
  }
  .hero {
    padding: 104px 0 28px;
  }
  h1 {
    font-size: clamp(36px, min(3.7vw, 6.5vh), 46px);
  }
  .feature-grid {
    padding-block: 16px 24px;
    row-gap: 28px;
  }
}
@media (max-width: 959px) {
  .landing {
    --gutter: clamp(16px, 5vw, 32px);
  }
  main {
    display: flex;
    flex-direction: column;
    background-size: 100% 100%;
  }
  .hero {
    margin-top: auto;
  }
  h1 {
    font-size: clamp(28px, 8.5vw, 48px);
  }
  .hero p {
    font-size: 16px;
  }
  .feature-grid {
    margin-bottom: auto;
    padding-bottom: 56px;
  }
  .feature-card h2 {
    margin: 4px 0;
    font-size: 14px;
    line-height: 1.3;
    text-wrap: balance;
  }
  .access-panel {
    position: sticky;
    bottom: 0;
    padding-block: 12px calc(12px + env(safe-area-inset-bottom));
    border-left: 0;
    border-top: 1px solid var(--ui-border);
  }
  .notebook-access {
    gap: 8px;
  }
  .notebook-access h2 {
    display: none;
  }
}
@media (max-width: 767px) {
  .feature-grid {
    grid-template-columns: 1fr;
  }
  .feature-card {
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 12px;
  }
  .feature-card > :first-child {
    grid-row: span 2;
  }
  .feature-card h2 {
    margin: 0 0 4px;
  }
}
</style>
