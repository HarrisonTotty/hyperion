/**
 * The guard on a GPU panel's draw (plan W05, Design note 4): a frame submits to a view only while
 * its canvas stands where the view was made, and that is where the panel's host stands.
 *
 * @remarks
 * Dockview moves a panel's content into another window before it reports the move (Design note 3),
 * and the host's frames and document stay the old window's until the report comes. In that gap the
 * canvas has left the document its view was made in, so nothing is drawn; the surface releases the
 * view by `move` and makes another once the canvas and the host agree. A canvas adopted into
 * another document is never drawn to or configured again.
 */

import type { HeldView } from "../../../view/windowViews";
import type { HostWindow } from "../../panelHost";

/**
 * Whether a frame may submit to `held`'s view: the view held, its canvas connected and still in
 * the document it was made in, that document the host's, and the host's window open.
 *
 * @param madeIn - The document the view was made in, its canvas's then.
 */
export function maySubmit(
  held: HeldView,
  canvas: Node,
  madeIn: Document,
  host: HostWindow,
): boolean {
  return (
    held.view() !== null &&
    canvas.isConnected &&
    canvas.ownerDocument === madeIn &&
    madeIn === host.document &&
    !host.window.closed
  );
}
