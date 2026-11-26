import type {
  AFSSResult,
  AssumptionRecord,
  GuardrailFlag,
  HydraulicStepRow,
  ProjectInput,
} from "../schema/afss.schema";
import type { SpatialViolationItem } from "./spatialValidator";

export interface PermitSubmittalStatusResult {
  eligible: boolean;
  positioningBanner:
    | "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL"
    | "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT";
  checks: Array<{
    id: string;
    label: string;
    passed: boolean;
    detail: string;
  }>;
}

/**
 * Evaluates the strict 6-part runtime Permit-Grade BFP / NFPA 13 Submittal unlock gate (GM-47).
 * Never unlocks unless every heuristic is replaced by exact graph fittings & valve curves,
 * zero BLOCK/spatial flags remain, PME PRC credentials + RA 9514 attestation are supplied,
 * and gridded nodal convergence (when active) passes.
 */
export function evaluatePermitSubmittalGate(params: {
  input: ProjectInput;
  assumptions: AssumptionRecord[];
  hydraulicSteps: HydraulicStepRow[];
  flags: GuardrailFlag[];
  spatialViolations?: SpatialViolationItem[];
  griddedSolverSummary?: NonNullable<AFSSResult["payload"]>["griddedSolverSummary"];
}): PermitSubmittalStatusResult {
  const { input, assumptions, hydraulicSteps, flags, spatialViolations, griddedSolverSummary } = params;

  const isGraph = input.network.kind === "graph";
  const hasHeuristicAssumption = assumptions.some((a) => a.kind === "HEURISTIC");
  const hasHeuristicStep = hydraulicSteps.some((s) => s.fittingLengthSource === "HEURISTIC_MULTIPLIER");
  const noHeuristics = isGraph && !hasHeuristicAssumption && !hasHeuristicStep;

  const hasBlocks = flags.some((f) => f.severity === "BLOCK");
  const spatialCount = spatialViolations?.length ?? 0;
  const noBlocksOrSpatialFlags = !hasBlocks && spatialCount === 0;

  const hasPme =
    input.projectMeta.preparedByPme.trim().length > 0 && input.projectMeta.prcLicenseNo.trim().length > 0;
  const hasRa9514Attestation = input.permitSubmittal?.ra9514ClausesVerifiedByPme === true;
  const solverOk =
    input.layout !== "gridded" ||
    (griddedSolverSummary?.converged === true && griddedSolverSummary?.peakingVerified === true);

  const checks = [
    {
      id: "EXPLICIT_GRAPH",
      label: "Explicit 3D Pipe Network Graph",
      passed: isGraph,
      detail: isGraph
        ? "Explicit graph topology active."
        : "Switch from Idealized Tree to an explicit 2.5D/Gridded graph network.",
    },
    {
      id: "NO_HEURISTICS",
      label: "Zero Heuristics (Exact Fittings & Valve Curves/Cv)",
      passed: noHeuristics,
      detail: noHeuristics
        ? "All fittings and valve losses use exact NFPA 13 tables & manufacturer curves."
        : "Replace Tier 1 fitting multiplier (+20%) / flat +10 psi riser allowance with exact fittings & valve curves.",
    },
    {
      id: "NO_BLOCK_OR_SPATIAL_FLAGS",
      label: "Zero Hard BLOCKs & Zero Spatial Red Flags",
      passed: noBlocksOrSpatialFlags,
      detail: noBlocksOrSpatialFlags
        ? "All guardrail boundaries and 2.5D spatial checks passed."
        : "Resolve all BLOCK guardrails and 2.5D spatial code violations before permit submittal.",
    },
    {
      id: "PME_CREDENTIALS",
      label: "PME Signatory & PRC License Entered",
      passed: hasPme,
      detail: hasPme
        ? `${input.projectMeta.preparedByPme} (PRC ${input.projectMeta.prcLicenseNo})`
        : "Enter Prepared by PME Name and PRC License No. in TopBar Submittal Info.",
    },
    {
      id: "RA9514_ATTESTATION",
      label: "PME Signed RA 9514 RIRR Clause Verification Attestation",
      passed: hasRa9514Attestation,
      detail: hasRa9514Attestation
        ? "PME attested RA 9514 RIRR (2019) clauses verified against printed BFP copy."
        : "Confirm RA 9514 RIRR clause verification attestation in Tier 4 Permit Submittal panel.",
    },
    {
      id: "SOLVER_CONVERGENCE",
      label: "Hydraulic Matrix Convergence & Peaking Verified",
      passed: solverOk,
      detail: solverOk
        ? input.layout === "gridded"
          ? "Newton-Raphson nodal matrix converged and branch peaking verified."
          : "Exact tree DAG hydraulic walk solved cleanly."
        : "Ensure gridded Newton-Raphson solver converges and passes branch peaking verification.",
    },
  ];

  const eligible = checks.every((c) => c.passed);

  return {
    eligible,
    positioningBanner: eligible
      ? "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT"
      : "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
    checks,
  };
}
