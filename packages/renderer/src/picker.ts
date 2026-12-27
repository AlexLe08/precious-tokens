// The theme picker: a labelled native <select>, so keyboards and screen
// readers already know how to use it. The chosen theme's description is
// shown as text and tied to the select with aria-describedby.

import type { ThemeEngine } from "./engine.ts";

export function mountPicker(
  select: HTMLSelectElement,
  engine: ThemeEngine,
  description?: HTMLElement,
): void {
  select.replaceChildren(
    ...engine.themes.map((theme) => {
      const option = document.createElement("option");
      option.value = theme.manifest.id;
      option.textContent = theme.manifest.name;
      return option;
    }),
  );
  const describe = () => {
    if (description)
      description.textContent = engine.current?.manifest.description ?? "";
  };
  if (description?.id) select.setAttribute("aria-describedby", description.id);
  select.value = engine.current?.manifest.id ?? "";
  describe();
  select.addEventListener("change", () => {
    engine.select(select.value);
    describe();
  });
}
