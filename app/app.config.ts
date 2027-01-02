import { defaultThemeColors } from "~/utils/theme";

export default defineAppConfig({
  title: "Nuxt Note",
  ui: {
    colors: { ...defaultThemeColors },
    button: { slots: { base: "justify-center font-bold cursor-pointer" } },
  },
});
