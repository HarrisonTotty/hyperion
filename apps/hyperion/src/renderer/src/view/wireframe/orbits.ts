import { add, scale, type Vec3 } from "../../geometry/vec3";
import { type KeplerOrbit, orbitPolyline } from "../../lib/orbit";
import type { ProjectionCamera, Viewport } from "../camera/projection";
import { distanceSagWithin, type Polyline, sampleCurve } from "./curve";

/**
 * An orbit's ellipse from its focus as a function of the eccentric anomaly E, m in the axes of the
 * parent's frame: a (cos E − e) P + b sin E Q, the form `lib/orbit.ts` propagates.
 *
 * @remarks
 * P and Q are taken from `orbitPolyline`'s own points at E = 0 (a (1 − e) P) and E = π/2
 * (−a e P + b Q), so that the curve is the propagated one and its orientation is computed once, by
 * `lib/orbit.ts`.
 */
export function ellipseOf(orbit: KeplerOrbit): (eccentricAnomalyRad: number) => Vec3 {
  const { a, e, b, p, q } = ellipseAxesOf(orbit);
  return (eccentricAnomalyRad) =>
    add(
      scale(p, a * (Math.cos(eccentricAnomalyRad) - e)),
      scale(q, b * Math.sin(eccentricAnomalyRad)),
    );
}

/** An orbit's ellipse's figures and axes ({@link ellipseOf}'s). */
interface EllipseAxes {
  /** The semi-major axis a, m. */
  readonly a: number;
  /** The eccentricity e. */
  readonly e: number;
  /** The semi-minor axis b = a √(1 − e²), m. */
  readonly b: number;
  /** The unit vector P towards periapsis, in the axes of the parent's frame. */
  readonly p: Vec3;
  /**
   * The unit vector Q square to P in the orbit's plane, along the motion at periapsis, in the same
   * axes.
   */
  readonly q: Vec3;
}

function ellipseAxesOf(orbit: KeplerOrbit): EllipseAxes {
  const [periapsis, quarter] = orbitPolyline(orbit, 4);
  if (periapsis === undefined || quarter === undefined) {
    throw new Error("an orbit's polyline has fewer points than it was asked for");
  }
  const a = orbit.semiMajorAxisM;
  const e = orbit.eccentricity;
  const b = a * Math.sqrt(1 - e * e);
  const p = scale(periapsis, 1 / (a * (1 - e)));
  const q = scale(add(quarter, scale(p, a * e)), 1 / b);
  return { a, e, b, p, q };
}

/**
 * An orbit's path as the wireframe draws it, sampled by screen-space error rather than a fixed count
 * (plan R02, R02.T12.b): each chord leaves a sagitta under 0.25 px, so a far orbit takes few points
 * and a near one many, and stands within `CURVE_DEPTH_SAG_SHARE` of the orbit's distance along the
 * view, so that an orbit seen from near its focus, drawn nearly straight, passes behind its planet
 * (R08.T17).
 *
 * @param parentM - The orbit's focus (its parent's centre) from the camera, m.
 */
export function orbitPath(
  orbit: KeplerOrbit,
  parentM: Vec3,
  camera: ProjectionCamera,
  viewport: Viewport,
): ReadonlyArray<Polyline> {
  const { a, e, b, p, q } = ellipseAxesOf(orbit);
  const { x: parentX, y: parentY, z: parentZ } = parentM;
  return sampleCurve(
    {
      // The focus plus {@link ellipseOf}'s point, with no vector but the sum: the same products
      // and sums in the same order as its `scale`s and `add`s (lane perf-long-tasks-5b).
      point: (eccentricAnomalyRad) => {
        const alongP = a * (Math.cos(eccentricAnomalyRad) - e);
        const alongQ = b * Math.sin(eccentricAnomalyRad);
        return {
          x: parentX + (p.x * alongP + q.x * alongQ),
          y: parentY + (p.y * alongP + q.y * alongQ),
          z: parentZ + (p.z * alongP + q.z * alongQ),
        };
      },
      windows: [[0, 2 * Math.PI]],
      initialSpans: 16,
      depthSagWithin: distanceSagWithin,
    },
    camera,
    viewport,
  );
}
