/**
 * iPhone case thumbnail instruction.
 *
 * The Cursor image model follows this when it reconstructs a phone case.
 * A grip mounted on the case stays. A dangling strap comes off. A magnetic
 * ring grip in the center of the back is shown folded flat, never flipped
 * open as a stand.
 */

/**
 * What a generator must follow when it reconstructs a phone case.
 * The framing step does not send this to a model by itself.
 */
export const PHONE_CASE_THUMBNAIL_BRIEF = `You are given one or more photos of the SAME physical phone case. The FIRST image is the primary reference for framing and proportions; the others are additional references of the same product.

Produce ONE clean product thumbnail:
- Show ONLY the phone case and everything mounted ON it (a grip, a magnetic ring, charms, 3D decorations, glitter). Remove the human hand, fingers, and arm; the background and any surfaces; cards, packaging, and any separate dangling beaded strap or chain.
- If the case has an obvious magnetic ring grip in the center of the back, show that ring FOLDED FLAT against the case. The circular metal hoop lies over the printed disc, and the character or medallion in the center stays visible. Do not flip the hoop open, do not stand it out as a kickstand, and do not show a black ring swung away from the disc. When one of the photos already shows the ring folded flat, copy that pose.
- Keep the design 100% accurate. Use all of the photos together to reproduce the exact shape, colors, printed characters, artwork, patterns, camera cutout, and 3D details. Do not invent, restyle, or reinterpret the design.
- Present the case straight-on and upright, large in the frame, fully visible and never cropped, centered on pure white (#ffffff) with a small even margin.`;

export const RING_CLOSED_PROPOSAL_REASON =
  "Magnetic ring grip folded flat against the case. Dangling strap and background left out.";
