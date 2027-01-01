// Whether something is over a page whose own keys are heard anywhere on it, such as N for a new routine.
// A window keeps only Esc and Tab for itself, so any other key would go on to the page behind it.
// Not every window is `aria-modal`: the app's search is only a `.modal`. The bell's list, an open list of
// choices and a menu are no windows, but they are what the person is in.
const OVER = '.modal, [aria-modal="true"], .notices, .select__menu, [role="menu"]'
// A menu can close itself during its own keydown, before the event reaches the window: the event's target
// still has that menu above it.
export const isPageBehind = (e?: KeyboardEvent): boolean => document.querySelector(OVER) !== null || (e?.target as HTMLElement | null)?.closest?.(OVER) != null
