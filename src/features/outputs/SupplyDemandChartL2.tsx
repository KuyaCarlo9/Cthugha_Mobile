import { scaleLinear, scalePow } from "d3-scale";
import { useId, useRef, useState } from "react";
import { evaluateFirePumpTotalPressureAtFlow } from "../../engine/equipment";
import { gpmToLpm, psiToBar } from "../../engine/units";
import type { AFSSResult } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import { type DisplayUnitSystem, type InputReadiness, formatFlow, formatPressure } from "./formatters";

export interface SupplyDemandChartL2Props {
  inputReadiness?: InputReadiness;
  lastResult?: AFSSResult | null;
  displayUnitSystem?: DisplayUnitSystem;
}

const CHART_WIDTH = 400;
const CHART_HEIGHT = 250;
const MARGIN = { top: 22, right: 18, bottom: 48, left: 54 };
const PLOT_WIDTH = CHART_WIDTH - MARGIN.left - MARGIN.right;
const PLOT_HEIGHT = CHART_HEIGHT - MARGIN.top - MARGIN.bottom;

function toDisplayFlow(flowGpm: number, system: DisplayUnitSystem): number {
  return system === "SI" ? gpmToLpm(flowGpm) : flowGpm;
}

function toDisplayPressure(pressurePsi: number, system: DisplayUnitSystem): number {
  return system === "SI" ? psiToBar(pressurePsi) : pressurePsi;
}

function computeNiceMax(rawMax: number): number {
  if (rawMax <= 0 || !Number.isFinite(rawMax)) return 100;
  const magnitude = 10 ** Math.floor(Math.log10(rawMax));
  const normalized = rawMax / magnitude;
  const step =
    normalized <= 1.2
      ? 1.2
      : normalized <= 1.5
        ? 1.5
        : normalized <= 2
          ? 2
          : normalized <= 2.5
            ? 2.5
            : normalized <= 3
              ? 3
              : normalized <= 4
                ? 4
                : normalized <= 5
                  ? 5
                  : normalized <= 6
                    ? 6
                    : normalized <= 8
                      ? 8
                      : 10;
  return step * magnitude;
}

function buildFlowTicks(maxFlowDisplay: number, xScale: (v: number) => number): number[] {
  if (maxFlowDisplay <= 0) return [0];
  const approxStep = maxFlowDisplay / 5;
  const mag = 10 ** Math.floor(Math.log10(approxStep));
  const norm = approxStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;

  const candidates: number[] = [0];
  for (let v = step; v <= maxFlowDisplay * 1.0001; v += step) {
    candidates.push(Math.round(v * 1000) / 1000);
  }

  // Filter out ticks that overlap visually on the Q^1.85 compressed lower range
  const filtered: number[] = [0];
  let lastX = xScale(0);
  for (let i = 1; i < candidates.length; i++) {
    const px = xScale(candidates[i]);
    if (px - lastX >= 56) {
      filtered.push(candidates[i]);
      lastX = px;
    }
  }
  return filtered;
}

export function SupplyDemandChartL2(props: SupplyDemandChartL2Props) {
  const titleId = useId();
  const clipId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const storeInputReadiness = useAFSSStore((s) => s.inputReadiness);
  const storeLastResult = useAFSSStore((s) => s.lastResult);
  const storeDisplayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);

  const inputReadiness = props.inputReadiness ?? storeInputReadiness;
  const lastResult = props.lastResult !== undefined ? props.lastResult : storeLastResult;
  const displayUnitSystem = props.displayUnitSystem ?? storeDisplayUnitSystem;

  const isSuppressed =
    inputReadiness === "AWAITING_REQUIRED_INPUT" ||
    lastResult === null ||
    lastResult.status === "BLOCK" ||
    lastResult.payload === null;

  if (isSuppressed) {
    return (
      <section
        data-testid="supply-demand-chart"
        aria-label="Hydraulic Supply vs. Demand N^1.85 Chart"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #cbd5e1",
          borderRadius: "10px",
          padding: "16px",
        }}
      >
        <div style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a" }}>
          Supply vs. Demand Hydraulic Curve (Q¹·⁸⁵ Scale)
        </div>
        <div
          style={{
            marginTop: "12px",
            padding: "28px 16px",
            textAlign: "center",
            backgroundColor: "#f8fafc",
            borderRadius: "8px",
            border: "1px dashed #cbd5e1",
            color: "#64748b",
            fontSize: "13px",
          }}
        >
          {inputReadiness === "AWAITING_REQUIRED_INPUT"
            ? "Supply vs. Demand curve will plot once required conditional inputs are entered."
            : "Supply vs. Demand curve is suppressed while an engineering BLOCK condition is active."}
        </div>
      </section>
    );
  }

  const { curves, demand, equipment } = lastResult.payload!;
  const flowUnitLabel = displayUnitSystem === "SI" ? "L/min" : "GPM";
  const pressureUnitLabel = displayUnitSystem === "SI" ? "bar" : "PSI";

  const operatingFlowGpm = equipment.firePumpRequired ? demand.pumpDemandFlowGpm : demand.tankDemandFlowGpm;

  const minSuctionPsi = equipment.firePumpRequired
    ? equipment.isBoosterOnMunicipal
      ? Math.max(0, equipment.municipalEvaluation?.availablePressureAtDemandPsi ?? 0)
      : equipment.churnTotalDischargePressurePsi - equipment.churnNetPressurePsi
    : 0;

  const supplyAtOperatingPsi = equipment.firePumpRequired
    ? evaluateFirePumpTotalPressureAtFlow(
        operatingFlowGpm,
        equipment.ratedFlowGpm,
        equipment.ratedNetPressurePsi,
        minSuctionPsi,
      )
    : (equipment.municipalEvaluation?.availablePressureAtDemandPsi ?? demand.systemDemandPressurePsi);

  const maxRawFlowGpm = Math.max(
    operatingFlowGpm * 1.1,
    ...curves.systemDemandPoints.map((p) => p.flowGpm),
    ...curves.supplyPoints.map((p) => p.flowGpm),
  );
  const maxRawPressurePsi = Math.max(
    (demand.systemDemandPressurePsi + demand.safetyMarginPsi) * 1.25,
    supplyAtOperatingPsi * 1.15,
    ...curves.supplyPoints.map((p) => p.pressurePsi),
  );

  const maxFlowDisplay = computeNiceMax(toDisplayFlow(maxRawFlowGpm, displayUnitSystem));
  const maxPressureDisplay = computeNiceMax(toDisplayPressure(maxRawPressurePsi, displayUnitSystem));

  const xScale = scalePow()
    .exponent(1.85)
    .domain([0, maxFlowDisplay])
    .range([MARGIN.left, MARGIN.left + PLOT_WIDTH])
    .clamp(true);

  const yScale = scaleLinear()
    .domain([0, maxPressureDisplay])
    .range([MARGIN.top + PLOT_HEIGHT, MARGIN.top])
    .nice();

  const xTicks = buildFlowTicks(maxFlowDisplay, (v) => xScale(v));
  const yTicks = yScale.ticks(5);

  const buildPath = (pts: Array<{ flowGpm: number; pressurePsi: number }>): string => {
    return pts
      .map((pt, idx) => {
        const x = xScale(toDisplayFlow(pt.flowGpm, displayUnitSystem));
        const y = yScale(toDisplayPressure(pt.pressurePsi, displayUnitSystem));
        return `${idx === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
      })
      .join(" ");
  };

  const demandPath = buildPath(curves.systemDemandPoints);
  const supplyPath = buildPath(curves.supplyPoints);

  const sprinklerX = xScale(toDisplayFlow(demand.sprinklerFlowGpm, displayUnitSystem));
  const operatingX = xScale(toDisplayFlow(operatingFlowGpm, displayUnitSystem));
  const demandY = yScale(toDisplayPressure(demand.systemDemandPressurePsi, displayUnitSystem));
  const supplyY = yScale(toDisplayPressure(supplyAtOperatingPsi, displayUnitSystem));

  const cushionPsi = supplyAtOperatingPsi - demand.systemDemandPressurePsi;
  const supplyLabel = equipment.firePumpRequired
    ? equipment.isBoosterOnMunicipal
      ? "Booster Fire Pump Curve"
      : "NFPA 20 Fire Pump Curve"
    : "Municipal Supply Curve (Q¹·⁸⁵)";

  const hoveredDemandPt = hoveredIndex !== null ? curves.systemDemandPoints[hoveredIndex] : undefined;
  const hoveredSupplyPt = hoveredIndex !== null ? curves.supplyPoints[hoveredIndex] : undefined;

  const inspectAtClientX = (clientX: number) => {
    const svgEl = svgRef.current;
    if (!svgEl || curves.systemDemandPoints.length === 0) return;
    const rect = svgEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const viewBoxX = ((clientX - rect.left) / rect.width) * CHART_WIDTH;
    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < curves.systemDemandPoints.length; i++) {
      const px = xScale(toDisplayFlow(curves.systemDemandPoints[i].flowGpm, displayUnitSystem));
      const dist = Math.abs(px - viewBoxX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setHoveredIndex(bestIdx);
  };

  return (
    <section
      data-testid="supply-demand-chart"
      aria-label="Hydraulic Supply vs. Demand N^1.85 Chart"
      style={{
        backgroundColor: "#ffffff",
        border: "1px solid #cbd5e1",
        borderRadius: "10px",
        padding: "16px",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px",
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 700, color: "#0f172a" }}>
            Hydraulic Supply vs. System Demand (N¹·⁸⁵ Flow Scale)
          </h3>
          <div style={{ fontSize: "12px", color: "#475569", marginTop: "2px" }}>
            Operating Demand: {formatFlow(operatingFlowGpm, displayUnitSystem)} @{" "}
            {formatPressure(demand.systemDemandPressurePsi, displayUnitSystem)} · Cushion:{" "}
            {cushionPsi >= 0 ? "+" : ""}
            {formatPressure(cushionPsi, displayUnitSystem)} (Req. margin ≥{" "}
            {formatPressure(demand.safetyMarginPsi, displayUnitSystem)})
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: "12px", color: "#334155" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <span
              style={{
                width: "14px",
                height: "3px",
                backgroundColor: "#0284c7",
                display: "inline-block",
              }}
            />
            {supplyLabel}
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <span
              style={{
                width: "14px",
                height: "3px",
                backgroundColor: "#dc2626",
                display: "inline-block",
              }}
            />
            System Demand Curve
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <span
              style={{
                width: "10px",
                height: "10px",
                backgroundColor: cushionPsi >= demand.safetyMarginPsi - 1e-6 ? "#16a34a" : "#d97706",
                borderRadius: "2px",
                display: "inline-block",
              }}
            />
            Safety Margin Cushion
          </span>
        </div>
      </div>

      <div style={{ width: "100%", overflow: "hidden" }}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          role="img"
          aria-labelledby={titleId}
          style={{ width: "100%", height: "auto", display: "block", touchAction: "pan-y" }}
          onPointerDown={(e) => inspectAtClientX(e.clientX)}
          onPointerMove={(e) => {
            if (e.pointerType === "touch" || e.buttons > 0) {
              inspectAtClientX(e.clientX);
            }
          }}
          onMouseLeave={() => setHoveredIndex(null)}
        >
          <title id={titleId}>
            Hydraulic Supply vs Demand N^1.85 Chart in {flowUnitLabel} and {pressureUnitLabel}
          </title>
          <defs>
            <clipPath id={clipId}>
              <rect x={MARGIN.left} y={MARGIN.top} width={PLOT_WIDTH} height={PLOT_HEIGHT} />
            </clipPath>
          </defs>

          {/* Horizontal Grid Lines */}
          {yTicks.map((tick) => {
            const y = yScale(tick);
            return (
              <g key={`y-${tick}`}>
                <line
                  x1={MARGIN.left}
                  y1={y}
                  x2={MARGIN.left + PLOT_WIDTH}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeWidth={1}
                />
                <text x={MARGIN.left - 8} y={y + 4} textAnchor="end" fontSize="14" fill="#475569">
                  {displayUnitSystem === "SI" ? tick.toFixed(1) : Math.round(tick)}
                </text>
              </g>
            );
          })}

          {/* Vertical Q^1.85 Grid Lines */}
          {xTicks.map((tick) => {
            const x = xScale(tick);
            return (
              <g key={`x-${tick}`}>
                <line
                  x1={x}
                  y1={MARGIN.top}
                  x2={x}
                  y2={MARGIN.top + PLOT_HEIGHT}
                  stroke="#e2e8f0"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={MARGIN.top + PLOT_HEIGHT + 20}
                  textAnchor="middle"
                  fontSize="14"
                  fill="#475569"
                >
                  {Math.round(tick).toLocaleString("en-US")}
                </text>
              </g>
            );
          })}

          {/* Plot Axes */}
          <line
            x1={MARGIN.left}
            y1={MARGIN.top}
            x2={MARGIN.left}
            y2={MARGIN.top + PLOT_HEIGHT}
            stroke="#64748b"
            strokeWidth={1.5}
          />
          <line
            x1={MARGIN.left}
            y1={MARGIN.top + PLOT_HEIGHT}
            x2={MARGIN.left + PLOT_WIDTH}
            y2={MARGIN.top + PLOT_HEIGHT}
            stroke="#64748b"
            strokeWidth={1.5}
          />

          {/* Axis Labels */}
          <text
            x={MARGIN.left + PLOT_WIDTH / 2}
            y={CHART_HEIGHT - 8}
            textAnchor="middle"
            fontSize="13"
            fontWeight={600}
            fill="#334155"
          >
            Flow Q ({flowUnitLabel}) — N¹·⁸⁵ Hydraulic Scale
          </text>
          <text
            x={16}
            y={MARGIN.top + PLOT_HEIGHT / 2}
            textAnchor="middle"
            fontSize="13"
            fontWeight={600}
            fill="#334155"
            transform={`rotate(-90 16 ${MARGIN.top + PLOT_HEIGHT / 2})`}
          >
            Pressure P ({pressureUnitLabel})
          </text>

          <g clipPath={`url(#${clipId})`}>
            {/* Supply Curve */}
            <path d={supplyPath} fill="none" stroke="#0284c7" strokeWidth={2.5} />

            {/* System Demand Curve */}
            <path d={demandPath} fill="none" stroke="#dc2626" strokeWidth={2.5} />
          </g>

          {/* Horizontal Hose Allowance Shift */}
          {operatingFlowGpm > demand.sprinklerFlowGpm + 1e-6 ? (
            <g>
              <line
                x1={sprinklerX}
                y1={demandY}
                x2={operatingX}
                y2={demandY}
                stroke="#dc2626"
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              <circle cx={sprinklerX} cy={demandY} r={4} fill="#ffffff" stroke="#dc2626" strokeWidth={2} />
            </g>
          ) : null}

          {/* Safety Margin Cushion Bracket */}
          {(() => {
            const bracketColor = cushionPsi >= demand.safetyMarginPsi - 1e-6 ? "#16a34a" : "#d97706";
            const labelColor = cushionPsi >= demand.safetyMarginPsi - 1e-6 ? "#15803d" : "#b45309";
            const haloStroke = cushionPsi >= demand.safetyMarginPsi - 1e-6 ? "#bbf7d0" : "#fde68a";
            const cushionLabel = `ΔP ${cushionPsi >= 0 ? "+" : ""}${formatPressure(cushionPsi, displayUnitSystem)}`;
            const pillWidth = Math.max(88, cushionLabel.length * 7.4 + 16);
            const pillHeight = 22;
            const labelX = Math.min(operatingX + 10, MARGIN.left + PLOT_WIDTH - pillWidth - 4);
            const labelCenterY = (demandY + supplyY) / 2;
            return (
              <g data-testid="safety-margin-bracket">
                <line
                  x1={operatingX}
                  y1={Math.min(demandY, supplyY)}
                  x2={operatingX}
                  y2={Math.max(demandY, supplyY)}
                  stroke={bracketColor}
                  strokeWidth={3}
                />
                <line
                  x1={operatingX - 7}
                  y1={supplyY}
                  x2={operatingX + 7}
                  y2={supplyY}
                  stroke={bracketColor}
                  strokeWidth={2}
                />
                <line
                  x1={operatingX - 7}
                  y1={demandY}
                  x2={operatingX + 7}
                  y2={demandY}
                  stroke={bracketColor}
                  strokeWidth={2}
                />
                <rect
                  x={labelX - 6}
                  y={labelCenterY - pillHeight / 2}
                  width={pillWidth}
                  height={pillHeight}
                  rx={10}
                  ry={10}
                  fill="#ffffff"
                  fillOpacity={0.94}
                  stroke={haloStroke}
                  strokeWidth={1}
                />
                <text x={labelX} y={labelCenterY + 4} fontSize="12" fontWeight={700} fill={labelColor}>
                  {cushionLabel}
                </text>
              </g>
            );
          })()}

          {/* Total Operating Demand Point */}
          <circle cx={operatingX} cy={demandY} r={5.5} fill="#dc2626" stroke="#ffffff" strokeWidth={2} />
          {/* Available Supply Point at Operating Flow */}
          <circle cx={operatingX} cy={supplyY} r={5.5} fill="#0284c7" stroke="#ffffff" strokeWidth={2} />

          {/* Interactive Hover Targets per Sample Point */}
          {curves.systemDemandPoints.map((pt, idx) => {
            const cx = xScale(toDisplayFlow(pt.flowGpm, displayUnitSystem));
            return (
              <rect
                key={`hover-${idx}`}
                x={cx - 10}
                y={MARGIN.top}
                width={20}
                height={PLOT_HEIGHT}
                fill="transparent"
                style={{ cursor: "crosshair" }}
                onMouseEnter={() => setHoveredIndex(idx)}
              />
            );
          })}

          {/* Hover Indicator */}
          {hoveredDemandPt && hoveredSupplyPt ? (
            <g pointerEvents="none" clipPath={`url(#${clipId})`}>
              <line
                x1={xScale(toDisplayFlow(hoveredDemandPt.flowGpm, displayUnitSystem))}
                y1={MARGIN.top}
                x2={xScale(toDisplayFlow(hoveredDemandPt.flowGpm, displayUnitSystem))}
                y2={MARGIN.top + PLOT_HEIGHT}
                stroke="#94a3b8"
                strokeDasharray="3 3"
              />
              <circle
                cx={xScale(toDisplayFlow(hoveredDemandPt.flowGpm, displayUnitSystem))}
                cy={yScale(toDisplayPressure(hoveredDemandPt.pressurePsi, displayUnitSystem))}
                r={4}
                fill="#dc2626"
              />
              <circle
                cx={xScale(toDisplayFlow(hoveredSupplyPt.flowGpm, displayUnitSystem))}
                cy={yScale(toDisplayPressure(hoveredSupplyPt.pressurePsi, displayUnitSystem))}
                r={4}
                fill="#0284c7"
              />
            </g>
          ) : null}
        </svg>
      </div>

      {/* Live Readout Bar */}
      <div
        style={{
          fontSize: "12px",
          color: "#334155",
          backgroundColor: "#f8fafc",
          borderRadius: "6px",
          padding: "6px 10px",
          display: "flex",
          flexWrap: "wrap",
          gap: "14px",
        }}
      >
        {hoveredDemandPt && hoveredSupplyPt ? (
          <>
            <span>
              <strong>Cursor Flow:</strong> {formatFlow(hoveredDemandPt.flowGpm, displayUnitSystem)}
            </span>
            <span>
              <strong>Supply:</strong> {formatPressure(hoveredSupplyPt.pressurePsi, displayUnitSystem)}
            </span>
            <span>
              <strong>Demand:</strong> {formatPressure(hoveredDemandPt.pressurePsi, displayUnitSystem)}
            </span>
            <span>
              <strong>Margin:</strong>{" "}
              {formatPressure(hoveredSupplyPt.pressurePsi - hoveredDemandPt.pressurePsi, displayUnitSystem)}
            </span>
          </>
        ) : (
          <span>Tap or drag along the curve to inspect supply vs. demand.</span>
        )}
      </div>
    </section>
  );
}
