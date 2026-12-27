// The theme picker: a labelled native <select>, so keyboards and screen
// readers already know how to use it.

import type { ThemeEngine } from "./engine.ts";

export function mountPicker(
  select: HTMLSelectElement,
  engine: ThemeEngine,
): void {
  select.replaceChildren(
    ...engine.themes.map((theme) => {
      const option = document.createElement("option");
      option.value = theme.manifest.id;
      option.textContent = theme.manifest.name;
      option.title = theme.manifest.description;
      return option;
    }),
  );
  select.value = engine.current?.manifest.id ?? "";
  select.addEventListener("change", () => engine.select(select.value));
}
