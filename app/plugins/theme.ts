import colors from "tailwindcss/colors";
import { nuxtSymbolPath } from "~/utils/brand";
import {
  defaultThemeColors,
  neutralColors,
  primaryColors,
  resolveThemeColor,
} from "~/utils/theme";

export default defineNuxtPlugin(() => {
  const appConfig = useAppConfig();

  const options = {
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax" as const,
    path: "/",
  };

  const primary = useCookie<string>("nuxt-note-primary", options);
  const neutral = useCookie<string>("nuxt-note-neutral", options);

  appConfig.ui.colors.primary = resolveThemeColor(
    primary.value,
    primaryColors,
    defaultThemeColors.primary,
  );
  appConfig.ui.colors.neutral = resolveThemeColor(
    neutral.value,
    neutralColors,
    defaultThemeColors.neutral,
  );

  useHead(() => {
    const name = resolveThemeColor(
      appConfig.ui.colors.primary,
      primaryColors,
      defaultThemeColors.primary,
    );

    const color = name === "green" ? "#00c16a" : colors[name][500];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 54 324 216"><path fill="${color}" d="${nuxtSymbolPath}"/></svg>`;

    return {
      link: [
        {
          key: "favicon",
          rel: "icon",
          type: "image/svg+xml",
          href: `data:image/svg+xml,${encodeURIComponent(svg)}`,
        },
      ],
    };
  });

  if (import.meta.client) {
    watch(
      () => appConfig.ui.colors.primary,
      (value) => {
        primary.value = value;
      },
    );
    watch(
      () => appConfig.ui.colors.neutral,
      (value) => {
        neutral.value = value;
      },
    );
  }
});
