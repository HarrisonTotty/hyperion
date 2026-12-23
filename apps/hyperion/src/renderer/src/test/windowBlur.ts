import { act } from "@testing-library/react";

/**
 * A window's blur as Chromium sends it, for the tests of what closes at it: the focused element's
 * `blur` and `focusout`, with no `relatedTarget`, since the focus goes to no element of the page,
 * then the window's own `blur`. Each is its own dispatch, as React takes a discrete event, so that
 * whatever the first does has rendered before the second comes. The active element stays, as a
 * window that has lost the focus keeps it.
 */
export function blurWindow(view: Window & typeof globalThis): void {
  const focused = view.document.activeElement;
  if (focused !== null && focused !== view.document.body) {
    act(() => {
      focused.dispatchEvent(new view.FocusEvent("blur", { relatedTarget: null }));
      focused.dispatchEvent(
        new view.FocusEvent("focusout", { bubbles: true, relatedTarget: null }),
      );
    });
  }
  act(() => {
    view.dispatchEvent(new view.FocusEvent("blur"));
  });
}
