import { recommendSprinkler } from "../engine/index";
import {
  formatValueForDisplay,
  ftToM,
  galToM3,
  gpmToLpm,
  inToMm,
  psiToBar,
  roundTankVolumeGal,
  roundTankVolumeM3,
} from "../engine/units";
import type { AFSSResult, ProjectInput } from "../schema/afss.schema";

type UnitSystem = "SI" | "US";

interface PdfTextLine {
  text: string;
  font: "F1" | "F2";
  fontSize: number;
  lineHeight: number;
  colorRgb?: [number, number, number];
  indent?: number;
  isRuleAbove?: boolean;
}

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_LEFT = 36;
const MARGIN_RIGHT = 36;
const CONTENT_TOP_Y = 736;
const CONTENT_BOTTOM_Y = 54;
const USABLE_WIDTH = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;

const WIN1252_EXTRA = new Map<number, number>([
  [0x20ac, 0x80],
  [0x201a, 0x82],
  [0x0192, 0x83],
  [0x201e, 0x84],
  [0x2026, 0x85],
  [0x2020, 0x86],
  [0x2021, 0x87],
  [0x02c6, 0x88],
  [0x2030, 0x89],
  [0x0160, 0x8a],
  [0x2039, 0x8b],
  [0x0152, 0x8c],
  [0x017d, 0x8e],
  [0x2018, 0x91],
  [0x2019, 0x92],
  [0x201c, 0x93],
  [0x201d, 0x94],
  [0x2022, 0x95],
  [0x2013, 0x96],
  [0x2014, 0x97],
  [0x02dc, 0x98],
  [0x2122, 0x99],
  [0x0161, 0x9a],
  [0x203a, 0x9b],
  [0x0153, 0x9c],
  [0x017e, 0x9e],
  [0x0178, 0x9f],
]);

const ASCII_TRANSLITERATIONS: Record<string, string> = {
  "≥": ">=",
  "≤": "<=",
  "→": "->",
  "←": "<-",
  "↑": "^",
  "↓": "v",
  Δ: "Delta",
  "∑": "Sum",
  "≠": "!=",
  "≈": "~",
  "∞": "inf",
};

/**
 * Encodes PDF 1.4 Type1 Helvetica streams as single-byte WinAnsi (Windows-1252)
 * per ISO 32000-1 Annex D so Helvetica glyphs match byte offsets cleanly (GM-50 / H8).
 */
export function encodeWinAnsiBytes(raw: string): Uint8Array {
  const bytes: number[] = [];
  for (const ch of raw) {
    const translit = ASCII_TRANSLITERATIONS[ch];
    if (translit !== undefined) {
      for (let i = 0; i < translit.length; i++) {
        bytes.push(translit.charCodeAt(i));
      }
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code <= 0x7f || (code >= 0xa0 && code <= 0xff)) {
      bytes.push(code);
    } else {
      const mapped = WIN1252_EXTRA.get(code);
      bytes.push(mapped !== undefined ? mapped : 0x3f);
    }
  }
  return new Uint8Array(bytes);
}

function sanitizePdfText(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, " ").trim();
}

function hasBalancedParentheses(str: string): boolean {
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "(") {
      depth++;
    } else if (ch === ")") {
      depth--;
      if (depth < 0) {
        return false;
      }
    }
  }
  return depth === 0;
}

/**
 * Escapes backslashes and, if unbalanced, parentheses for PDF 1.4 literal strings.
 * Preserves balanced parentheses such as "NFPA 13 (2022)" unescaped per ISO 32000-1 §7.3.4.2
 * so raw UTF-8 text assertions see exact citation strings.
 */
function encodePdfLiteral(raw: string): string {
  const cleaned = sanitizePdfText(raw).replace(/\\/g, "\\\\");
  if (hasBalancedParentheses(cleaned)) {
    return `(${cleaned})`;
  }
  return `(${cleaned.replace(/\(/g, "\\(").replace(/\)/g, "\\)")})`;
}

function wrapText(text: string, maxChars: number): string[] {
  const normalized = sanitizePdfText(text);
  if (normalized.length <= maxChars) {
    return [normalized];
  }
  const words = normalized.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (word.length > maxChars) {
      if (current.length > 0) {
        lines.push(current);
        current = "";
      }
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }
      continue;
    }

    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }

  if (current.length > 0) {
    lines.push(current);
  }
  return lines.length > 0 ? lines : [""];
}

function formatDualFlow(gpm: number, unitSystem: UnitSystem): string {
  const lpm = `${Math.round(gpmToLpm(gpm)).toLocaleString("en-US")} L/min`;
  const us = `${gpm.toFixed(1)} GPM`;
  return unitSystem === "SI" ? `${lpm} (${us})` : `${us} (${lpm})`;
}

function formatDualPressure(psi: number, unitSystem: UnitSystem): string {
  const bar = `${psiToBar(psi).toFixed(2)} bar`;
  const us = `${psi.toFixed(1)} PSI`;
  return unitSystem === "SI" ? `${bar} (${us})` : `${us} (${bar})`;
}

function formatDualLength(ft: number, unitSystem: UnitSystem): string {
  const m = `${ftToM(ft).toFixed(2)} m`;
  const us = `${ft.toFixed(1)} ft`;
  return unitSystem === "SI" ? `${m} (${us})` : `${us} (${m})`;
}

function formatDualVelocity(fps: number, unitSystem: UnitSystem): string {
  const mps = `${ftToM(fps).toFixed(2)} m/s`;
  const us = `${fps.toFixed(2)} ft/s`;
  return unitSystem === "SI" ? `${mps} (${us})` : `${us} (${mps})`;
}

function formatStepFlow(gpm: number, unitSystem: UnitSystem): string {
  return unitSystem === "SI" ? `${gpmToLpm(gpm).toFixed(1)} L/m` : `${gpm.toFixed(1)} gpm`;
}

function formatStepPressure(psi: number, unitSystem: UnitSystem): string {
  return unitSystem === "SI" ? `${psiToBar(psi).toFixed(2)} bar` : `${psi.toFixed(2)} psi`;
}

function hasActiveOverridesOrWarnings(result: AFSSResult): boolean {
  if (result.status === "WARN") {
    return true;
  }
  if (result.flags.some((f) => f.severity === "WARN")) {
    return true;
  }
  return result.assumptions.some((a) => a.kind === "USER_OVERRIDE");
}

function buildReportLines(input: ProjectInput, result: AFSSResult, unitSystem: UnitSystem): PdfTextLine[] {
  const lines: PdfTextLine[] = [];
  const push = (text: string, opts: Partial<Omit<PdfTextLine, "text">> = {}) => {
    const font = opts.font ?? "F1";
    const fontSize = opts.fontSize ?? 8.5;
    const lineHeight = opts.lineHeight ?? Math.ceil(fontSize * 1.4);
    const maxChars = Math.max(40, Math.floor((USABLE_WIDTH - (opts.indent ?? 0)) / (fontSize * 0.52)));
    const wrapped = wrapText(text, maxChars);
    wrapped.forEach((segment, idx) => {
      lines.push({
        text: segment,
        font,
        fontSize,
        lineHeight,
        colorRgb: opts.colorRgb,
        indent: opts.indent,
        isRuleAbove: idx === 0 ? opts.isRuleAbove : false,
      });
    });
  };

  const pushRawLine = (text: string, opts: Partial<Omit<PdfTextLine, "text">> = {}) => {
    const font = opts.font ?? "F1";
    const fontSize = opts.fontSize ?? 7.2;
    const lineHeight = opts.lineHeight ?? 11;
    lines.push({
      text: sanitizePdfText(text),
      font,
      fontSize,
      lineHeight,
      colorRgb: opts.colorRgb,
      indent: opts.indent,
      isRuleAbove: opts.isRuleAbove,
    });
  };

  const addSectionTitle = (title: string) => {
    lines.push({
      text: "",
      font: "F1",
      fontSize: 6,
      lineHeight: 6,
    });
    push(title, {
      font: "F2",
      fontSize: 10.5,
      lineHeight: 16,
      colorRgb: [0.08, 0.2, 0.38],
      isRuleAbove: true,
    });
  };

  const isPermitGrade = result.positioningBanner === "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT";

  // Document Title & Positioning
  push("CTHUGHA AFSS HYDRAULIC CALCULATION & SUBMITTAL REPORT", {
    font: "F2",
    fontSize: 13,
    lineHeight: 18,
    colorRgb: [0.06, 0.14, 0.28],
  });
  push(result.positioningBanner, {
    font: "F2",
    fontSize: 9.5,
    lineHeight: 14,
    colorRgb: isPermitGrade ? [0.02, 0.45, 0.25] : [0.68, 0.12, 0.12],
  });

  if (!isPermitGrade && hasActiveOverridesOrWarnings(result)) {
    push("WARNING: OVERRIDES / HEURISTICS ACTIVE", {
      font: "F2",
      fontSize: 9.5,
      lineHeight: 14,
      colorRgb: [0.76, 0.36, 0.02],
    });
  }

  // Project & PME Signature Block
  addSectionTitle("1. PROJECT & PME SUBMITTAL METADATA");
  push(`Project Title: ${input.projectMeta.title}`, { font: "F2", fontSize: 9, lineHeight: 13 });
  const pmeName = input.projectMeta.preparedByPme.trim() || "Not Specified";
  const prcNo = input.projectMeta.prcLicenseNo.trim() || "Not Specified";
  pushRawLine(`Prepared by / PRC License No.: ${pmeName} | PRC License No.: ${prcNo}`, {
    font: "F2",
    fontSize: 8.5,
    lineHeight: 13,
  });
  push("PME Signature: ___________________________   PTR No.: _______________   Date: _______________", {
    fontSize: 8,
    lineHeight: 14,
  });
  if (input.projectMeta.rirrOccupancyCode || input.projectMeta.buildingStoreys !== undefined) {
    push(
      `RA 9514 Occupancy Code: ${input.projectMeta.rirrOccupancyCode ?? "N/A"} | Building Storeys: ${input.projectMeta.buildingStoreys ?? "N/A"}`,
      { fontSize: 8.5, lineHeight: 12 },
    );
  }
  pushRawLine(
    `engineVersion: ${result.engineVersion} | standardsEditionHash: ${result.standardsEditionHash}`,
    { fontSize: 8, lineHeight: 12 },
  );
  pushRawLine(
    `inputHash: ${result.inputHash} | Status: ${result.status} | Display Unit System: ${unitSystem}`,
    { fontSize: 8, lineHeight: 12 },
  );

  // Executive Verdict Summary
  addSectionTitle("2. EXECUTIVE VERDICT SUMMARY");
  if (result.payload === null) {
    push(
      "CALCULATION BLOCKED — HARD ENGINEERING BOUNDARY EXCEEDED. Numerical equipment sizing is suppressed until blocking conditions are resolved.",
      { font: "F2", fontSize: 9, lineHeight: 14, colorRgb: [0.72, 0.1, 0.1] },
    );
  } else {
    const { equipment, demand, remoteArea } = result.payload;

    if (equipment.firePumpRequired) {
      const pumpLabel = equipment.isBoosterOnMunicipal ? "Booster Fire Pump" : "Fire Pump";
      push(
        `${pumpLabel}: ${equipment.ratedFlowGpm.toFixed(0)} GPM @ ${equipment.ratedNetPressurePsi.toFixed(1)} PSI Net (${formatDualFlow(equipment.ratedFlowGpm, unitSystem)} @ ${formatDualPressure(equipment.ratedNetPressurePsi, unitSystem)})`,
        { font: "F2", fontSize: 9, lineHeight: 13 },
      );
      push(
        `Pump Performance & Headers: Churn Net ${formatDualPressure(equipment.churnNetPressurePsi, unitSystem)} | Total Churn Discharge ${formatDualPressure(equipment.churnTotalDischargePressurePsi, unitSystem)} | 150% Overload ${formatDualFlow(equipment.overload150FlowGpm, unitSystem)} @ ${formatDualPressure(equipment.overload150NetPressurePsi, unitSystem)} | Suction/Discharge: ${equipment.minSuctionPipeNominalIn} in. / ${equipment.minDischargePipeNominalIn} in.`,
        { fontSize: 8.2, lineHeight: 12, indent: 8 },
      );
    } else {
      const availPsi = equipment.municipalEvaluation?.availablePressureAtDemandPsi ?? 0;
      const cushionPsi = equipment.municipalEvaluation?.cushionPsi ?? 0;
      push(
        `Fire Pump: MUNICIPAL SUPPLY ADEQUATE — NO FIRE PUMP REQUIRED (Available ${formatDualPressure(availPsi, unitSystem)}, Cushion +${formatDualPressure(cushionPsi, unitSystem)})`,
        { font: "F2", fontSize: 9, lineHeight: 13 },
      );
    }

    if (equipment.firePumpRequired) {
      push(
        `Jockey Pump: ${equipment.jockeyFlowGpm.toFixed(1)} GPM (${gpmToLpm(equipment.jockeyFlowGpm).toFixed(1)} L/min) | Stop ${formatDualPressure(equipment.jockeyStopPsi, unitSystem)} / Start ${formatDualPressure(equipment.jockeyStartPsi, unitSystem)} | Fire Pump Start ${formatDualPressure(equipment.firePumpStartPsi, unitSystem)} | 1% Advisory: ${equipment.jockeyAdvisory1PctGpm.toFixed(1)} GPM`,
        { font: "F2", fontSize: 8.5, lineHeight: 13 },
      );
    } else {
      const staticPsi =
        input.supply.mode === "MUNICIPAL" && Number.isFinite(input.supply.staticPressurePsi)
          ? input.supply.staticPressurePsi
          : 0;
      push(
        `Jockey Pump: NO FIRE / JOCKEY PUMP REQUIRED (Static Municipal ${formatDualPressure(staticPsi, unitSystem)})`,
        { font: "F2", fontSize: 8.5, lineHeight: 13 },
      );
    }

    const tankM3 = roundTankVolumeM3(equipment.tankEffectiveVolumeGal);
    const tankGal = roundTankVolumeGal(equipment.tankEffectiveVolumeGal);
    const tankPrefix =
      input.supply.mode === "MUNICIPAL" && !equipment.firePumpRequired
        ? "Cistern Tank (Advisory Direct-Supply Reserve Reference)"
        : "Cistern Tank Effective Volume";
    push(
      `${tankPrefix}: ${tankM3.toLocaleString("en-US")} m3 (${tankGal.toLocaleString("en-US")} US Gal) [SI: ${formatValueForDisplay(equipment.tankEffectiveVolumeGal, "VOLUME_GAL", "SI")} | US: ${formatValueForDisplay(equipment.tankEffectiveVolumeGal, "VOLUME_GAL", "US")}] — ${demand.durationMinutes} min @ ${formatDualFlow(demand.tankDemandFlowGpm, unitSystem)}`,
      { font: "F2", fontSize: 8.5, lineHeight: 13 },
    );

    const riserRow = result.payload.pipeSchedule.find((r) => r.group === "RISER");
    const actualRiserNom = riserRow?.actualNominalIn ?? equipment.recommendedRiserNominalIn;
    const riserVelText = riserRow ? formatDualVelocity(riserRow.velocityFtPerSec, unitSystem) : "N/A";
    push(
      `Main Riser: ${actualRiserNom} in. (Recommended: ${equipment.recommendedRiserNominalIn} in., Feed Main: ${equipment.recommendedFeedMainNominalIn} in., Cross Main: ${equipment.recommendedCrossMainNominalIn} in.) | Riser Velocity: ${riserVelText}`,
      { font: "F2", fontSize: 8.5, lineHeight: 13 },
    );

    // Controlling Remote Area & System Demand
    addSectionTitle("3. CONTROLLING REMOTE AREA & SYSTEM DEMAND");
    push(
      `Hazard: ${input.hazardClass} | System: ${input.systemType.toUpperCase()} | K-Factor: ${input.kFactor} | Material: ${input.pipeMaterialId} | QR: ${input.isQuickResponse ? "Yes" : "No"} | Sloped >2:12: ${input.isSlopedCeilingOver2In12 ? "Yes" : "No"}`,
      { fontSize: 8.3, lineHeight: 12 },
    );
    push(
      `Base Area Ad0: ${formatValueForDisplay(remoteArea.baseAreaFt2, "AREA_FT2", unitSystem)} | Modifiers: Dry x${remoteArea.dryMultiplier.toFixed(2)}, Slope x${remoteArea.slopeMultiplier.toFixed(2)}, QR -${remoteArea.qrReductionPct.toFixed(1)}% | Final Area Ad: ${formatValueForDisplay(remoteArea.finalAreaFt2, "AREA_FT2", unitSystem)}`,
      { fontSize: 8.3, lineHeight: 12 },
    );
    push(
      `Density: ${formatValueForDisplay(remoteArea.designDensityGpmPerFt2, "DENSITY_GPM_FT2", unitSystem)} | Spacing S x L: ${formatDualLength(remoteArea.spacingAlongBranchFt, unitSystem)} x ${formatDualLength(remoteArea.spacingBetweenBranchesFt, unitSystem)} | Heads N=${remoteArea.totalOperatingHeadsN} (Nb=${remoteArea.headsPerBranchNb} across ${remoteArea.activeBranchLines} branches)`,
      { fontSize: 8.3, lineHeight: 12 },
    );
    push(
      `Most Remote Head: ${formatDualFlow(remoteArea.remoteHeadFlowGpm, unitSystem)} @ ${formatDualPressure(remoteArea.remoteHeadPressurePsi, unitSystem)} | Sprinkler Flow: ${formatDualFlow(demand.sprinklerFlowGpm, unitSystem)}`,
      { fontSize: 8.3, lineHeight: 12 },
    );
    push(
      `Hose Split: Inside ${formatDualFlow(demand.insideHoseGpm, unitSystem)} + Outside ${formatDualFlow(demand.outsideHoseGpm, unitSystem)} = Total ${formatDualFlow(demand.totalHoseGpm, unitSystem)} | Riser Base Demand: ${formatDualFlow(demand.riserBaseFlowGpm, unitSystem)} @ ${formatDualPressure(demand.systemDemandPressurePsi, unitSystem)} (Margin: ${formatDualPressure(demand.safetyMarginPsi, unitSystem)})`,
      { fontSize: 8.3, lineHeight: 12 },
    );

    if (
      input.frictionModel === "darcy-weisbach" ||
      input.includeVelocityPressure ||
      (remoteArea.sprinklerCurveMode && remoteArea.sprinklerCurveMode !== "STANDARD_SPRAY")
    ) {
      const frictionText =
        input.frictionModel === "darcy-weisbach"
          ? `Darcy-Weisbach (Colebrook-White) [Fluid: ${input.fluid?.presetId ?? "WATER_68F"} (${input.fluid?.fluidType ?? "WATER"}), Density: ${(input.fluid?.densityLbPerFt3 ?? 62.4).toFixed(1)} lb/ft3, Viscosity: ${(input.fluid?.dynamicViscosityCp ?? 1.0).toFixed(2)} cP, Antifreeze: ${(input.fluid?.antifreezeVolumeGal ?? 0).toFixed(1)} gal]`
          : "Hazen-Williams";
      const pvText = input.includeVelocityPressure
        ? "ACTIVE (NFPA 13 §28.2.3 Normal Pressure Pn = Pt - Pv)"
        : "IGNORED (Total Pressure Pt)";
      const curveText =
        remoteArea.sprinklerCurveMode && remoteArea.sprinklerCurveMode !== "STANDARD_SPRAY"
          ? ` | Sprinkler Curve Mode: ${remoteArea.sprinklerCurveMode}`
          : "";
      push(`Friction Model: ${frictionText}`, {
        font: "F2",
        fontSize: 8.1,
        lineHeight: 12,
      });
      push(`Velocity Pressure Pv: ${pvText}${curveText}`, {
        font: "F2",
        fontSize: 8.1,
        lineHeight: 12,
      });
    }
  }

  // Guardrail Flags & Assumptions
  addSectionTitle("4. GUARDRAIL FLAGS, ASSUMPTIONS & OVERRIDES DISCLOSURE");
  if (result.flags.length === 0) {
    push("Guardrail Flags: None (All Tier 1 code & velocity checks passed).", {
      fontSize: 8.2,
      lineHeight: 12,
    });
  } else {
    for (const flag of result.flags) {
      const colorRgb: [number, number, number] =
        flag.severity === "BLOCK"
          ? [0.72, 0.1, 0.1]
          : flag.severity === "WARN"
            ? [0.72, 0.35, 0.02]
            : [0.1, 0.3, 0.55];
      push(`[${flag.severity}] ${flag.code} — ${flag.title}: ${flag.message} (${flag.citation})`, {
        font: "F2",
        fontSize: 8.0,
        lineHeight: 11.5,
        colorRgb,
      });
      push(`Remediation: ${flag.remediation}`, { fontSize: 7.8, lineHeight: 11, indent: 10 });
    }
  }

  for (const assumption of result.assumptions) {
    const valStr = formatValueForDisplay(
      assumption.rawValueUS,
      assumption.unitCategory,
      unitSystem,
      assumption.textValue,
    );
    const isOverride = assumption.kind === "USER_OVERRIDE";
    push(`[${assumption.kind}] ${assumption.label}: ${valStr} — ${assumption.citationOrReason}`, {
      font: isOverride ? "F2" : "F1",
      fontSize: 7.9,
      lineHeight: 11.5,
      colorRgb: isOverride ? [0.7, 0.32, 0.02] : undefined,
    });
  }

  // Node-by-Node Hydraulic Table & Pipe Schedule
  if (result.payload !== null) {
    addSectionTitle("5. NODE-BY-NODE HYDRAULIC CALCULATION TABLE");
    pushRawLine(
      input.includeVelocityPressure
        ? "Step | Grp | From -> To | q_add | Q_cum | Nom (ID) | C | Lt | Pf | Pe | V | Pv | Pn | Pt_up -> Pt_dn"
        : "Step | Grp | From -> To | q_add | Q_cum | Nom (ID) | C | Lt | Pf | Pe | V | Pt_up -> Pt_dn",
      { font: "F2", fontSize: input.includeVelocityPressure ? 6.5 : 7.1, lineHeight: 11 },
    );

    for (const step of result.payload.hydraulicSteps) {
      const idStr =
        unitSystem === "SI" ? `${inToMm(step.actualIdIn).toFixed(1)}mm` : `${step.actualIdIn.toFixed(3)}in`;
      const lenStr =
        unitSystem === "SI"
          ? `${ftToM(step.totalLengthFt).toFixed(2)}m`
          : `${step.totalLengthFt.toFixed(1)}ft`;
      const velStr =
        unitSystem === "SI"
          ? `${ftToM(step.velocityFtPerSec).toFixed(2)}m/s`
          : `${step.velocityFtPerSec.toFixed(2)}fps`;

      const rowParts = [
        `${step.stepIndex}`,
        step.group.slice(0, 4),
        `${step.fromNodeId} -> ${step.toNodeId}`,
        formatStepFlow(step.flowAddedGpm, unitSystem),
        formatStepFlow(step.cumulativeFlowGpm, unitSystem),
        `${step.nominalIn}"(${idStr})`,
        `C=${step.cFactor}`,
        lenStr,
        formatStepPressure(step.segmentFrictionLossPsi, unitSystem),
        formatStepPressure(step.elevationLossPsi, unitSystem),
        `${velStr}[${step.velocityStatus}]`,
      ];
      if (input.includeVelocityPressure) {
        rowParts.push(`Pv=${formatStepPressure(step.velocityPressurePsi, unitSystem)}`);
        rowParts.push(`Pn=${formatStepPressure(step.upstreamNormalPressurePsi, unitSystem)}`);
      }
      rowParts.push(
        `${formatStepPressure(step.upstreamTotalPressurePsi, unitSystem)} -> ${formatStepPressure(step.downstreamTotalPressurePsi, unitSystem)}`,
      );
      const rowText = rowParts.join(" | ");

      pushRawLine(rowText, {
        fontSize: input.includeVelocityPressure ? 6.1 : 6.7,
        lineHeight: 10.5,
        colorRgb:
          step.velocityStatus === "WARN_32"
            ? [0.72, 0.1, 0.1]
            : step.velocityStatus === "WARN_20"
              ? [0.72, 0.35, 0.02]
              : undefined,
      });
    }

    addSectionTitle("6. PIPE SIZING SCHEDULE & VELOCITY AUDIT");
    pushRawLine(
      "Group | Segment | Recommended | Actual | Overridden | Design Flow | Velocity | Limit | Status",
      { font: "F2", fontSize: 7.4, lineHeight: 11.5 },
    );

    for (const row of result.payload.pipeSchedule) {
      const rowText = [
        row.group,
        row.segmentLabel,
        `${row.recommendedNominalIn}"`,
        `${row.actualNominalIn}"`,
        row.isOverridden ? "YES" : "NO",
        formatDualFlow(row.designFlowGpm, unitSystem),
        formatDualVelocity(row.velocityFtPerSec, unitSystem),
        formatDualVelocity(row.limitFtPerSec, unitSystem),
        row.status,
      ].join(" | ");
      pushRawLine(rowText, {
        fontSize: 7.0,
        lineHeight: 11,
        colorRgb: row.status !== "OK" ? [0.72, 0.35, 0.02] : undefined,
      });
    }

    // Tier 2 Report Sections (GM-30 .. GM-35)
    const { standpipeDemand, valveLosses, npshEvaluation, cisternDimensions, autoSizerSummary } =
      result.payload;

    if (standpipeDemand) {
      addSectionTitle("6A. COMBINED STANDPIPE DEMAND (NFPA 14 / RA 9514 §10.2.6.6)");
      push(
        `Class: ${standpipeDemand.standpipeClass} | Standpipes: ${standpipeDemand.standpipeCount} | Protection: ${standpipeDemand.fullySprinklered ? "Fully Sprinklered" : "Partially Sprinklered"} | Governing: ${standpipeDemand.governsOverSprinkler ? "STANDPIPE GOVERNS" : "SPRINKLER GOVERNS"}`,
        { font: "F2", fontSize: 8.3, lineHeight: 12 },
      );
      push(
        `Total Standpipe Flow: ${formatDualFlow(standpipeDemand.totalStandpipeFlowGpm, unitSystem)} | Top Outlet Residual: ${formatDualPressure(standpipeDemand.requiredTopOutletPressurePsi, unitSystem)} @ Elev ${formatDualLength(standpipeDemand.topOutletElevFt, unitSystem)}`,
        { fontSize: 8.1, lineHeight: 12 },
      );
      push(
        `Standpipe Static Loss: ${formatDualPressure(standpipeDemand.standpipeStaticLossPsi, unitSystem)} | Riser Friction Loss: ${formatDualPressure(standpipeDemand.standpipeFrictionLossPsi, unitSystem)} | Base Pressure Required: ${formatDualPressure(standpipeDemand.requiredBasePressurePsi, unitSystem)}`,
        { fontSize: 8.1, lineHeight: 12 },
      );
      push(
        `Combined Pump Demand: ${formatDualFlow(standpipeDemand.combinedPumpFlowGpm, unitSystem)} @ ${formatDualPressure(standpipeDemand.combinedDemandPressurePsi, unitSystem)} | Combined Duration: ${standpipeDemand.durationMinutes} min`,
        { font: "F2", fontSize: 8.1, lineHeight: 12 },
      );
    }

    if (valveLosses && (valveLosses.source === "VALVE_CURVE" || valveLosses.items.length > 0)) {
      addSectionTitle("6B. MANUFACTURER VALVE & BACKFLOW CURVE BREAKDOWN");
      push(
        `Valve Loss Source: ${valveLosses.source} | Total Valve & Backflow Loss: ${formatDualPressure(valveLosses.totalValveLossPsi, unitSystem)}`,
        { font: "F2", fontSize: 8.3, lineHeight: 12 },
      );
      pushRawLine("Location | Valve ID | Assembly | Nom Size | Flow | Loss", {
        font: "F2",
        fontSize: 7.3,
        lineHeight: 11,
      });
      for (const item of valveLosses.items) {
        pushRawLine(
          `${item.location} | ${item.valveId} | ${item.label} | ${item.nominalIn}" | ${formatDualFlow(item.flowGpm, unitSystem)} | ${formatDualPressure(item.lossPsi, unitSystem)}`,
          { fontSize: 7.0, lineHeight: 11 },
        );
      }
    }

    if (npshEvaluation || cisternDimensions) {
      addSectionTitle("6C. PUMP SUCTION NPSHa vs. NPSHr & NFPA 22 CISTERN DIMENSIONS");
      if (npshEvaluation) {
        push(
          `NPSHa vs. NPSHr (@ 150% Rated Flow): NPSHa ${formatDualLength(npshEvaluation.npshAvailableFt, unitSystem)} vs. NPSHr ${formatDualLength(npshEvaluation.npshRequiredFt, unitSystem)} | Margin: ${formatDualLength(npshEvaluation.npshMarginFt, unitSystem)} | Cavitation Risk: ${npshEvaluation.cavitationRisk ? "YES (WARN)" : "NO (OK)"}`,
          {
            font: "F2",
            fontSize: 8.2,
            lineHeight: 12,
            colorRgb: npshEvaluation.cavitationRisk ? [0.72, 0.35, 0.02] : undefined,
          },
        );
        push(
          `Suction Static Head: ${formatDualLength(npshEvaluation.staticHeadFt, unitSystem)} | Suction Friction Loss: ${formatDualLength(npshEvaluation.suctionFrictionLossFt, unitSystem)}`,
          { fontSize: 8.0, lineHeight: 11.5, indent: 8 },
        );
      }
      if (cisternDimensions) {
        push(
          `NFPA 22 Cistern L x W x H (Effective): ${formatDualLength(cisternDimensions.lengthFt, unitSystem)} x ${formatDualLength(cisternDimensions.widthFt, unitSystem)} x ${formatDualLength(cisternDimensions.effectiveDepthFt, unitSystem)} | Total Interior Height: ${formatDualLength(cisternDimensions.totalDepthFt, unitSystem)} | Aspect Ratio: ${cisternDimensions.aspectRatio.toFixed(2)}:1`,
          { font: "F2", fontSize: 8.2, lineHeight: 12 },
        );
        push(
          `Freeboard: ${formatDualLength(cisternDimensions.freeboardFt, unitSystem)} | Dead Zone: ${formatDualLength(cisternDimensions.deadZoneFt, unitSystem)} | Vortex Plate Min Width: ${cisternDimensions.vortexPlateMinWidthIn.toFixed(1)} in. (${inToMm(cisternDimensions.vortexPlateMinWidthIn).toFixed(0)} mm)`,
          { fontSize: 8.0, lineHeight: 11.5, indent: 8 },
        );
        push(
          `Cistern Volumes: Effective ${Math.round(cisternDimensions.effectiveVolumeGal).toLocaleString("en-US")} US Gal (${galToM3(cisternDimensions.effectiveVolumeGal).toFixed(1)} m3) | Gross ${Math.round(cisternDimensions.grossVolumeGal).toLocaleString("en-US")} US Gal (${galToM3(cisternDimensions.grossVolumeGal).toFixed(1)} m3)`,
          { fontSize: 8.0, lineHeight: 11.5, indent: 8 },
        );
      }
    }

    if (autoSizerSummary) {
      addSectionTitle("6D. ITERATIVE PIPE AUTO-SIZER SUMMARY");
      push(
        `Auto-Sizer: ${autoSizerSummary.enabled ? "ENABLED" : "DISABLED"} | Iterations: ${autoSizerSummary.iterations} | Convergence: ${autoSizerSummary.converged ? "CONVERGED" : "NOT CONVERGED"} | Resized Edges: ${autoSizerSummary.resizedEdges.length}`,
        { font: "F2", fontSize: 8.3, lineHeight: 12 },
      );
      if (autoSizerSummary.resizedEdges.length > 0) {
        pushRawLine("Edge ID | Group | From -> To Size | Velocity", {
          font: "F2",
          fontSize: 7.3,
          lineHeight: 11,
        });
        for (const edge of autoSizerSummary.resizedEdges) {
          pushRawLine(
            `${edge.edgeId} | ${edge.group} | ${edge.fromNominalIn}" -> ${edge.toNominalIn}" | ${formatDualVelocity(edge.velocityFtPerSec, unitSystem)}`,
            { fontSize: 7.0, lineHeight: 11 },
          );
        }
      } else {
        push("Resized Edges: None (all unlocked segments already satisfied velocity limits).", {
          fontSize: 8.0,
          lineHeight: 11.5,
          indent: 8,
        });
      }
    }

    // Tier 2->3 payload-dependent sections end here
  }

  // Tier 3 Report Sections (GM-37 .. GM-42)
  const sprinklerRecommendation = result.payload?.sprinklerRecommendation ?? recommendSprinkler(input);
  addSectionTitle("6E. SPRINKLER RECOMMENDER MATRIX (NFPA 13 TABLE 7.2.4.1)");
  const tempC = Math.round(((sprinklerRecommendation.temperatureRatingF - 32) * 5) / 9);
  push(
    `Recommended: ${sprinklerRecommendation.recommendedType} | K-${sprinklerRecommendation.recommendedKFactor} | Temp Rating: ${sprinklerRecommendation.temperatureRatingF}°F / ${tempC}°C (${sprinklerRecommendation.temperatureClass ?? "ORDINARY"}) | Orientation: ${sprinklerRecommendation.orientation}${sprinklerRecommendation.tier4Advisory ? " | [Tier 4 Advisory]" : ""}`,
    { font: "F2", fontSize: 8.2, lineHeight: 12 },
  );
  if (sprinklerRecommendation.rationale) {
    push(`Rationale: ${sprinklerRecommendation.rationale}`, {
      fontSize: 7.9,
      lineHeight: 11.5,
    });
  }

  const spatialViolations = result.payload?.spatialViolations;
  const reducerCallouts = result.payload?.reducerCallouts;
  const autoDetectedFittings = result.payload?.autoDetectedFittings;
  const canvasEquipmentSummary = result.payload?.canvasEquipmentSummary;

  const hasTier3LayoutData =
    input.network.kind === "graph" ||
    (reducerCallouts !== undefined && reducerCallouts.length > 0) ||
    (autoDetectedFittings !== undefined && autoDetectedFittings.length > 0) ||
    canvasEquipmentSummary !== undefined;

  if (hasTier3LayoutData) {
    addSectionTitle("6F. 2.5D SPATIAL LAYOUT, VERTICAL RISERS/DROPS, REDUCERS & EQUIPMENT NODES");
    if (input.network.kind === "graph") {
      push(
        `Graph Topology: ${input.network.nodes.length} nodes | ${input.network.edges.length} edges | Room Boundaries: ${input.network.boundaries?.length ?? 0}`,
        { font: "F2", fontSize: 8.1, lineHeight: 11.5 },
      );
    }

    if (canvasEquipmentSummary) {
      push(
        `Standpipe Outlets: ${canvasEquipmentSummary.standpipeOutletIds.join(", ") || "None"} | Pump Room Nodes: ${canvasEquipmentSummary.pumpRoomNodeIds.join(", ") || "None"} | Cistern Nodes: ${canvasEquipmentSummary.cisternNodeIds.join(", ") || "None"}`,
        { font: "F2", fontSize: 8.0, lineHeight: 11.5 },
      );
      push(`3D Riser/Drop Segments: ${canvasEquipmentSummary.riserDropEdges.length}`, {
        fontSize: 8.0,
        lineHeight: 11.5,
      });
      for (const rd of canvasEquipmentSummary.riserDropEdges) {
        pushRawLine(
          `  ${rd.edgeId}: ${rd.fromNodeId} -> ${rd.toNodeId} | dZ=${formatDualLength(rd.deltaZFt, unitSystem)} | L3D=${formatDualLength(rd.length3DFt, unitSystem)}`,
          { fontSize: 7.0, lineHeight: 11 },
        );
      }
    }

    if (reducerCallouts && reducerCallouts.length > 0) {
      push(`Detected Reducers (${reducerCallouts.length}):`, {
        font: "F2",
        fontSize: 8.0,
        lineHeight: 11.5,
      });
      for (const rc of reducerCallouts) {
        pushRawLine(`  ${rc.nodeId} (${rc.fromEdgeId} -> ${rc.toEdgeId}): ${rc.label} [${rc.kind}]`, {
          fontSize: 7.0,
          lineHeight: 11,
        });
      }
    }

    if (autoDetectedFittings && autoDetectedFittings.length > 0) {
      const nonEmpty = autoDetectedFittings.filter((d) => d.fittings.length > 0);
      if (nonEmpty.length > 0) {
        push(`Auto-Detected Node Fittings (${nonEmpty.length} edge(s)):`, {
          font: "F2",
          fontSize: 8.0,
          lineHeight: 11.5,
        });
        for (const det of nonEmpty) {
          const fitSummary = det.fittings.map((f) => `${f.type} x${f.count}`).join(", ");
          const angleStr = det.angleDeg !== undefined ? ` @ ${det.angleDeg.toFixed(1)} deg` : "";
          pushRawLine(`  ${det.edgeId}${angleStr}: ${fitSummary}`, {
            fontSize: 7.0,
            lineHeight: 11,
          });
        }
      }
    }
  }

  if (spatialViolations && spatialViolations.length > 0) {
    addSectionTitle("6G. REAL-TIME SPATIAL RED-FLAG AUDIT");
    push(`Spatial Red Flags: ${spatialViolations.length} violation(s) flagged.`, {
      font: "F2",
      fontSize: 8.2,
      lineHeight: 12,
      colorRgb: [0.72, 0.35, 0.02],
    });
    for (const v of spatialViolations) {
      push(`[${v.ruleCode}] ${v.elementId}: ${v.message}${v.citation ? ` (${v.citation})` : ""}`, {
        fontSize: 7.8,
        lineHeight: 11,
        indent: 8,
        colorRgb: [0.72, 0.35, 0.02],
      });
    }
  }

  const griddedSummary = result.payload?.griddedSolverSummary;
  if (griddedSummary) {
    addSectionTitle("6H. GRIDDED NODAL MATRIX & BRANCH PEAKING SUMMARY");
    push(
      `Newton-Raphson Status: ${griddedSummary.converged ? "CONVERGED" : "UNCONVERGED"} in ${griddedSummary.iterations} iteration(s) | Loops: ${griddedSummary.loopCount} | Max |dQ|: ${griddedSummary.maxNodeFlowResidualGpm.toExponential(2)} gpm | Max |dhf|: ${griddedSummary.maxLoopHeadErrorPsi.toExponential(2)} psi`,
      { font: "F2", fontSize: 8.0, lineHeight: 11.5 },
    );
    push(
      `Branch Peaking (NFPA 13 §28.2.4.4): ${griddedSummary.peakingVerified ? "VERIFIED" : "PENDING"} (offset ${griddedSummary.peakShiftOffsetHead}, peak ${formatDualPressure(griddedSummary.peakDemandPressurePsi, unitSystem)}) | Cost-Optimized: ${griddedSummary.costOptimized ? "YES" : "NO"}`,
      { fontSize: 8.0, lineHeight: 11.5 },
    );
  }

  const storageDemand = result.payload?.storageDemand;
  const multiPumpSummary = result.payload?.multiPumpSummary;
  const driverSizing = result.payload?.driverSizing;
  const churnReliefSummary = result.payload?.churnReliefSummary;
  const prvZones = result.payload?.prvZoneSchedule;
  if (
    storageDemand ||
    multiPumpSummary ||
    driverSizing ||
    churnReliefSummary ||
    (prvZones && prvZones.length > 0)
  ) {
    addSectionTitle("6I. HIGH-PILED STORAGE, MULTI-PUMP, CHURN & HIGH-RISE PRV SUMMARY");
    if (storageDemand) {
      push(
        `Storage (${storageDemand.protectionMode}, ${storageDemand.commodityClass}, ${storageDemand.arrangement}): Height=${formatDualLength(storageDemand.storageHeightFt, unitSystem)}, Ceiling=${formatDualLength(storageDemand.ceilingHeightFt, unitSystem)}, N=${storageDemand.operatingHeadsN} heads @ min ${formatDualPressure(storageDemand.minOperatingPressurePsi, unitSystem)}, K=${storageDemand.recommendedKFactor}, Hose=${formatDualFlow(storageDemand.hoseAllowanceGpm, unitSystem)}, ${storageDemand.durationMinutes} min (${storageDemand.citation})`,
        { fontSize: 8.0, lineHeight: 11.5 },
      );
    }
    if (multiPumpSummary) {
      push(
        `Parallel Pumps: ${multiPumpSummary.dutyPumpCount} duty + ${multiPumpSummary.standbyPumpCount} standby @ ${formatDualFlow(multiPumpSummary.perPumpRatedFlowGpm, unitSystem)} each (Total ${formatDualFlow(multiPumpSummary.totalRatedFlowGpm, unitSystem)} @ ${formatDualPressure(multiPumpSummary.ratedNetPressurePsi, unitSystem)}, Suc ${multiPumpSummary.minSuctionPipePerPumpIn} in / Disch ${multiPumpSummary.minDischargePipePerPumpIn} in)`,
        { fontSize: 8.0, lineHeight: 11.5 },
      );
    }
    if (driverSizing) {
      push(
        `Driver Sizing (${driverSizing.driverType}): ${driverSizing.brakeHorsepowerPerPump.toFixed(1)} BHP/pump (${driverSizing.citation})`,
        { fontSize: 8.0, lineHeight: 11.5 },
      );
    }
    if (churnReliefSummary) {
      push(
        `Churn & Relief: Churn ${formatDualPressure(churnReliefSummary.churnTotalDischargePsi, unitSystem)} | Circ Relief=${formatDualFlow(churnReliefSummary.thermalCirculationReliefGpm, unitSystem)} | Main Relief=${churnReliefSummary.reliefValveRequired ? `${churnReliefSummary.reliefValveNominalIn ?? "2"} in REQUIRED` : "Not required"}`,
        { fontSize: 8.0, lineHeight: 11.5 },
      );
    }
    if (prvZones && prvZones.length > 0) {
      for (const z of prvZones) {
        pushRawLine(
          `  PRV ${z.label}: Elev ${formatDualLength(z.minElevFt, unitSystem)}..${formatDualLength(z.maxElevFt, unitSystem)} | Base ${formatDualPressure(z.staticPressureAtBasePsi, unitSystem)} | PRV=${z.prvRequired ? `${z.prvSetOutletPsi.toFixed(0)} psi` : "None"}`,
          { fontSize: 7.2, lineHeight: 11 },
        );
      }
    }
  }

  const boqSummary = result.payload?.boqSummary;
  const hangerSchedule = result.payload?.hangerSeismicSchedule;
  const permitStatus = result.payload?.permitSubmittalStatus;
  if (boqSummary || hangerSchedule || permitStatus) {
    addSectionTitle("6J. MATERIAL TAKE-OFF (BOQ), HANGER/SEISMIC & PERMIT STATUS");
    if (boqSummary) {
      push(
        `BOQ Summary: ${boqSummary.totalSprinklerHeads} sprinkler head(s) | Total Pipe: ${formatDualLength(boqSummary.totalPipeLengthFt, unitSystem)} | Cost Index: ${boqSummary.totalEstimatedCostIndex.toFixed(1)}`,
        { font: "F2", fontSize: 8.0, lineHeight: 11.5 },
      );
    }
    if (hangerSchedule) {
      push(
        `Hangers & Seismic (Cp=${hangerSchedule.seismicFactorCp.toFixed(2)}): ${hangerSchedule.totalHangers} hangers | Water-Filled Wt=${hangerSchedule.totalWaterFilledWeightLb.toFixed(1)} lb | Lateral Fpw=${hangerSchedule.totalSeismicLateralLoadLb.toFixed(1)} lb`,
        { fontSize: 8.0, lineHeight: 11.5 },
      );
    }
    if (permitStatus) {
      push(
        `Permit Gate (${permitStatus.eligible ? "ELIGIBLE" : "PRELIMINARY ONLY"}): ${permitStatus.positioningBanner}`,
        {
          font: "F2",
          fontSize: 8.0,
          lineHeight: 11.5,
          colorRgb: permitStatus.eligible ? [0.02, 0.45, 0.25] : [0.68, 0.12, 0.12],
        },
      );
    }
  }

  // Authoritative Code Citations
  addSectionTitle("7. AUTHORITATIVE CODE CITATIONS & PINNED STANDARDS");
  push("Pinned Standards Editions: NFPA 13 (2022) | NFPA 20 (2022) | NFPA 22 (2023) | RA 9514 RIRR (2019)", {
    font: "F2",
    fontSize: 8.2,
    lineHeight: 12,
  });
  for (const cite of result.citationsUsed) {
    const verifyTag = cite.verified ? "VERIFIED" : "UNVERIFIED_BFP_CHECK";
    push(`${cite.standard} ${cite.clause} [${verifyTag}]: ${cite.description}`, {
      fontSize: 7.9,
      lineHeight: 11.5,
    });
  }

  return lines;
}

function paginateLines(lines: PdfTextLine[]): PdfTextLine[][] {
  const pages: PdfTextLine[][] = [];
  let currentPage: PdfTextLine[] = [];
  let y = CONTENT_TOP_Y;

  for (const line of lines) {
    if (y - line.lineHeight < CONTENT_BOTTOM_Y && currentPage.length > 0) {
      pages.push(currentPage);
      currentPage = [];
      y = CONTENT_TOP_Y;
    }
    currentPage.push(line);
    y -= line.lineHeight;
  }

  if (currentPage.length > 0 || pages.length === 0) {
    pages.push(currentPage);
  }
  return pages;
}

function buildPageContentStream(
  pageLines: PdfTextLine[],
  pageNumber: number,
  totalPages: number,
  result: AFSSResult,
  showWatermark: boolean,
): string {
  const ops: string[] = [];

  const isPermitGrade = result.positioningBanner === "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT";

  // Top Header Banner
  ops.push("q");
  ops.push(isPermitGrade ? "0.93 0.99 0.95 rg" : "0.97 0.94 0.94 rg");
  ops.push(`${MARGIN_LEFT} 752 ${USABLE_WIDTH} 22 re f`);
  ops.push(isPermitGrade ? "0.02 0.47 0.34 RG 0.8 w" : "0.72 0.12 0.12 RG 0.8 w");
  ops.push(`${MARGIN_LEFT} 752 ${USABLE_WIDTH} 22 re S`);
  ops.push("BT");
  ops.push("/F2 9 Tf");
  ops.push(isPermitGrade ? "0.02 0.47 0.34 rg" : "0.68 0.10 0.10 rg");
  ops.push(`1 0 0 1 ${MARGIN_LEFT + 8} 760 Tm`);
  ops.push(`${encodePdfLiteral(result.positioningBanner)} Tj`);
  ops.push("ET");
  ops.push("Q");

  // Diagonal Watermark when WARN or Override active
  if (showWatermark) {
    ops.push("q");
    ops.push("BT");
    ops.push("/F2 19 Tf");
    ops.push("0.92 0.68 0.42 rg");
    ops.push("0.766 0.643 -0.643 0.766 115 245 Tm");
    ops.push(`${encodePdfLiteral("WARNING: OVERRIDES / HEURISTICS ACTIVE")} Tj`);
    ops.push("ET");
    ops.push("Q");
  }

  // Body Text Lines
  let y = CONTENT_TOP_Y;
  for (const line of pageLines) {
    if (line.isRuleAbove) {
      ops.push("q");
      ops.push("0.75 0.80 0.86 RG 0.6 w");
      ops.push(`${MARGIN_LEFT} ${y + 11} m ${PAGE_WIDTH - MARGIN_RIGHT} ${y + 11} l S`);
      ops.push("Q");
    }

    if (line.text.length > 0) {
      const [r, g, b] = line.colorRgb ?? [0.1, 0.12, 0.15];
      const x = MARGIN_LEFT + (line.indent ?? 0);
      ops.push("BT");
      ops.push(`/${line.font} ${line.fontSize.toFixed(1)} Tf`);
      ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
      ops.push(`1 0 0 1 ${x} ${y} Tm`);
      ops.push(`${encodePdfLiteral(line.text)} Tj`);
      ops.push("ET");
    }

    y -= line.lineHeight;
  }

  // Bottom Footer Disclaimer
  ops.push("q");
  ops.push("0.75 0.80 0.86 RG 0.6 w");
  ops.push(`${MARGIN_LEFT} 42 m ${PAGE_WIDTH - MARGIN_RIGHT} 42 l S`);
  ops.push("BT");
  ops.push("/F1 7.2 Tf");
  ops.push("0.35 0.38 0.42 rg");
  ops.push(`1 0 0 1 ${MARGIN_LEFT} 30 Tm`);
  const footerText = `${result.positioningBanner} | Page ${pageNumber} of ${totalPages} | Engine v${result.engineVersion} | Hash ${result.inputHash}`;
  ops.push(`${encodePdfLiteral(footerText)} Tj`);
  ops.push("ET");
  ops.push("Q");

  return `${ops.join("\n")}\n`;
}

function assemblePdfDocument(pageStreams: string[]): Uint8Array {
  // Object layout:
  // 1: Catalog
  // 2: Pages
  // 3: Font /F1 (Helvetica)
  // 4: Font /F2 (Helvetica-Bold)
  // 5..4+2*N: Page object + Contents stream object for each page
  const pageCount = pageStreams.length;
  const pageObjIds: number[] = [];
  const objects: Array<{ id: number; body: string }> = [];

  for (let i = 0; i < pageCount; i++) {
    pageObjIds.push(5 + i * 2);
  }

  objects.push({
    id: 1,
    body: "<< /Type /Catalog /Pages 2 0 R >>",
  });
  objects.push({
    id: 2,
    body: `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>`,
  });
  objects.push({
    id: 3,
    body: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  });
  objects.push({
    id: 4,
    body: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  });

  for (let i = 0; i < pageCount; i++) {
    const pageId = 5 + i * 2;
    const contentId = pageId + 1;
    const stream = pageStreams[i];
    const streamByteLen = encodeWinAnsiBytes(stream).length;

    objects.push({
      id: pageId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
    });
    objects.push({
      id: contentId,
      body: `<< /Length ${streamByteLen} >>\nstream\n${stream}endstream`,
    });
  }

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteOffset = 0;

  const appendText = (text: string) => {
    const encoded = encodeWinAnsiBytes(text);
    chunks.push(encoded);
    byteOffset += encoded.length;
  };

  appendText("%PDF-1.4\n");

  for (const obj of objects) {
    offsets[obj.id] = byteOffset;
    appendText(`${obj.id} 0 obj\n${obj.body}\nendobj\n`);
  }

  const xrefOffset = byteOffset;
  const totalObjects = objects.length + 1;
  appendText(`xref\n0 ${totalObjects}\n`);
  appendText("0000000000 65535 f \n");
  for (let id = 1; id <= objects.length; id++) {
    const offStr = String(offsets[id]).padStart(10, "0");
    appendText(`${offStr} 00000 n \n`);
  }
  appendText(`trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const output = new Uint8Array(totalLength);
  let cursor = 0;
  for (const c of chunks) {
    output.set(c, cursor);
    cursor += c.length;
  }
  return output;
}

/**
 * Deterministically builds an uncompressed PDF 1.4 engineering calculation report
 * using standard Type1 Helvetica fonts with zero network dependencies.
 */
export async function buildPdfReportBytes(
  input: ProjectInput,
  result: AFSSResult,
  unitSystem: UnitSystem,
): Promise<Uint8Array> {
  const lines = buildReportLines(input, result, unitSystem);
  const pages = paginateLines(lines);
  const isPermitUnlocked =
    result.positioningBanner === "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT" &&
    result.status === "OK";
  const showWatermark = !isPermitUnlocked && hasActiveOverridesOrWarnings(result);
  const pageStreams = pages.map((pageLines, idx) =>
    buildPageContentStream(pageLines, idx + 1, pages.length, result, showWatermark),
  );
  return assemblePdfDocument(pageStreams);
}

function toSafePdfFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "cthugha-afss-report"}.pdf`;
}

/**
 * Generates the deterministic PDF 1.4 calculation report and triggers a browser file download.
 */
export async function generateAndDownloadPdfReport(
  input: ProjectInput,
  result: AFSSResult,
  unitSystem: UnitSystem,
): Promise<void> {
  const bytes = await buildPdfReportBytes(input, result, unitSystem);
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return;
  }

  const pdfBufferCopy = new Uint8Array(bytes);
  const blob = new Blob([pdfBufferCopy], { type: "application/pdf" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = toSafePdfFilename(input.projectMeta.title);
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
}

export interface PdfReportDocumentProps {
  input: ProjectInput;
  result: AFSSResult;
  unitSystem: UnitSystem;
}

export function PdfReportDocument({ input, result, unitSystem }: PdfReportDocumentProps) {
  return (
    <section data-testid="pdf-report-summary" aria-label="PDF Calculation Report Summary">
      <p>{result.positioningBanner}</p>
      <p>
        Project: {input.projectMeta.title} | Prepared by / PRC License No.:{" "}
        {input.projectMeta.preparedByPme || "Not Specified"} (
        {input.projectMeta.prcLicenseNo || "Not Specified"})
      </p>
      <p>
        Units: {unitSystem} | Engine v{result.engineVersion} | InputHash: {result.inputHash}
      </p>
    </section>
  );
}
