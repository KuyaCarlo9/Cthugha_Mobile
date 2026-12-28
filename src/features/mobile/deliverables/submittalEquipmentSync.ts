import type {
  AFSSResult,
  EquipmentScheduleRow,
  PricedBoqResult,
  ProjectInput,
} from "../../../schema/afss.schema";
import type { PricedBoqLine } from "../../../schema/v5Submittal.schema";

export interface CanvasComponentCounts {
  pumpRooms: number;
  cisterns: number;
  standpipes: number;
  fdcSiamese: number;
  fcvAssemblies: number;
  testDrains: number;
}

export interface SyncedTakeoffExtra {
  code: string;
  label: string;
  detail: string;
  count: number;
  unit: string;
}

const DEFAULT_FDC_SIAMESE_PHP = 22000;
const DEFAULT_FCV_TRIM_PHP = 28500;
const DEFAULT_ITV_01_PHP = 8500;
const DEFAULT_FHC_CABINET_PHP = 19500;

function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

function appendRemarkOnce(existing: string, addition: string): string {
  if (existing.includes(addition)) {
    return existing;
  }
  return existing.trim().length > 0 ? `${existing}; ${addition}` : addition;
}

/**
 * Counts fire protection equipment placed on the canvas graph and equipment marker overlay.
 */
export function countCanvasComponents(input: ProjectInput): CanvasComponentCounts {
  let pumpRooms = 0;
  let cisterns = 0;
  let standpipes = 0;
  let fdcSiamese = 0;
  let fcvAssemblies = 0;
  let testDrains = 0;

  if (input.network.kind === "graph") {
    for (const node of input.network.nodes) {
      if (node.kind === "PUMP_ROOM") pumpRooms++;
      else if (node.kind === "CISTERN") cisterns++;
      else if (node.kind === "STANDPIPE_OUTLET") standpipes++;
    }
  }

  for (const marker of input.submittalPackage?.canvasEquipment ?? []) {
    if (marker.kind === "FDC_SIAMESE") fdcSiamese++;
    else if (marker.kind === "FCV_ASSEMBLY") fcvAssemblies++;
    else if (marker.kind === "TEST_DRAIN") testDrains++;
  }

  return { pumpRooms, cisterns, standpipes, fdcSiamese, fcvAssemblies, testDrains };
}

/**
 * Returns a pure Equipment Schedule synced 1-to-1 with placed canvas components
 * without mutating the L0 solver result.
 */
export function getSyncedEquipmentSchedule(input: ProjectInput, result: AFSSResult): EquipmentScheduleRow[] {
  const baseRows = result.payload?.equipmentSchedule ?? [];
  const rows: EquipmentScheduleRow[] = baseRows.map((row) => ({ ...row }));
  const counts = countCanvasComponents(input);

  const byCode = new Map<string, number>();
  rows.forEach((row, idx) => byCode.set(row.itemCode, idx));

  if (counts.pumpRooms > 0) {
    const idx = byCode.get("EQ-PUMP-01");
    if (idx !== undefined) {
      rows[idx] = {
        ...rows[idx],
        remarks: appendRemarkOnce(
          rows[idx].remarks,
          `${counts.pumpRooms} pump room${counts.pumpRooms === 1 ? "" : "s"} placed on canvas`,
        ),
      };
    }
  }

  if (counts.cisterns > 0) {
    const idx = byCode.get("EQ-TANK-01");
    if (idx !== undefined) {
      rows[idx] = {
        ...rows[idx],
        remarks: appendRemarkOnce(
          rows[idx].remarks,
          `${counts.cisterns} cistern${counts.cisterns === 1 ? "" : "s"} placed on canvas`,
        ),
      };
    }
  }

  if (counts.fdcSiamese > 0) {
    const idx = byCode.get("EQ-FDC-01");
    const safeQty = Math.max(0, counts.fdcSiamese);
    if (idx !== undefined) {
      rows[idx] = {
        ...rows[idx],
        quantity: safeQty,
        remarks: appendRemarkOnce(
          rows[idx].remarks,
          `Synced w/ ${safeQty} canvas FDC marker${safeQty === 1 ? "" : "s"}`,
        ),
      };
    } else {
      rows.push({
        itemCode: "EQ-FDC-01",
        category: "FDC",
        description: "Fire Department Connection (2-Way Siamese)",
        specification: `2 x 2-1/2" NST female inlets x 4" outlet w/ check valve & caps`,
        quantity: safeQty,
        unit: "set",
        remarks: `Synced w/ ${safeQty} canvas FDC marker${safeQty === 1 ? "" : "s"}`,
      });
    }
  }

  if (counts.fcvAssemblies > 0 && !byCode.has("EQ-FCV-TRIM")) {
    rows.push({
      itemCode: "EQ-FCV-TRIM",
      category: "VALVE",
      description: "Floor Control Valve Assembly (OS&Y, Check, Flow Sw, Gauge)",
      specification: "UL/FM supervisory OS&Y gate, check valve, vane flow switch & pressure gauge",
      quantity: counts.fcvAssemblies,
      unit: "set",
      remarks: "Synced from canvas floor control valve markers",
    });
  }

  if (counts.testDrains > 0 && !byCode.has("EQ-ITV-01")) {
    rows.push({
      itemCode: "EQ-ITV-01",
      category: "VALVE",
      description: "Inspector's Test & Drain Valve Assembly",
      specification: `1" K-5.6 test orifice w/ sight glass & drain connection per NFPA 13`,
      quantity: counts.testDrains,
      unit: "set",
      remarks: "Synced from canvas test & drain markers",
    });
  }

  if (counts.standpipes > 0 && !byCode.has("EQ-FHC-01")) {
    rows.push({
      itemCode: "EQ-FHC-01",
      category: "STANDPIPE",
      description: `Fire Hose Cabinet (FHC) w/ 2-1/2" & 1-1/2" Valve`,
      specification: "Recessed/surface steel cabinet w/ hose valve, nozzle & rack (RA 9514)",
      quantity: counts.standpipes,
      unit: "set",
      remarks: "Synced from canvas FHC / standpipe outlets",
    });
  }

  return rows;
}

/**
 * Returns a pure Priced BOQ synced with placed canvas components, honoring
 * `submittalPackage.unitPriceOverrides` and PHP/USD conversion rate.
 */
export function getSyncedPricedBoq(input: ProjectInput, result: AFSSResult): PricedBoqResult | undefined {
  const pricedBoq = result.payload?.pricedBoq;
  if (!pricedBoq) {
    return undefined;
  }

  const counts = countCanvasComponents(input);
  const overrides = input.submittalPackage?.unitPriceOverrides ?? {};
  const lines: PricedBoqLine[] = pricedBoq.lines.map((line) => ({ ...line }));
  let changed = false;

  const resolveUnitPrice = (
    itemCode: string,
    phpDefault: number,
  ): { unitPrice: number; isOverridden: boolean } => {
    const override = overrides[itemCode];
    if (typeof override === "number" && Number.isFinite(override) && override >= 0) {
      return { unitPrice: round2(override), isOverridden: true };
    }
    const converted = pricedBoq.currency === "USD" ? phpDefault * pricedBoq.usdPerPhpRate : phpDefault;
    return { unitPrice: round2(converted), isOverridden: false };
  };

  if (counts.fdcSiamese > 0) {
    const safeQty = Math.max(0, counts.fdcSiamese);
    const fdcIdx = lines.findIndex((line) => line.itemCode === "EQ_FDC");
    if (fdcIdx !== -1) {
      if (lines[fdcIdx].quantity !== safeQty) {
        const currentLine = lines[fdcIdx];
        lines[fdcIdx] = {
          ...currentLine,
          quantity: safeQty,
          amount: round2(safeQty * currentLine.unitPrice),
        };
        changed = true;
      }
    } else {
      const { unitPrice, isOverridden } = resolveUnitPrice("EQ_FDC", DEFAULT_FDC_SIAMESE_PHP);
      lines.push({
        itemCode: "EQ_FDC",
        category: "EQUIPMENT",
        description: "Fire Department Connection (2-Way Siamese)",
        specification: `2 x 2-1/2" NST x 4" check valve assembly`,
        quantity: safeQty,
        unit: "set",
        unitPrice,
        amount: round2(safeQty * unitPrice),
        isOverridden,
      });
      changed = true;
    }
  }

  const ensureLine = (
    itemCode: string,
    category: string,
    description: string,
    specification: string,
    quantity: number,
    unit: string,
    phpDefault: number,
  ): void => {
    if (quantity <= 0 || lines.some((line) => line.itemCode === itemCode)) {
      return;
    }
    const { unitPrice, isOverridden } = resolveUnitPrice(itemCode, phpDefault);
    lines.push({
      itemCode,
      category,
      description,
      specification,
      quantity,
      unit,
      unitPrice,
      amount: round2(quantity * unitPrice),
      isOverridden,
    });
    changed = true;
  };

  ensureLine(
    "EQ_FCV_TRIM",
    "VALVE",
    "Floor Control Valve Assembly (OS&Y, Check, Flow Sw, Gauge)",
    "UL/FM supervisory OS&Y gate, check valve, vane flow switch & gauge",
    counts.fcvAssemblies,
    "set",
    DEFAULT_FCV_TRIM_PHP,
  );
  ensureLine(
    "EQ_ITV_01",
    "VALVE",
    "Inspector's Test & Drain Valve Assembly",
    `1" K-5.6 test orifice w/ sight glass & drain connection`,
    counts.testDrains,
    "set",
    DEFAULT_ITV_01_PHP,
  );
  ensureLine(
    "EQ_FHC_CABINET",
    "EQUIPMENT",
    `Fire Hose Cabinet (FHC) w/ 2-1/2" & 1-1/2" Valve`,
    "Recessed/surface cabinet w/ hose valve, nozzle & rack",
    counts.standpipes,
    "set",
    DEFAULT_FHC_CABINET_PHP,
  );

  if (!changed) {
    return {
      ...pricedBoq,
      lines,
    };
  }

  const materialSubtotal = round2(lines.reduce((sum, line) => sum + line.amount, 0));
  const laborRatio =
    pricedBoq.materialSubtotal > 0 ? pricedBoq.laborMobilizationAmount / pricedBoq.materialSubtotal : 0.18;
  const overheadRatio =
    pricedBoq.materialSubtotal > 0 ? pricedBoq.overheadContingencyAmount / pricedBoq.materialSubtotal : 0.12;

  const laborMobilizationAmount = round2(materialSubtotal * laborRatio);
  const overheadContingencyAmount = round2(materialSubtotal * overheadRatio);
  const grandTotal = round2(materialSubtotal + laborMobilizationAmount + overheadContingencyAmount);

  return {
    ...pricedBoq,
    lines,
    materialSubtotal,
    laborMobilizationAmount,
    overheadContingencyAmount,
    grandTotal,
  };
}

/**
 * Returns additional takeoff summary items sourced directly from placed canvas equipment.
 */
export function getSyncedTakeoffExtras(input: ProjectInput, _result: AFSSResult): SyncedTakeoffExtra[] {
  const counts = countCanvasComponents(input);
  const extras: SyncedTakeoffExtra[] = [];

  if (counts.pumpRooms > 0) {
    extras.push({
      code: "EQ-PUMP-RM",
      label: "Fire Pump & Jockey Room",
      detail: "Placed equipment footprint on plan",
      count: counts.pumpRooms,
      unit: "rm",
    });
  }
  if (counts.cisterns > 0) {
    extras.push({
      code: "EQ-CISTERN",
      label: "Fire Water Cistern / Tank",
      detail: "Placed storage footprint on plan",
      count: counts.cisterns,
      unit: "unit",
    });
  }
  if (counts.fdcSiamese > 0) {
    extras.push({
      code: "EQ-FDC-01",
      label: "2-Way FDC Siamese",
      detail: `2 x 2-1/2" NST x 4" exterior connection`,
      count: counts.fdcSiamese,
      unit: "set",
    });
  }
  if (counts.fcvAssemblies > 0) {
    extras.push({
      code: "EQ-FCV-TRIM",
      label: "Floor Control Valve Assembly",
      detail: "OS&Y gate, check valve, flow switch & gauge",
      count: counts.fcvAssemblies,
      unit: "set",
    });
  }
  if (counts.testDrains > 0) {
    extras.push({
      code: "EQ-ITV-01",
      label: "Inspector's Test & Drain Valve",
      detail: `1" K-5.6 orifice w/ sight glass`,
      count: counts.testDrains,
      unit: "set",
    });
  }
  if (counts.standpipes > 0) {
    extras.push({
      code: "EQ-FHC-01",
      label: "Fire Hose Cabinet (FHC) / Standpipe",
      detail: `Class III cabinet w/ 2-1/2" & 1-1/2" valve`,
      count: counts.standpipes,
      unit: "set",
    });
  }

  return extras;
}
