import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  compute3DSegmentLengthFt,
  computeDeflectionAngleDeg,
  recommendSprinkler,
  type Vector3D,
  validateSpatialLayout,
} from "../../src/engine";
import {
  CeilingConstructionSchema,
  type GraphEdge,
  type GraphNode,
  type HazardClass,
  HazardClassSchema,
  type ProjectInput,
  ProjectInputSchema,
  type RoomPolygon,
  SprinklerCurveModeSchema,
} from "../../src/schema/afss.schema";

const VALID_SPATIAL_HAZARDS: readonly Exclude<HazardClass, "STORAGE_OVER_12FT">[] = [
  "LH",
  "OH1",
  "OH2",
  "EH1",
  "EH2",
];

const VALID_TEMPERATURE_RATINGS = new Set([155, 200, 286, 360]);

function makeNodeArb(id: string): fc.Arbitrary<GraphNode> {
  return fc.record({
    id: fc.constant(id),
    kind: fc.constant("JUNCTION" as const),
    xFt: fc.double({ min: -5000, max: 5000, noNaN: true, noDefaultInfinity: true }),
    yFt: fc.double({ min: -5000, max: 5000, noNaN: true, noDefaultInfinity: true }),
    zFt: fc.double({ min: -5000, max: 5000, noNaN: true, noDefaultInfinity: true }),
  });
}

function makeNonZeroVectorArb(): fc.Arbitrary<Vector3D> {
  return fc
    .record({
      x: fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }),
      y: fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }),
      z: fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }),
    })
    .filter((v) => Math.hypot(v.x, v.y, v.z) > 1e-4);
}

describe("L2-GUARDED Tier 3 Property-Based Engine Invariants (fast-check)", () => {
  describe("1. compute3DSegmentLengthFt Metric Space Invariants (GM-38)", () => {
    it("satisfies non-negativity, symmetry, norm bounds, and triangle inequality", () => {
      fc.assert(
        fc.property(makeNodeArb("A"), makeNodeArb("B"), makeNodeArb("C"), (a, b, c) => {
          const dab = compute3DSegmentLengthFt(a, b);
          const dba = compute3DSegmentLengthFt(b, a);
          const dbc = compute3DSegmentLengthFt(b, c);
          const dac = compute3DSegmentLengthFt(a, c);
          const daa = compute3DSegmentLengthFt(a, a);

          expect(daa).toBe(0);
          expect(dab).toBeGreaterThanOrEqual(0);
          expect(Number.isFinite(dab)).toBe(true);
          expect(Math.abs(dab - dba)).toBeLessThanOrEqual(1e-12);

          const dx = Math.abs(b.xFt - a.xFt);
          const dy = Math.abs(b.yFt - a.yFt);
          const dz = Math.abs(b.zFt - a.zFt);
          const maxAxis = Math.max(dx, dy, dz);
          const l1Norm = dx + dy + dz;

          expect(dab + 1e-12).toBeGreaterThanOrEqual(maxAxis);
          expect(dab).toBeLessThanOrEqual(l1Norm + 1e-12);
          expect(dac).toBeLessThanOrEqual(dab + dbc + 1e-9);
        }),
        { numRuns: 300 },
      );
    });
  });

  describe("2. computeDeflectionAngleDeg Angular & Scaling Invariants (GM-40)", () => {
    it("is always in [0, 180] and invariant under positive scaling of both vectors", () => {
      const anyVectorArb: fc.Arbitrary<Vector3D> = fc.record({
        x: fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }),
        y: fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }),
        z: fc.double({ min: -1000, max: 1000, noNaN: true, noDefaultInfinity: true }),
      });

      fc.assert(
        fc.property(anyVectorArb, anyVectorArb, (v1, v2) => {
          const angle = computeDeflectionAngleDeg(v1, v2);
          expect(Number.isFinite(angle)).toBe(true);
          expect(angle).toBeGreaterThanOrEqual(0);
          expect(angle).toBeLessThanOrEqual(180);
        }),
        { numRuns: 250 },
      );

      fc.assert(
        fc.property(
          makeNonZeroVectorArb(),
          makeNonZeroVectorArb(),
          fc.double({ min: 0.01, max: 1000, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.01, max: 1000, noNaN: true, noDefaultInfinity: true }),
          (vIn, vOut, s1, s2) => {
            const baseAngle = computeDeflectionAngleDeg(vIn, vOut);
            const scaledAngle = computeDeflectionAngleDeg(
              { x: vIn.x * s1, y: vIn.y * s1, z: vIn.z * s1 },
              { x: vOut.x * s2, y: vOut.y * s2, z: vOut.z * s2 },
            );
            expect(scaledAngle).toBeGreaterThanOrEqual(0);
            expect(scaledAngle).toBeLessThanOrEqual(180);
            expect(Math.abs(scaledAngle - baseAngle)).toBeLessThanOrEqual(1e-4);
          },
        ),
        { numRuns: 300 },
      );
    });
  });

  describe("3. validateSpatialLayout Cold-Soldering Invariant (GM-37)", () => {
    it("always emits SPATIAL_HEAD_TOO_CLOSE whenever 2 co-planar SPRINKLER nodes have 2D separation in (0.1, 5.99) ft", () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...VALID_SPATIAL_HAZARDS),
          fc.constantFrom(...SprinklerCurveModeSchema.options),
          fc.double({ min: -200, max: 200, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: -200, max: 200, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 8, max: 28, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.11, max: 5.98, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0, max: 2 * Math.PI, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: -3.9, max: 3.9, noNaN: true, noDefaultInfinity: true }),
          fc.boolean(),
          (hazardClass, sprinklerCurveMode, x1, y1, z1, sepFt, bearingRad, dzFt, withBoundary) => {
            const x2 = x1 + sepFt * Math.cos(bearingRad);
            const y2 = y1 + sepFt * Math.sin(bearingRad);
            const z2 = Math.max(4, z1 + dzFt);
            fc.pre(Math.abs(z1 - z2) <= 4.0);
            const actual2D = Math.hypot(x2 - x1, y2 - y1);
            fc.pre(actual2D > 0.1 && actual2D < 5.99);

            const nodes: GraphNode[] = [
              { id: "H_1", kind: "SPRINKLER", xFt: x1, yFt: y1, zFt: z1, kFactor: 5.6 },
              { id: "H_2", kind: "SPRINKLER", xFt: x2, yFt: y2, zFt: z2, kFactor: 5.6 },
              { id: "R_BASE", kind: "RISER_BASE", xFt: x1, yFt: y1, zFt: 0 },
            ];
            const edges: GraphEdge[] = [
              {
                id: "E_1",
                group: "BRANCH",
                fromNodeId: "H_1",
                toNodeId: "H_2",
                lengthFt: Math.max(0.1, compute3DSegmentLengthFt(nodes[0], nodes[1])),
                nominalIn: "1",
                materialId: "BLACK_STEEL_SCH40",
                isSizeLocked: false,
                autoDetectFittings: true,
                use3DGeometryLength: true,
                fittings: [],
              },
              {
                id: "E_R",
                group: "RISER",
                fromNodeId: "H_2",
                toNodeId: "R_BASE",
                lengthFt: Math.max(0.1, compute3DSegmentLengthFt(nodes[1], nodes[2])),
                nominalIn: "4",
                materialId: "BLACK_STEEL_SCH40",
                isSizeLocked: false,
                autoDetectFittings: true,
                use3DGeometryLength: true,
                fittings: [],
              },
            ];

            const boundaries: RoomPolygon[] | undefined = withBoundary
              ? [
                  {
                    id: "ROOM_PROP",
                    label: "Property Zone",
                    verticesFt: [
                      { xFt: Math.min(x1, x2) - 5, yFt: Math.min(y1, y2) - 5 },
                      { xFt: Math.max(x1, x2) + 5, yFt: Math.min(y1, y2) - 5 },
                      { xFt: Math.max(x1, x2) + 5, yFt: Math.max(y1, y2) + 5 },
                      { xFt: Math.min(x1, x2) - 5, yFt: Math.max(y1, y2) + 5 },
                    ],
                    ceilingHeightFt: 15,
                  },
                ]
              : undefined;

            const input: ProjectInput = ProjectInputSchema.parse({
              schemaVersion: 3,
              hazardClass,
              systemType: "wet",
              sprinklerCurveMode,
              network: {
                kind: "graph",
                nodes,
                edges,
                ...(boundaries ? { boundaries } : {}),
              },
              supply: { mode: "PUMP_AND_TANK" },
            });

            const violations = validateSpatialLayout(input, nodes, edges, boundaries);
            expect(violations.some((v) => v.ruleCode === "SPATIAL_HEAD_TOO_CLOSE")).toBe(true);
          },
        ),
        { numRuns: 200 },
      );
    });
  });

  describe("4. recommendSprinkler Temperature Rating Monotonicity (GM-41)", () => {
    it("returns valid rating in {155, 200, 286, 360} and is monotonically non-decreasing over [32, 350] F", () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...HazardClassSchema.options),
          fc.constantFrom("wet" as const, "dry" as const),
          fc.constantFrom(undefined, ...CeilingConstructionSchema.options),
          fc.constantFrom(undefined, ...SprinklerCurveModeSchema.options),
          fc.double({ min: 32, max: 350, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0, max: 318, noNaN: true, noDefaultInfinity: true }),
          (hazardClass, systemType, ceilingConstruction, sprinklerCurveMode, tempLowF, tempDeltaF) => {
            const tempHighF = Math.min(350, tempLowF + tempDeltaF);

            const makeInput = (maxAmbientCeilingTempF: number): ProjectInput =>
              ProjectInputSchema.parse({
                schemaVersion: 3,
                hazardClass,
                systemType,
                ...(ceilingConstruction ? { ceilingConstruction } : {}),
                ...(sprinklerCurveMode ? { sprinklerCurveMode } : {}),
                maxAmbientCeilingTempF,
                network: {
                  kind: "idealized-tree",
                  highestSprinklerElevFt: 20,
                  mainRunFt: 120,
                  pipeGroupOverrides: {},
                },
                supply: { mode: "PUMP_AND_TANK" },
              });

            const recLow = recommendSprinkler(makeInput(tempLowF));
            const recHigh = recommendSprinkler(makeInput(tempHighF));

            expect(VALID_TEMPERATURE_RATINGS.has(recLow.temperatureRatingF)).toBe(true);
            expect(VALID_TEMPERATURE_RATINGS.has(recHigh.temperatureRatingF)).toBe(true);
            expect(recHigh.temperatureRatingF).toBeGreaterThanOrEqual(recLow.temperatureRatingF);
          },
        ),
        { numRuns: 300 },
      );
    });
  });
});
