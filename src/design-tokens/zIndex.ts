/** Stacking order, named. Values are the ones the app already used inline:
 *  1 (insights card menu over its card), 10 (AppTopBar over scrolling content),
 *  1000 (ForegroundHandoff floating above everything). `overlay` is the slot
 *  between chrome and toasts for drawers and scrim-backed panels. */
export const ZIndex = {
  base: 0,
  raised: 1,
  header: 10,
  overlay: 100,
  toast: 1000,
} as const;
