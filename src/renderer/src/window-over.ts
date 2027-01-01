// Whether something is over a page whose own keys are heard anywhere on it, such as N for a new routine. A window takes
// only Esc and Tab for itself, so any other key would go on to the page behind it.
//
// Not every window is `aria-modal`: the app's search is only a `.modal`. The bell's list, an open list of choices and a
// menu are no windows, but they are what the person is in.
export const isPageBehind = (): boolean => document.querySelector('.modal, [aria-modal="true"], .notices, .select__menu, [role="menu"]') !== null
