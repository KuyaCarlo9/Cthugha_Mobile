import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { compute3DSegmentLengthFt, FT_TO_M } from "../../engine/index";
import type { AFSSResult, GraphEdge, GraphNode, RoomPolygon } from "../../schema/afss.schema";
import {
  type CanvasSnapMode,
  type CanvasTool,
  type DisplayUnitSystem,
  type HeadCadMeta,
  useAFSSStore,
} from "../../store/useAFSSStore";
import {
  formatLength,
  formatPipeNominal,
  formatRatedFlow,
  formatRatedPressure,
  formatTankVolume,
} from "../outputs/formatters";
import {
  type FloorplanCoverageEvaluation,
  evaluateFloorplanCoverage,
  evaluateInstalledSpatialViolations,
} from "./sprinklerCoverage";
import {
  type Point2DFt,
  type ViewBoxRect,
  clientDeltaToWorldDelta,
  clientToSvgWorld,
  resolveSnappedPoint,
  syncViewBoxToContainerAspect,
  zoomViewBoxAtCursor,
} from "./svgPointerMath";

export interface LayoutCanvas25DProps {
  isFullScreenModal?: boolean;
  onRegisterCancelActiveStep?: (fn: () => boolean) => void;
}

const DEFAULT_VIEWBOX: ViewBoxRect = {
  minX: -12,
  minY: -12,
  width: 84,
  height: 64,
};

const MIN_VIEW_WIDTH_FT = 8;
const MAX_VIEW_WIDTH_FT = 1200;

export function getSnapStepFt(unitSystem: DisplayUnitSystem, snapMode: CanvasSnapMode): number {
  if (snapMode === "FREE") {
    return 0;
  }
  if (unitSystem === "SI") {
    return snapMode === "FINE" ? 0.25 / FT_TO_M : 0.5 / FT_TO_M;
  }
  return snapMode === "FINE" ? 0.5 : 1.0;
}

export function snapCoordFt(valFt: number, stepFt: number): number {
  if (!Number.isFinite(valFt)) return 0;
  if (stepFt <= 0) {
    return Math.round(valFt * 1000) / 1000;
  }
  return Math.round(valFt / stepFt) * stepFt;
}

function computeSceneBounds(nodes: GraphNode[], boundaries: RoomPolygon[]): ViewBoxRect {
  const xs: number[] = [];
  const ys: number[] = [];

  for (const n of nodes) {
    if (Number.isFinite(n.xFt) && Number.isFinite(n.yFt)) {
      xs.push(n.xFt);
      ys.push(n.yFt);
    }
  }
  for (const b of boundaries) {
    for (const v of b.verticesFt) {
      if (Number.isFinite(v.xFt) && Number.isFinite(v.yFt)) {
        xs.push(v.xFt);
        ys.push(v.yFt);
      }
    }
  }

  if (xs.length === 0 || ys.length === 0) {
    return DEFAULT_VIEWBOX;
  }

  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const spanX = Math.max(20, maxX - minX);
  const spanY = Math.max(16, maxY - minY);
  const padX = Math.max(8, spanX * 0.22);
  const padY = Math.max(8, spanY * 0.25);

  return {
    minX: minX - padX,
    minY: minY - padY,
    width: spanX + padX * 2,
    height: spanY + padY * 2,
  };
}

function getEdgeGroupStroke(group: GraphEdge["group"]): string {
  switch (group) {
    case "BRANCH":
      return "#0284c7";
    case "CROSS_MAIN":
      return "#1d4ed8";
    case "FEED_MAIN":
      return "#7c3aed";
    case "RISER":
      return "#0f766e";
  }
}

function getPolygonAnchor(room: RoomPolygon): { xFt: number; yFt: number } {
  if (room.verticesFt.length === 0) {
    return { xFt: 0, yFt: 0 };
  }
  const minX = Math.min(...room.verticesFt.map((v) => v.xFt));
  const minY = Math.min(...room.verticesFt.map((v) => v.yFt));
  return { xFt: minX, yFt: minY };
}

function getPlacementGhostLabel(tool: string): string {
  switch (tool) {
    case "ADD_SPRINKLER":
      return "+ Sprinkler";
    case "ADD_JUNCTION":
      return "+ Junction";
    case "ADD_STANDPIPE":
      return "+ Standpipe";
    case "ADD_PUMP_ROOM":
      return "+ Pump Room";
    case "ADD_CISTERN":
      return "+ Cistern";
    default:
      return "";
  }
}

function inferRubberBandGroup(
  fromNode: GraphNode,
  targetNode: GraphNode | undefined,
  deltaZFt: number,
): GraphEdge["group"] {
  if (Math.abs(deltaZFt) >= 1.0) {
    return "RISER";
  }
  if (fromNode.kind === "SPRINKLER" || targetNode?.kind === "SPRINKLER") {
    return "BRANCH";
  }
  if (
    fromNode.kind === "PUMP_ROOM" ||
    fromNode.kind === "CISTERN" ||
    fromNode.kind === "SUPPLY" ||
    targetNode?.kind === "PUMP_ROOM" ||
    targetNode?.kind === "CISTERN" ||
    targetNode?.kind === "SUPPLY"
  ) {
    return "FEED_MAIN";
  }
  return "CROSS_MAIN";
}

type MoveCanvasNodeWithDefer = (
  nodeId: string,
  xFt: number,
  yFt: number,
  zFt?: number,
  deferSolve?: boolean,
) => void;

type HydraulicResultPayload = NonNullable<AFSSResult["payload"]>;
type HydraulicStepRow = HydraulicResultPayload["hydraulicSteps"][number];
type ReducerCalloutItem = NonNullable<HydraulicResultPayload["reducerCallouts"]>[number];
type EquipmentSummary = HydraulicResultPayload["equipment"];
type CisternDimensionsSummary = HydraulicResultPayload["cisternDimensions"];

interface GroupedSpatialViolation {
  elementId: string;
  messages: string[];
  hasError: boolean;
}

const BoundariesLayer = memo(function BoundariesLayer({
  boundaries,
  scaleUnit,
  displayUnitSystem,
  canvasShowSpatialFlags,
  flaggedRoomIds,
}: {
  boundaries: RoomPolygon[];
  scaleUnit: number;
  displayUnitSystem: DisplayUnitSystem;
  canvasShowSpatialFlags: boolean;
  flaggedRoomIds: Set<string>;
}) {
  return (
    <>
      {boundaries.map((room) => {
        const pts = room.verticesFt.map((v) => `${v.xFt},${v.yFt}`).join(" ");
        const anchor = getPolygonAnchor(room);
        const isFlagged = canvasShowSpatialFlags && flaggedRoomIds.has(room.id);
        return (
          <g key={room.id} data-testid={`canvas-boundary-${room.id}`}>
            <polygon
              points={pts}
              fill={isFlagged ? "rgba(239, 68, 68, 0.08)" : "rgba(14, 165, 233, 0.07)"}
              stroke={isFlagged ? "#dc2626" : "#0284c7"}
              strokeWidth={0.18 * scaleUnit}
              strokeDasharray={`${0.6 * scaleUnit} ${0.35 * scaleUnit}`}
              style={{ pointerEvents: "none" }}
            />
            <g transform={`translate(${anchor.xFt + 0.4 * scaleUnit}, ${anchor.yFt + 1.2 * scaleUnit})`}>
              <rect
                x={0}
                y={-1.0 * scaleUnit}
                width={Math.max(11, (room.label.length + 10) * 0.52) * scaleUnit}
                height={1.35 * scaleUnit}
                rx={0.25 * scaleUnit}
                fill="rgba(255, 255, 255, 0.9)"
                stroke={isFlagged ? "#dc2626" : "#7dd3fc"}
                strokeWidth={0.07 * scaleUnit}
              />
              <text
                x={0.35 * scaleUnit}
                y={0}
                fontSize={0.85 * scaleUnit}
                fontWeight={700}
                fill={isFlagged ? "#991b1b" : "#0c4a6e"}
              >
                {room.label} · Clg {formatLength(room.ceilingHeightFt, displayUnitSystem)}
              </text>
            </g>
          </g>
        );
      })}
    </>
  );
});

const CoverageLayer = memo(function CoverageLayer({
  coverageEval,
  boundaries,
  gridPatternId,
  scaleUnit,
}: {
  coverageEval: FloorplanCoverageEvaluation;
  boundaries: RoomPolygon[];
  gridPatternId: string;
  scaleUnit: number;
}) {
  const showUnclippedOutlines = coverageEval.heads.length <= 40;
  return (
    <g data-testid="canvas-sprinkler-coverage-layer" pointerEvents="none">
      {/* Unclipped faint dashed outlines showing reach outside zone boundaries */}
      {showUnclippedOutlines
        ? coverageEval.heads.map((head) => {
            const strokeColor =
              head.complianceStatus === "LOW_PRESSURE"
                ? "#b45309"
                : head.complianceStatus === "OBSTRUCTED_CLEARANCE" || head.complianceStatus === "HIGH_CEILING"
                  ? "#b91c1c"
                  : "#0284c7";
            if (head.orientation === "SIDEWALL" && head.footprintPolygonFt?.length) {
              return (
                <polygon
                  key={`cov-unclipped-${head.nodeId}`}
                  points={head.footprintPolygonFt.map((p) => `${p.xFt},${p.yFt}`).join(" ")}
                  fill="none"
                  stroke={strokeColor}
                  strokeOpacity={0.35}
                  strokeWidth={0.12 * scaleUnit}
                  strokeDasharray={`${0.35 * scaleUnit} ${0.25 * scaleUnit}`}
                />
              );
            }
            return (
              <circle
                key={`cov-unclipped-${head.nodeId}`}
                cx={head.xFt}
                cy={head.yFt}
                r={head.effectiveReachFt}
                fill="none"
                stroke={strokeColor}
                strokeOpacity={0.35}
                strokeWidth={0.12 * scaleUnit}
                strokeDasharray={`${0.35 * scaleUnit} ${0.25 * scaleUnit}`}
              />
            );
          })
        : null}

      {/* Clipped per-zone head coverage shapes */}
      {boundaries.map((room) => {
        const zoneHeads = coverageEval.heads.filter((h) => h.zoneId === room.id);
        const compliantHeads: typeof zoneHeads = [];
        const flaggedHeads: typeof zoneHeads = [];
        for (const head of zoneHeads) {
          const isWarn = head.complianceStatus === "LOW_PRESSURE";
          const isErr =
            head.complianceStatus === "OBSTRUCTED_CLEARANCE" || head.complianceStatus === "HIGH_CEILING";
          if (isWarn || isErr) {
            flaggedHeads.push(head);
          } else {
            compliantHeads.push(head);
          }
        }

        return (
          <g key={`cov-zone-${room.id}`} clipPath={`url(#${gridPatternId}-zone-clip-${room.id})`}>
            {compliantHeads.length > 0 ? (
              <g opacity={0.22}>
                {compliantHeads.map((head) =>
                  head.orientation === "SIDEWALL" && head.footprintPolygonFt?.length ? (
                    <polygon
                      key={`cov-clipped-${head.nodeId}`}
                      data-testid={`canvas-head-coverage-${head.nodeId}`}
                      points={head.footprintPolygonFt.map((p) => `${p.xFt},${p.yFt}`).join(" ")}
                      fill="#0ea5e9"
                      stroke="#0284c7"
                      strokeWidth={0.14 * scaleUnit}
                    />
                  ) : (
                    <circle
                      key={`cov-clipped-${head.nodeId}`}
                      data-testid={`canvas-head-coverage-${head.nodeId}`}
                      cx={head.xFt}
                      cy={head.yFt}
                      r={head.effectiveReachFt}
                      fill="#0ea5e9"
                      stroke="#0284c7"
                      strokeWidth={0.14 * scaleUnit}
                    />
                  ),
                )}
              </g>
            ) : null}
            {flaggedHeads.map((head) => {
              const isWarn = head.complianceStatus === "LOW_PRESSURE";
              const isErr =
                head.complianceStatus === "OBSTRUCTED_CLEARANCE" || head.complianceStatus === "HIGH_CEILING";
              const fillColor = isErr ? "#ef4444" : isWarn ? "#f59e0b" : "#0ea5e9";
              const strokeColor = isErr ? "#b91c1c" : isWarn ? "#b45309" : "#0284c7";
              if (head.orientation === "SIDEWALL" && head.footprintPolygonFt?.length) {
                return (
                  <polygon
                    key={`cov-clipped-${head.nodeId}`}
                    data-testid={`canvas-head-coverage-${head.nodeId}`}
                    points={head.footprintPolygonFt.map((p) => `${p.xFt},${p.yFt}`).join(" ")}
                    fill={fillColor}
                    fillOpacity={0.18}
                    stroke={strokeColor}
                    strokeOpacity={0.7}
                    strokeWidth={0.14 * scaleUnit}
                  />
                );
              }
              return (
                <circle
                  key={`cov-clipped-${head.nodeId}`}
                  data-testid={`canvas-head-coverage-${head.nodeId}`}
                  cx={head.xFt}
                  cy={head.yFt}
                  r={head.effectiveReachFt}
                  fill={fillColor}
                  fillOpacity={0.18}
                  stroke={strokeColor}
                  strokeOpacity={0.7}
                  strokeWidth={0.14 * scaleUnit}
                />
              );
            })}
          </g>
        );
      })}

      {/* Per-zone Protected % badge */}
      {boundaries.map((room) => {
        const zoneSummary = coverageEval.zoneById[room.id];
        if (!zoneSummary) return null;
        const anchor = getPolygonAnchor(room);
        const pctRounded = Math.round(zoneSummary.protectedPct);
        const isHigh = pctRounded >= 90;
        return (
          <g
            key={`cov-badge-${room.id}`}
            data-testid={`canvas-zone-coverage-badge-${room.id}`}
            transform={`translate(${anchor.xFt + 0.4 * scaleUnit}, ${anchor.yFt + 2.8 * scaleUnit})`}
          >
            <rect
              x={0}
              y={-1.0 * scaleUnit}
              width={10.4 * scaleUnit}
              height={1.35 * scaleUnit}
              rx={0.25 * scaleUnit}
              fill={isHigh ? "rgba(240, 253, 244, 0.95)" : "rgba(255, 251, 235, 0.95)"}
              stroke={isHigh ? "#15803d" : "#b45309"}
              strokeWidth={0.08 * scaleUnit}
            />
            <text
              x={0.35 * scaleUnit}
              y={0}
              fontSize={0.82 * scaleUnit}
              fontWeight={700}
              fill={isHigh ? "#14532d" : "#78350f"}
            >
              Protected: {pctRounded}%
            </text>
          </g>
        );
      })}

      {/* Cold-soldering (< 6 ft) & Obstructed-clearance interference rings */}
      {coverageEval.interferenceRings.map((ring) => (
        <g
          key={ring.id}
          data-testid={`canvas-coverage-interference-${ring.id}`}
          transform={`translate(${ring.xFt}, ${ring.yFt})`}
        >
          <title>{ring.label}</title>
          <circle
            cx={0}
            cy={0}
            r={ring.radiusFt}
            fill="rgba(220, 38, 38, 0.08)"
            stroke="#dc2626"
            strokeWidth={0.18 * scaleUnit}
            strokeDasharray={`${0.45 * scaleUnit} ${0.3 * scaleUnit}`}
          />
        </g>
      ))}
    </g>
  );
});

const EdgesLayer = memo(function EdgesLayer({
  edges,
  nodeMap,
  selectedCanvasEdgeId,
  hydraulicStepByEdgeId,
  scaleUnit,
  displayUnitSystem,
  canvasShowFlowArrows,
  canvasShowPipeLabels,
  hideDenseLabels,
  onSelectEdge,
}: {
  edges: GraphEdge[];
  nodeMap: Map<string, GraphNode>;
  selectedCanvasEdgeId: string | null;
  hydraulicStepByEdgeId: Map<string, HydraulicStepRow>;
  scaleUnit: number;
  displayUnitSystem: DisplayUnitSystem;
  canvasShowFlowArrows: boolean;
  canvasShowPipeLabels: boolean;
  hideDenseLabels: boolean;
  onSelectEdge: (edgeId: string) => void;
}) {
  return (
    <>
      {edges.map((edge) => {
        const from = nodeMap.get(edge.fromNodeId);
        const to = nodeMap.get(edge.toNodeId);
        if (!from || !to) return null;

        const isSelected = selectedCanvasEdgeId === edge.id;
        const stepInfo = hydraulicStepByEdgeId.get(edge.id);
        const velStatus = stepInfo?.velocityStatus;
        const strokeColor =
          velStatus === "WARN_32"
            ? "#dc2626"
            : velStatus === "WARN_20"
              ? "#d97706"
              : getEdgeGroupStroke(edge.group);

        const midX = (from.xFt + to.xFt) / 2;
        const midY = (from.yFt + to.yFt) / 2;
        const dx = to.xFt - from.xFt;
        const dy = to.yFt - from.yFt;
        const len2D = Math.hypot(dx, dy);
        const ux = len2D > 1e-6 ? dx / len2D : 1;
        const uy = len2D > 1e-6 ? dy / len2D : 0;

        // Solved flow runs from higher-pressure to lower-pressure (stepToNode -> stepFromNode);
        // fallback for unsolved Tree edges is to -> from (Tree DAG points head -> root).
        const flowUpstream = stepInfo ? (nodeMap.get(stepInfo.toNodeId) ?? to) : to;
        const flowDownstream = stepInfo ? (nodeMap.get(stepInfo.fromNodeId) ?? from) : from;
        const fdx = flowDownstream.xFt - flowUpstream.xFt;
        const fdy = flowDownstream.yFt - flowUpstream.yFt;
        const fLen2D = Math.hypot(fdx, fdy);
        const fux = fLen2D > 1e-6 ? fdx / fLen2D : -ux;
        const fuy = fLen2D > 1e-6 ? fdy / fLen2D : -uy;

        const arrowSize = 0.78 * scaleUnit;
        const arrowTipX = midX + fux * (arrowSize * 0.5);
        const arrowTipY = midY + fuy * (arrowSize * 0.5);
        const arrowBaseX = arrowTipX - fux * arrowSize;
        const arrowBaseY = arrowTipY - fuy * arrowSize;
        const perpX = -fuy * (arrowSize * 0.48);
        const perpY = fux * (arrowSize * 0.48);

        const effectiveNominalIn = stepInfo?.nominalIn ?? edge.nominalIn;

        const deltaZ = from.zFt - to.zFt;
        const hasVerticalChange = Math.abs(deltaZ) >= 0.1;
        const verticalText = hasVerticalChange
          ? `${deltaZ >= 0 ? "↑ +" : "↓ -"}${formatLength(Math.abs(deltaZ), displayUnitSystem)}`
          : "";

        return (
          <g key={edge.id}>
            <g
              data-testid={`canvas-edge-${edge.id}`}
              tabIndex={0}
              // biome-ignore lint/a11y/useSemanticElements: Interactive SVG <g> pipe segment requires role="button" + tabIndex for keyboard selection
              role="button"
              aria-label={`Pipe ${edge.id}: ${edge.fromNodeId} to ${edge.toNodeId}, ${effectiveNominalIn} in`}
              aria-pressed={isSelected}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectEdge(edge.id);
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectEdge(edge.id);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectEdge(edge.id);
                }
              }}
              style={{ cursor: "pointer", outline: "none" }}
            >
              {/* Selection halo */}
              {isSelected ? (
                <line
                  x1={from.xFt}
                  y1={from.yFt}
                  x2={to.xFt}
                  y2={to.yFt}
                  stroke="#f59e0b"
                  strokeWidth={0.62 * scaleUnit}
                  strokeLinecap="round"
                  opacity={0.75}
                />
              ) : null}

              {/* Color-coded pipe stroke */}
              <line
                x1={from.xFt}
                y1={from.yFt}
                x2={to.xFt}
                y2={to.yFt}
                stroke={strokeColor}
                strokeWidth={(edge.group === "RISER" || edge.group === "FEED_MAIN" ? 0.34 : 0.24) * scaleUnit}
                strokeLinecap="round"
              />

              {/* Generous transparent hit target */}
              <line
                x1={from.xFt}
                y1={from.yFt}
                x2={to.xFt}
                y2={to.yFt}
                stroke="transparent"
                strokeWidth={1.8}
                strokeLinecap="round"
              />

              {/* Directional Flow Arrow pointing downstream */}
              {canvasShowFlowArrows && len2D > 0.2 ? (
                <polygon
                  data-testid={`canvas-flow-arrow-${edge.id}`}
                  points={`${arrowTipX},${arrowTipY} ${arrowBaseX + perpX},${arrowBaseY + perpY} ${arrowBaseX - perpX},${arrowBaseY - perpY}`}
                  fill={strokeColor}
                  stroke="#ffffff"
                  strokeWidth={0.05 * scaleUnit}
                  style={{ pointerEvents: "none" }}
                />
              ) : null}
            </g>

            {/* Live on-canvas Pipe Diameter Label (LOD-hidden on wide dense graphs unless selected) */}
            {canvasShowPipeLabels && (!hideDenseLabels || isSelected) ? (
              <text
                data-testid={`canvas-edge-label-${edge.id}`}
                x={midX}
                y={midY - 0.55 * scaleUnit}
                textAnchor="middle"
                fontSize={0.82 * scaleUnit}
                fontWeight={700}
                fill="#0f172a"
                paintOrder="stroke"
                stroke="#ffffff"
                strokeWidth={0.28 * scaleUnit}
                style={{ pointerEvents: "none" }}
              >
                {formatPipeNominal(effectiveNominalIn, displayUnitSystem)}
              </text>
            ) : null}

            {/* Vertical Riser / Drop Badge */}
            {hasVerticalChange ? (
              <g
                data-testid={`canvas-vertical-badge-${edge.id}`}
                transform={`translate(${midX}, ${midY + 0.85 * scaleUnit})`}
                style={{ pointerEvents: "none" }}
              >
                <rect
                  x={-3.4 * scaleUnit}
                  y={-0.75 * scaleUnit}
                  width={6.8 * scaleUnit}
                  height={1.15 * scaleUnit}
                  rx={0.25 * scaleUnit}
                  fill={deltaZ >= 0 ? "#ecfeff" : "#fff7ed"}
                  stroke={deltaZ >= 0 ? "#0f766e" : "#c2410c"}
                  strokeWidth={0.08 * scaleUnit}
                />
                <text
                  x={0}
                  y={0.05 * scaleUnit}
                  textAnchor="middle"
                  fontSize={0.75 * scaleUnit}
                  fontWeight={700}
                  fill={deltaZ >= 0 ? "#115e59" : "#9a3412"}
                >
                  {verticalText}
                </text>
              </g>
            ) : null}
          </g>
        );
      })}
    </>
  );
});

const ReducerCalloutsLayer = memo(function ReducerCalloutsLayer({
  reducerCallouts,
  nodeMap,
  scaleUnit,
}: {
  reducerCallouts: ReducerCalloutItem[];
  nodeMap: Map<string, GraphNode>;
  scaleUnit: number;
}) {
  return (
    <>
      {reducerCallouts.map((callout) => {
        const node = nodeMap.get(callout.nodeId);
        if (!node) return null;
        const bw = 0.65 * scaleUnit;
        const bh = 0.42 * scaleUnit;
        return (
          <g
            key={`${callout.nodeId}-${callout.fromEdgeId}-${callout.toEdgeId}`}
            data-testid={`canvas-reducer-callout-${callout.nodeId}`}
            transform={`translate(${node.xFt}, ${node.yFt - 1.45 * scaleUnit})`}
            style={{ pointerEvents: "none" }}
          >
            {/* Bowtie reducer symbol */}
            <polygon
              points={`${-bw},${-bh} 0,0 ${-bw},${bh}`}
              fill="#fef3c7"
              stroke="#b45309"
              strokeWidth={0.09 * scaleUnit}
            />
            <polygon
              points={`${bw},${-bh} 0,0 ${bw},${bh}`}
              fill="#fde68a"
              stroke="#b45309"
              strokeWidth={0.09 * scaleUnit}
            />
            <text
              x={0}
              y={-0.65 * scaleUnit}
              textAnchor="middle"
              fontSize={0.74 * scaleUnit}
              fontWeight={700}
              fill="#92400e"
              paintOrder="stroke"
              stroke="#ffffff"
              strokeWidth={0.24 * scaleUnit}
            >
              {callout.label}
            </text>
          </g>
        );
      })}
    </>
  );
});

const NodesLayer = memo(function NodesLayer({
  orderedNodes,
  selectedCanvasNodeId,
  activePendingPipeFromId,
  scaleUnit,
  displayUnitSystem,
  equipment,
  cisternDimensions,
  headCadMetaById,
  canvasTool,
  hideDenseLabels,
  onNodePointerDown,
  onNodeHoverStart,
  onNodeHoverEnd,
  onNodeClick,
  onNodeKeyDown,
}: {
  orderedNodes: GraphNode[];
  selectedCanvasNodeId: string | null;
  activePendingPipeFromId: string | null;
  scaleUnit: number;
  displayUnitSystem: DisplayUnitSystem;
  equipment: EquipmentSummary | undefined;
  cisternDimensions: CisternDimensionsSummary | undefined;
  headCadMetaById: Record<string, HeadCadMeta>;
  canvasTool: CanvasTool;
  hideDenseLabels: boolean;
  onNodePointerDown: (e: ReactPointerEvent<SVGGElement>, node: GraphNode) => void;
  onNodeHoverStart: (nodeId: string) => void;
  onNodeHoverEnd: (nodeId: string) => void;
  onNodeClick: (e: ReactMouseEvent<SVGGElement>, node: GraphNode) => void;
  onNodeKeyDown: (e: ReactKeyboardEvent<SVGGElement>, node: GraphNode) => void;
}) {
  return (
    <>
      {orderedNodes.map((node) => {
        const isSelected = selectedCanvasNodeId === node.id || activePendingPipeFromId === node.id;
        const isDenseHeadOrJunction = node.kind === "SPRINKLER" || node.kind === "JUNCTION";
        const showNodeIdLabel = !hideDenseLabels || isSelected || !isDenseHeadOrJunction;
        const stroke = isSelected ? "#f59e0b" : "#0f172a";
        const r = 0.68 * scaleUnit;
        const pumpLabel =
          node.kind === "PUMP_ROOM"
            ? equipment?.firePumpRequired
              ? `${formatRatedFlow(equipment.ratedFlowGpm, displayUnitSystem)} @ ${formatRatedPressure(equipment.ratedNetPressurePsi, displayUnitSystem)}`
              : "Pump Room"
            : null;
        const tankCaption =
          node.kind === "CISTERN"
            ? equipment
              ? formatTankVolume(equipment.tankEffectiveVolumeGal, displayUnitSystem)
              : "Cistern"
            : null;
        const extraLabel = pumpLabel ? ` — ${pumpLabel}` : tankCaption ? ` — ${tankCaption}` : "";
        const ariaLabel = `${node.kind} ${node.id}${extraLabel} at X ${formatLength(node.xFt, displayUnitSystem)}, Y ${formatLength(node.yFt, displayUnitSystem)}, Z ${formatLength(node.zFt, displayUnitSystem)}`;

        const renderNodeSymbol = () => {
          if (node.kind === "STANDPIPE_OUTLET") {
            return (
              <g data-testid={`canvas-node-standpipe-${node.id}`}>
                <polygon
                  points={`0,${-r * 1.35} ${r * 1.2},0 0,${r * 1.35} ${-r * 1.2},0`}
                  fill="#fee2e2"
                  stroke={isSelected ? "#f59e0b" : "#b91c1c"}
                  strokeWidth={0.14 * scaleUnit}
                />
                <circle cx={0} cy={0} r={r * 0.42} fill="#b91c1c" />
              </g>
            );
          }

          if (node.kind === "PUMP_ROOM") {
            return (
              <g data-testid={`canvas-node-pump-room-${node.id}`}>
                <rect
                  x={-r * 1.6}
                  y={-r * 1.2}
                  width={r * 3.2}
                  height={r * 2.4}
                  rx={0.25 * scaleUnit}
                  fill="#eff6ff"
                  stroke={isSelected ? "#f59e0b" : "#1d4ed8"}
                  strokeWidth={0.14 * scaleUnit}
                />
                <circle
                  cx={0}
                  cy={0}
                  r={r * 0.65}
                  fill="#dbeafe"
                  stroke="#1d4ed8"
                  strokeWidth={0.1 * scaleUnit}
                />
              </g>
            );
          }

          if (node.kind === "CISTERN") {
            // Size proportionally to cisternDimensions (or default 2:1)
            const aspectRatio = cisternDimensions
              ? Math.max(1, Math.min(4, cisternDimensions.lengthFt / Math.max(1, cisternDimensions.widthFt)))
              : 2;
            const baseH = r * 2.2;
            const boxW = baseH * aspectRatio;
            const boxH = baseH;
            return (
              <g data-testid={`canvas-node-cistern-${node.id}`}>
                <rect
                  x={-boxW / 2}
                  y={-boxH / 2}
                  width={boxW}
                  height={boxH}
                  rx={0.22 * scaleUnit}
                  fill="#ecfeff"
                  stroke={isSelected ? "#f59e0b" : "#0e7490"}
                  strokeWidth={0.14 * scaleUnit}
                />
                <line
                  x1={-boxW / 2 + 0.15 * scaleUnit}
                  y1={0}
                  x2={boxW / 2 - 0.15 * scaleUnit}
                  y2={0}
                  stroke="#06b6d4"
                  strokeWidth={0.1 * scaleUnit}
                />
              </g>
            );
          }

          if (node.kind === "SPRINKLER") {
            return (
              <>
                <circle
                  cx={0}
                  cy={0}
                  r={r}
                  fill="#ffffff"
                  stroke={isSelected ? "#f59e0b" : "#0369a1"}
                  strokeWidth={0.16 * scaleUnit}
                />
                <line
                  x1={-r * 0.7}
                  y1={0}
                  x2={r * 0.7}
                  y2={0}
                  stroke="#0369a1"
                  strokeWidth={0.1 * scaleUnit}
                />
                <line
                  x1={0}
                  y1={-r * 0.7}
                  x2={0}
                  y2={r * 0.7}
                  stroke="#0369a1"
                  strokeWidth={0.1 * scaleUnit}
                />
              </>
            );
          }

          if (
            node.kind === "RISER_TOP" ||
            node.kind === "RISER_BASE" ||
            node.kind === "SUPPLY" ||
            node.kind === "HYDRANT"
          ) {
            return (
              <rect
                x={-r * 0.9}
                y={-r * 0.9}
                width={r * 1.8}
                height={r * 1.8}
                rx={0.18 * scaleUnit}
                fill="#ccfbf1"
                stroke={isSelected ? "#f59e0b" : "#0f766e"}
                strokeWidth={0.16 * scaleUnit}
              />
            );
          }

          // STANDBY HEAD (JUNCTION marked as standby sprinkler head)
          if (node.kind === "JUNCTION" && headCadMetaById[node.id]?.isStandbyHead) {
            const stbyStroke = isSelected ? "#f59e0b" : "#64748b";
            return (
              <g data-testid={`canvas-node-standby-${node.id}`}>
                <circle
                  cx={0}
                  cy={0}
                  r={r}
                  fill="#f8fafc"
                  stroke={stbyStroke}
                  strokeWidth={0.14 * scaleUnit}
                  strokeDasharray={`${0.22 * scaleUnit} ${0.14 * scaleUnit}`}
                />
                <line
                  x1={-r * 0.6}
                  y1={0}
                  x2={r * 0.6}
                  y2={0}
                  stroke="#64748b"
                  strokeWidth={0.09 * scaleUnit}
                />
                <line
                  x1={0}
                  y1={-r * 0.6}
                  x2={0}
                  y2={r * 0.6}
                  stroke="#64748b"
                  strokeWidth={0.09 * scaleUnit}
                />
                {!hideDenseLabels || isSelected ? (
                  <text
                    x={0}
                    y={-r - 0.16 * scaleUnit}
                    textAnchor="middle"
                    fontSize={0.55 * scaleUnit}
                    fontWeight={700}
                    fill="#64748b"
                  >
                    STBY
                  </text>
                ) : null}
              </g>
            );
          }

          // JUNCTION
          return (
            <circle
              cx={0}
              cy={0}
              r={r * 0.72}
              fill="#e2e8f0"
              stroke={stroke}
              strokeWidth={0.14 * scaleUnit}
            />
          );
        };

        return (
          <g key={node.id} transform={`translate(${node.xFt}, ${node.yFt})`}>
            <g
              data-testid={`canvas-node-${node.id}`}
              tabIndex={0}
              // biome-ignore lint/a11y/useSemanticElements: Interactive SVG <g> node requires role="button" + tabIndex for keyboard spatial manipulation
              role="button"
              aria-label={ariaLabel}
              aria-pressed={isSelected}
              onPointerDown={(e) => onNodePointerDown(e, node)}
              onPointerEnter={() => onNodeHoverStart(node.id)}
              onPointerLeave={() => onNodeHoverEnd(node.id)}
              onClick={(e) => onNodeClick(e, node)}
              onKeyDown={(e) => onNodeKeyDown(e, node)}
              style={{ cursor: canvasTool === "DRAW_PIPE" ? "crosshair" : "pointer", outline: "none" }}
            >
              <rect x={-r * 1.4} y={-r * 2.1} width={r * 2.8} height={r * 3.3} fill="transparent" />
              {isSelected ? (
                <circle
                  cx={0}
                  cy={0}
                  r={r * 1.45}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={0.14 * scaleUnit}
                  strokeDasharray={`${0.35 * scaleUnit} ${0.2 * scaleUnit}`}
                />
              ) : null}
              {renderNodeSymbol()}
              {showNodeIdLabel ? (
                <text
                  x={0}
                  y={-r * 1.25}
                  textAnchor="middle"
                  fontSize={0.72 * scaleUnit}
                  fontWeight={700}
                  fill="#0f172a"
                  paintOrder="stroke"
                  stroke="#ffffff"
                  strokeWidth={0.22 * scaleUnit}
                  style={{ pointerEvents: "none" }}
                >
                  {node.id}
                </text>
              ) : null}
            </g>
            {pumpLabel ? (
              <text
                x={0}
                y={r * 2.1}
                textAnchor="middle"
                fontSize={0.72 * scaleUnit}
                fontWeight={700}
                fill="#1e3a8a"
                paintOrder="stroke"
                stroke="#ffffff"
                strokeWidth={0.22 * scaleUnit}
                style={{ pointerEvents: "none" }}
              >
                {pumpLabel}
              </text>
            ) : null}
            {tankCaption ? (
              <text
                x={0}
                y={r * 1.1 + 0.9 * scaleUnit}
                textAnchor="middle"
                fontSize={0.72 * scaleUnit}
                fontWeight={700}
                fill="#155e75"
                paintOrder="stroke"
                stroke="#ffffff"
                strokeWidth={0.22 * scaleUnit}
                style={{ pointerEvents: "none" }}
              >
                {tankCaption}
              </text>
            ) : null}
          </g>
        );
      })}
    </>
  );
});

const SpatialFlagsLayer = memo(function SpatialFlagsLayer({
  groupedViolations,
  nodeMap,
  boundaries,
  scaleUnit,
}: {
  groupedViolations: GroupedSpatialViolation[];
  nodeMap: Map<string, GraphNode>;
  boundaries: RoomPolygon[];
  scaleUnit: number;
}) {
  return (
    <>
      {groupedViolations.map((v) => {
        const targetNode = nodeMap.get(v.elementId);
        const targetRoom = boundaries.find((b) => b.id === v.elementId);
        let anchorX = 0;
        let anchorY = 0;
        if (targetNode) {
          anchorX = targetNode.xFt + 0.85 * scaleUnit;
          anchorY = targetNode.yFt - 0.85 * scaleUnit;
        } else if (targetRoom) {
          const polyAnchor = getPolygonAnchor(targetRoom);
          anchorX = polyAnchor.xFt + 0.6 * scaleUnit;
          anchorY = polyAnchor.yFt - 0.6 * scaleUnit;
        } else {
          return null;
        }

        return (
          <g
            key={v.elementId}
            data-testid={`canvas-spatial-flag-${v.elementId}`}
            transform={`translate(${anchorX}, ${anchorY})`}
            style={{ pointerEvents: "none" }}
          >
            <title>{v.messages.join(" | ")}</title>
            <circle
              cx={0}
              cy={0}
              r={0.62 * scaleUnit}
              fill={v.hasError ? "#b91c1c" : "#dc2626"}
              stroke="#ffffff"
              strokeWidth={0.1 * scaleUnit}
            />
            <text
              x={0}
              y={0.25 * scaleUnit}
              textAnchor="middle"
              fontSize={0.75 * scaleUnit}
              fontWeight={800}
              fill="#ffffff"
            >
              {v.messages.length > 1 ? String(v.messages.length) : "!"}
            </text>
          </g>
        );
      })}
    </>
  );
});

export function LayoutCanvas25D({
  isFullScreenModal = false,
  onRegisterCancelActiveStep,
}: LayoutCanvas25DProps = {}) {
  const gridPatternId = useId().replace(/:/g, "");
  const majorGridPatternId = `${gridPatternId}-major`;
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragUndoPushedRef = useRef(false);
  const dragDeferredSolveRef = useRef(false);

  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const canvasTool = useAFSSStore((s) => s.canvasTool);
  const selectedCanvasNodeId = useAFSSStore((s) => s.selectedCanvasNodeId);
  const selectedCanvasEdgeId = useAFSSStore((s) => s.selectedCanvasEdgeId);
  const canvasSnapMode = useAFSSStore((s) => s.canvasSnapMode);
  const canvasShowFlowArrows = useAFSSStore((s) => s.canvasShowFlowArrows);
  const canvasShowPipeLabels = useAFSSStore((s) => s.canvasShowPipeLabels);
  const canvasShowSpatialFlags = useAFSSStore((s) => s.canvasShowSpatialFlags);
  const canvasShowCoverage = useAFSSStore((s) => s.canvasShowCoverage);
  const canvasUnderlay = useAFSSStore((s) => s.canvasUnderlay);
  const zoneCadMetaById = useAFSSStore((s) => s.zoneCadMetaById);
  const headCadMetaById = useAFSSStore((s) => s.headCadMetaById);
  const graphUndoStack = useAFSSStore((s) => s.graphUndoStack);
  const graphRedoStack = useAFSSStore((s) => s.graphRedoStack);

  const setCanvasTool = useAFSSStore((s) => s.setCanvasTool);
  const moveCanvasNode = useAFSSStore((s) => s.moveCanvasNode);
  const flushDeferredCanvasSolve = useAFSSStore(
    (s) => (s as typeof s & { flushDeferredCanvasSolve?: () => void }).flushDeferredCanvasSolve,
  );
  const addCanvasNode = useAFSSStore((s) => s.addCanvasNode);
  const addCanvasEdge = useAFSSStore((s) => s.addCanvasEdge);
  const setSelectedCanvasNodeId = useAFSSStore((s) => s.setSelectedCanvasNodeId);
  const setSelectedCanvasEdgeId = useAFSSStore((s) => s.setSelectedCanvasEdgeId);
  const pushCanvasUndoSnapshot = useAFSSStore((s) => s.pushCanvasUndoSnapshot);
  const undoCanvasGraphChange = useAFSSStore((s) => s.undoCanvasGraphChange);
  const redoCanvasGraphChange = useAFSSStore((s) => s.redoCanvasGraphChange);

  const graphNetwork = projectInput.network.kind === "graph" ? projectInput.network : null;
  const isGraph = graphNetwork !== null;
  const nodes: GraphNode[] = useMemo(() => (graphNetwork ? graphNetwork.nodes : []), [graphNetwork]);
  const edges: GraphEdge[] = useMemo(() => (graphNetwork ? graphNetwork.edges : []), [graphNetwork]);
  const boundaries: RoomPolygon[] = useMemo(
    () => (graphNetwork ? (graphNetwork.boundaries ?? []) : []),
    [graphNetwork],
  );

  const sceneBounds = useMemo(() => computeSceneBounds(nodes, boundaries), [nodes, boundaries]);
  const [viewBox, setViewBox] = useState<ViewBoxRect>(sceneBounds);
  const [hasUserCamera, setHasUserCamera] = useState(false);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [altKeyPressed, setAltKeyPressed] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const [dragState, setDragState] = useState<{
    mode: "NODE" | "PAN";
    nodeId?: string;
    panStartClient?: { x: number; y: number };
    panStartViewBox?: ViewBoxRect;
  } | null>(null);

  const [pendingPipeFromId, setPendingPipeFromId] = useState<string | null>(null);
  const [pointerWorld, setPointerWorld] = useState<{ xFt: number; yFt: number } | null>(null);
  const [underlayNaturalSize, setUnderlayNaturalSize] = useState<{
    dataUrl: string;
    widthPx: number;
    heightPx: number;
  } | null>(null);

  useEffect(() => {
    if (!isGraph) return;
    const el = stageContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize((prev) =>
          Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
            ? prev
            : { width: rect.width, height: rect.height },
        );
      }
    };
    updateSize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isGraph]);

  useEffect(() => {
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Alt") {
        setAltKeyPressed(true);
      }
    };
    const handleKeyUp = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Alt") {
        setAltKeyPressed(false);
      }
    };
    const handleBlur = () => {
      setAltKeyPressed(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  useEffect(() => {
    if (!canvasUnderlay?.dataUrl) {
      setUnderlayNaturalSize(null);
      return;
    }
    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (!cancelled && img.naturalWidth > 0 && img.naturalHeight > 0) {
        setUnderlayNaturalSize({
          dataUrl: canvasUnderlay.dataUrl,
          widthPx: img.naturalWidth,
          heightPx: img.naturalHeight,
        });
      }
    };
    img.src = canvasUnderlay.dataUrl;
    return () => {
      cancelled = true;
    };
  }, [canvasUnderlay?.dataUrl]);

  const activePendingPipeFromId = canvasTool === "DRAW_PIPE" ? pendingPipeFromId : null;

  const cancelActiveStep = useCallback(() => {
    if (activePendingPipeFromId !== null) {
      setPendingPipeFromId(null);
      return true;
    }
    if (isFullScreenModal && canvasTool !== "SELECT") {
      setCanvasTool("SELECT");
      return true;
    }
    return false;
  }, [activePendingPipeFromId, isFullScreenModal, canvasTool, setCanvasTool]);

  useEffect(() => {
    onRegisterCancelActiveStep?.(cancelActiveStep);
  }, [onRegisterCancelActiveStep, cancelActiveStep]);

  useEffect(() => {
    if (!activePendingPipeFromId) return;
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setPendingPipeFromId(null);
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [activePendingPipeFromId]);

  useEffect(() => {
    if (isFullScreenModal) return;
    const handleUndoRedoKeyDown = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable ||
        e.altKey
      ) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === "z") {
        if (e.shiftKey) {
          if (useAFSSStore.getState().graphRedoStack.length > 0) {
            e.preventDefault();
            redoCanvasGraphChange();
          }
        } else if (useAFSSStore.getState().graphUndoStack.length > 0) {
          e.preventDefault();
          undoCanvasGraphChange();
        }
      } else if (key === "y" && !e.shiftKey) {
        if (useAFSSStore.getState().graphRedoStack.length > 0) {
          e.preventDefault();
          redoCanvasGraphChange();
        }
      }
    };
    window.addEventListener("keydown", handleUndoRedoKeyDown);
    return () => window.removeEventListener("keydown", handleUndoRedoKeyDown);
  }, [isFullScreenModal, undoCanvasGraphChange, redoCanvasGraphChange]);

  const rawActiveViewBox = hasUserCamera ? viewBox : sceneBounds;
  const activeViewBox = useMemo(
    () =>
      stageSize.width > 0 && stageSize.height > 0
        ? syncViewBoxToContainerAspect(rawActiveViewBox, stageSize.width, stageSize.height)
        : rawActiveViewBox,
    [rawActiveViewBox, stageSize.width, stageSize.height],
  );
  const activeViewBoxRef = useRef(activeViewBox);
  activeViewBoxRef.current = activeViewBox;

  useEffect(() => {
    const svg = svgRef.current;
    if (!isGraph || !svg) return;
    const onNativeWheel = (e: globalThis.WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const vb = activeViewBoxRef.current;
      const cursorWorld = clientToSvgWorld(svg, e.clientX, e.clientY, vb);
      const factor = e.deltaY > 0 ? 1.15 : 0.87;
      setHasUserCamera(true);
      setViewBox(zoomViewBoxAtCursor(vb, cursorWorld, factor, MIN_VIEW_WIDTH_FT, MAX_VIEW_WIDTH_FT));
    };
    svg.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onNativeWheel);
  }, [isGraph]);

  const orderedNodes = useMemo(() => {
    const rank = (n: GraphNode) => {
      if (n.id === selectedCanvasNodeId || n.id === activePendingPipeFromId) return 3;
      if (n.kind === "RISER_BASE" || n.kind === "SUPPLY" || n.kind === "HYDRANT") return 0;
      if (n.kind === "RISER_TOP") return 2;
      return 1;
    };
    return [...nodes].sort((a, b) => rank(a) - rank(b));
  }, [nodes, selectedCanvasNodeId, activePendingPipeFromId]);
  const snapStepFt = getSnapStepFt(displayUnitSystem, canvasSnapMode);
  const gridStepFt = snapStepFt > 0 ? snapStepFt : displayUnitSystem === "SI" ? 0.5 / FT_TO_M : 1.0;

  const zoomBy = useCallback(
    (factor: number) => {
      setHasUserCamera(true);
      setViewBox((prev) => {
        const rawBase = hasUserCamera ? prev : sceneBounds;
        const base =
          stageSize.width > 0 && stageSize.height > 0
            ? syncViewBoxToContainerAspect(rawBase, stageSize.width, stageSize.height)
            : rawBase;
        const center: Point2DFt = {
          xFt: base.minX + base.width / 2,
          yFt: base.minY + base.height / 2,
        };
        return zoomViewBoxAtCursor(base, center, factor, MIN_VIEW_WIDTH_FT, MAX_VIEW_WIDTH_FT);
      });
    },
    [hasUserCamera, sceneBounds, stageSize.width, stageSize.height],
  );

  const handleFitView = useCallback(() => {
    setHasUserCamera(false);
    setViewBox(sceneBounds);
  }, [sceneBounds]);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const snapVertices = useMemo(() => {
    const pts: Point2DFt[] = [];
    for (const room of boundaries) {
      for (const v of room.verticesFt) {
        pts.push(v);
      }
    }
    return pts;
  }, [boundaries]);

  const pendingFromNode = activePendingPipeFromId ? nodeMap.get(activePendingPipeFromId) : undefined;
  const hoveredTargetNode =
    activePendingPipeFromId && hoveredNodeId && hoveredNodeId !== activePendingPipeFromId
      ? nodeMap.get(hoveredNodeId)
      : undefined;

  const snapResult = useMemo(() => {
    if (!pointerWorld) return null;
    return resolveSnappedPoint({
      rawWorld: pointerWorld,
      anchorWorld: pendingFromNode ? { xFt: pendingFromNode.xFt, yFt: pendingFromNode.yFt } : null,
      snapStepFt,
      altKeyPressed,
      snapVertices,
    });
  }, [pointerWorld, pendingFromNode, snapStepFt, altKeyPressed, snapVertices]);

  const coverageEval = useMemo(() => {
    if (!canvasShowCoverage || !isGraph) return null;
    return evaluateFloorplanCoverage({
      projectInput,
      lastResult,
      nodes,
      boundaries,
      zoneMetaById: zoneCadMetaById,
      headMetaById: headCadMetaById,
    });
  }, [
    canvasShowCoverage,
    isGraph,
    projectInput,
    lastResult,
    nodes,
    boundaries,
    zoneCadMetaById,
    headCadMetaById,
  ]);

  const unconnectedNodeIds = useMemo(() => {
    const connected = new Set<string>();
    for (const e of edges) {
      connected.add(e.fromNodeId);
      connected.add(e.toNodeId);
    }
    return nodes.filter((n) => !connected.has(n.id)).map((n) => n.id);
  }, [nodes, edges]);

  const hydraulicStepByEdgeId = useMemo(() => {
    const map = new Map<string, NonNullable<typeof lastResult.payload>["hydraulicSteps"][number]>();
    for (const row of lastResult.payload?.hydraulicSteps ?? []) {
      map.set(row.edgeId, row);
    }
    return map;
  }, [lastResult]);

  const groupedViolations = useMemo(() => {
    const map = new Map<
      string,
      {
        elementId: string;
        messages: string[];
        hasError: boolean;
      }
    >();
    const installedViolations = evaluateInstalledSpatialViolations(
      projectInput,
      headCadMetaById,
      lastResult.payload?.spatialViolations ?? [],
    );
    for (const v of installedViolations) {
      const existing = map.get(v.elementId);
      if (existing) {
        existing.messages.push(v.message);
        if (v.severity === "ERROR") existing.hasError = true;
      } else {
        map.set(v.elementId, {
          elementId: v.elementId,
          messages: [v.message],
          hasError: v.severity === "ERROR",
        });
      }
    }
    return Array.from(map.values());
  }, [lastResult, projectInput, headCadMetaById]);

  const flaggedRoomIds = useMemo(() => {
    const set = new Set<string>();
    const installedViolations = evaluateInstalledSpatialViolations(
      projectInput,
      headCadMetaById,
      lastResult.payload?.spatialViolations ?? [],
    );
    for (const v of installedViolations) {
      set.add(v.elementId);
    }
    return set;
  }, [lastResult, projectInput, headCadMetaById]);

  const handlePlaceNodeAt = (rawXFt: number, rawYFt: number, altKey: boolean) => {
    const snapped = resolveSnappedPoint({
      rawWorld: { xFt: rawXFt, yFt: rawYFt },
      snapStepFt,
      altKeyPressed: altKey,
      snapVertices,
    });
    const xFt = snapped.snappedWorld.xFt;
    const yFt = snapped.snappedWorld.yFt;

    const defaultSprinklerZ =
      boundaries[0]?.ceilingHeightFt ?? nodes.find((n) => n.kind === "SPRINKLER")?.zFt ?? 12;

    if (canvasTool === "ADD_SPRINKLER") {
      addCanvasNode({
        kind: "SPRINKLER",
        xFt,
        yFt,
        zFt: defaultSprinklerZ,
        kFactor: projectInput.kFactor,
      });
    } else if (canvasTool === "ADD_JUNCTION") {
      const defaultJuncZ = nodes.find((n) => n.kind === "JUNCTION")?.zFt ?? defaultSprinklerZ;
      addCanvasNode({
        kind: "JUNCTION",
        xFt,
        yFt,
        zFt: defaultJuncZ,
      });
    } else if (canvasTool === "ADD_STANDPIPE") {
      addCanvasNode({
        kind: "STANDPIPE_OUTLET",
        label: "Standpipe Hose Valve",
        xFt,
        yFt,
        zFt: projectInput.standpipe?.topOutletElevFt ?? defaultSprinklerZ,
        minOperatingPressurePsi: projectInput.standpipe?.topOutletResidualPsi ?? 100,
      });
    } else if (canvasTool === "ADD_PUMP_ROOM") {
      addCanvasNode({
        kind: "PUMP_ROOM",
        label: "Fire Pump Room",
        xFt,
        yFt,
        zFt: 0,
      });
    } else if (canvasTool === "ADD_CISTERN") {
      addCanvasNode({
        kind: "CISTERN",
        label: "Water Storage Cistern",
        xFt,
        yFt,
        zFt: 0,
      });
    }
  };

  const handleSvgPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!isGraph) return;
    if (e.altKey !== altKeyPressed) {
      setAltKeyPressed(e.altKey);
    }
    const world =
      Number.isFinite(e.clientX) && Number.isFinite(e.clientY)
        ? clientToSvgWorld(svgRef.current, e.clientX, e.clientY, activeViewBox)
        : {
            xFt: activeViewBox.minX + activeViewBox.width / 2,
            yFt: activeViewBox.minY + activeViewBox.height / 2,
          };
    if (Number.isFinite(world.xFt) && Number.isFinite(world.yFt)) {
      setPointerWorld(world);
    }

    if (
      canvasTool === "ADD_SPRINKLER" ||
      canvasTool === "ADD_JUNCTION" ||
      canvasTool === "ADD_STANDPIPE" ||
      canvasTool === "ADD_PUMP_ROOM" ||
      canvasTool === "ADD_CISTERN"
    ) {
      handlePlaceNodeAt(world.xFt, world.yFt, e.altKey || altKeyPressed);
      return;
    }

    if (canvasTool === "SELECT") {
      setSelectedCanvasNodeId(null);
      setSelectedCanvasEdgeId(null);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDragState({
        mode: "PAN",
        panStartClient: { x: e.clientX, y: e.clientY },
        panStartViewBox: activeViewBox,
      });
    } else if (canvasTool === "DRAW_PIPE") {
      setPendingPipeFromId(null);
    }
  };

  const handleSvgPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const effectiveAlt = e.altKey || altKeyPressed;
    if (e.altKey !== altKeyPressed && e.altKey) {
      setAltKeyPressed(true);
    }
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    const world = clientToSvgWorld(svgRef.current, e.clientX, e.clientY, activeViewBox);
    if (!Number.isFinite(world.xFt) || !Number.isFinite(world.yFt)) return;
    setPointerWorld(world);

    if (!dragState) return;
    if ((e.buttons & 1) === 0) {
      if (dragState.mode === "NODE" || dragDeferredSolveRef.current) {
        dragDeferredSolveRef.current = false;
        flushDeferredCanvasSolve?.();
      }
      dragUndoPushedRef.current = false;
      setDragState(null);
      return;
    }

    if (dragState.mode === "NODE" && dragState.nodeId) {
      const snapped = resolveSnappedPoint({
        rawWorld: world,
        snapStepFt,
        altKeyPressed: effectiveAlt,
        snapVertices,
      });
      const draggedNode = nodeMap.get(dragState.nodeId);
      if (
        draggedNode &&
        (Math.abs(snapped.snappedWorld.xFt - draggedNode.xFt) > 1e-6 ||
          Math.abs(snapped.snappedWorld.yFt - draggedNode.yFt) > 1e-6)
      ) {
        if (!dragUndoPushedRef.current) {
          pushCanvasUndoSnapshot();
          dragUndoPushedRef.current = true;
        }
        dragDeferredSolveRef.current = true;
        (moveCanvasNode as MoveCanvasNodeWithDefer)(
          dragState.nodeId,
          snapped.snappedWorld.xFt,
          snapped.snappedWorld.yFt,
          undefined,
          true,
        );
      }
    } else if (
      dragState.mode === "PAN" &&
      dragState.panStartClient &&
      dragState.panStartViewBox &&
      svgRef.current
    ) {
      const dxPx = e.clientX - dragState.panStartClient.x;
      const dyPx = e.clientY - dragState.panStartClient.y;
      const { dxFt, dyFt } = clientDeltaToWorldDelta(svgRef.current, dxPx, dyPx, dragState.panStartViewBox);
      setHasUserCamera(true);
      setViewBox({
        ...dragState.panStartViewBox,
        minX: dragState.panStartViewBox.minX - dxFt,
        minY: dragState.panStartViewBox.minY - dyFt,
      });
    }
  };

  const handleSvgPointerUp = () => {
    if (dragState?.mode === "NODE" || dragDeferredSolveRef.current) {
      dragDeferredSolveRef.current = false;
      flushDeferredCanvasSolve?.();
    }
    dragUndoPushedRef.current = false;
    setDragState(null);
  };

  const handleNodePointerDown = useCallback(
    (e: ReactPointerEvent<SVGGElement>, node: GraphNode) => {
      e.stopPropagation();
      if (canvasTool === "DRAW_PIPE") {
        if (!activePendingPipeFromId) {
          setPendingPipeFromId(node.id);
          setSelectedCanvasNodeId(node.id);
        } else if (activePendingPipeFromId !== node.id) {
          addCanvasEdge(activePendingPipeFromId, node.id);
          setPendingPipeFromId(null);
        } else {
          setPendingPipeFromId(null);
        }
        return;
      }

      if (canvasTool === "SELECT") {
        setSelectedCanvasNodeId(node.id);
        setSelectedCanvasEdgeId(null);
        setHasUserCamera(true);
        setViewBox(activeViewBoxRef.current);
        dragUndoPushedRef.current = false;
        dragDeferredSolveRef.current = false;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setDragState({ mode: "NODE", nodeId: node.id });
      }
    },
    [canvasTool, activePendingPipeFromId, addCanvasEdge, setSelectedCanvasNodeId, setSelectedCanvasEdgeId],
  );

  const handleNodeClick = useCallback(
    (e: ReactMouseEvent<SVGGElement>, node: GraphNode) => {
      e.stopPropagation();
      if (canvasTool === "SELECT") {
        setSelectedCanvasNodeId(node.id);
        setSelectedCanvasEdgeId(null);
      }
    },
    [canvasTool, setSelectedCanvasNodeId, setSelectedCanvasEdgeId],
  );

  const handleNodeKeyDown = useCallback(
    (e: ReactKeyboardEvent<SVGGElement>, node: GraphNode) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        if (canvasTool === "DRAW_PIPE") {
          if (!activePendingPipeFromId) {
            setPendingPipeFromId(node.id);
            setSelectedCanvasNodeId(node.id);
          } else if (activePendingPipeFromId !== node.id) {
            addCanvasEdge(activePendingPipeFromId, node.id);
            setPendingPipeFromId(null);
          } else {
            setPendingPipeFromId(null);
          }
        } else {
          setSelectedCanvasNodeId(node.id);
          setSelectedCanvasEdgeId(null);
        }
        return;
      }

      const nudgeStep = snapStepFt > 0 ? snapStepFt : displayUnitSystem === "SI" ? 0.5 / FT_TO_M : 1.0;
      let dx = 0;
      let dy = 0;
      if (e.key === "ArrowLeft") dx = -nudgeStep;
      else if (e.key === "ArrowRight") dx = nudgeStep;
      else if (e.key === "ArrowUp") dy = -nudgeStep;
      else if (e.key === "ArrowDown") dy = nudgeStep;
      else return;

      e.preventDefault();
      e.stopPropagation();
      setSelectedCanvasNodeId(node.id);
      const nextX = snapCoordFt(node.xFt + dx, snapStepFt);
      const nextY = snapCoordFt(node.yFt + dy, snapStepFt);
      moveCanvasNode(node.id, nextX, nextY);
    },
    [
      canvasTool,
      activePendingPipeFromId,
      addCanvasEdge,
      setSelectedCanvasNodeId,
      setSelectedCanvasEdgeId,
      snapStepFt,
      displayUnitSystem,
      moveCanvasNode,
    ],
  );

  const handleSelectEdge = useCallback(
    (edgeId: string) => {
      setSelectedCanvasEdgeId(edgeId);
      setSelectedCanvasNodeId(null);
    },
    [setSelectedCanvasEdgeId, setSelectedCanvasNodeId],
  );

  const handleNodeHoverStart = useCallback((nodeId: string) => {
    setHoveredNodeId(nodeId);
  }, []);

  const handleNodeHoverEnd = useCallback((nodeId: string) => {
    setHoveredNodeId((prev) => (prev === nodeId ? null : prev));
  }, []);

  // Scale stroke/label sizes relative to viewBox width so canvas stays crisp across zoom levels
  const scaleUnit = Math.max(0.25, activeViewBox.width / 80);
  const hideDenseLabels = nodes.length > 40 && activeViewBox.width > 120;

  const equipment = lastResult.payload?.equipment;
  const cisternDimensions = lastResult.payload?.cisternDimensions;
  const reducerCallouts = useMemo(() => lastResult.payload?.reducerCallouts ?? [], [lastResult]);

  if (!isGraph) {
    return (
      <section
        data-testid="layout-canvas-25d"
        aria-label="2.5D Hydraulic Layout Canvas"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #cbd5e1",
          borderRadius: "10px",
          padding: "24px",
          textAlign: "center",
          color: "#475569",
          fontSize: "13px",
        }}
      >
        Switch to Graph mode or open the 2.5D Canvas from the workspace to edit nodes, pipes, and room
        polygons spatially.
      </section>
    );
  }

  const underlayWidthPx =
    canvasUnderlay && underlayNaturalSize?.dataUrl === canvasUnderlay.dataUrl
      ? underlayNaturalSize.widthPx
      : 800;
  const underlayHeightPx =
    canvasUnderlay && underlayNaturalSize?.dataUrl === canvasUnderlay.dataUrl
      ? underlayNaturalSize.heightPx
      : 600;

  const isPlacementTool =
    canvasTool === "ADD_SPRINKLER" ||
    canvasTool === "ADD_JUNCTION" ||
    canvasTool === "ADD_STANDPIPE" ||
    canvasTool === "ADD_PUMP_ROOM" ||
    canvasTool === "ADD_CISTERN";
  const snappedCursor = snapResult?.snappedWorld ?? null;
  const snapGuideDeltaFt =
    pointerWorld && snappedCursor
      ? Math.hypot(snappedCursor.xFt - pointerWorld.xFt, snappedCursor.yFt - pointerWorld.yFt)
      : 0;

  const rubberBandTarget = pendingFromNode
    ? hoveredTargetNode
      ? {
          xFt: hoveredTargetNode.xFt,
          yFt: hoveredTargetNode.yFt,
          zFt: hoveredTargetNode.zFt,
          node: hoveredTargetNode,
        }
      : snappedCursor
        ? {
            xFt: snappedCursor.xFt,
            yFt: snappedCursor.yFt,
            zFt: pendingFromNode.zFt,
            node: undefined,
          }
        : null
    : null;

  const rubberBandMetrics =
    pendingFromNode && rubberBandTarget
      ? (() => {
          const len3d = compute3DSegmentLengthFt(pendingFromNode, {
            ...pendingFromNode,
            xFt: rubberBandTarget.xFt,
            yFt: rubberBandTarget.yFt,
            zFt: rubberBandTarget.zFt,
          });
          const dx = rubberBandTarget.xFt - pendingFromNode.xFt;
          const dy = rubberBandTarget.yFt - pendingFromNode.yFt;
          const angleDeg = Math.hypot(dx, dy) > 1e-6 ? ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360 : 0;
          const dzFt = rubberBandTarget.zFt - pendingFromNode.zFt;
          const group = inferRubberBandGroup(pendingFromNode, rubberBandTarget.node, dzFt);
          const dzText =
            Math.abs(dzFt) >= 0.05
              ? `${dzFt > 0 ? "↑ +" : "↓ -"}${formatLength(Math.abs(dzFt), displayUnitSystem)}`
              : `Δz ${formatLength(0, displayUnitSystem)}`;
          const label = `${formatLength(len3d, displayUnitSystem)} · ${angleDeg.toFixed(0)}° · ${group} · ${dzText}`;
          return { len3d, angleDeg, dzFt, group, label };
        })()
      : null;

  return (
    <section
      data-testid="layout-canvas-25d"
      aria-label="2.5D Hydraulic Layout Canvas"
      style={{
        position: "relative",
        backgroundColor: "#f8fafc",
        border: isFullScreenModal ? "none" : "1px solid #cbd5e1",
        borderRadius: isFullScreenModal ? "0px" : "10px",
        overflow: "hidden",
        minHeight: isFullScreenModal ? 0 : "520px",
        height: isFullScreenModal ? "100%" : undefined,
        flex: isFullScreenModal ? "1 1 0%" : undefined,
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Corner Camera & Status HUD Overlay */}
      <div
        style={{
          position: "absolute",
          top: "10px",
          right: "10px",
          zIndex: 10,
          display: "flex",
          alignItems: "center",
          gap: "4px",
          backgroundColor: "rgba(255, 255, 255, 0.94)",
          border: "1px solid #cbd5e1",
          borderRadius: "8px",
          padding: "4px",
          boxShadow: "0 2px 6px rgba(15, 23, 42, 0.1)",
        }}
      >
        <button
          type="button"
          data-testid="btn-canvas-zoom-in"
          aria-label="Zoom In"
          onClick={() => zoomBy(0.8)}
          style={{
            padding: "4px 9px",
            fontSize: "13px",
            fontWeight: 700,
            border: "1px solid #cbd5e1",
            borderRadius: "5px",
            backgroundColor: "#ffffff",
            color: "#0f172a",
            cursor: "pointer",
          }}
        >
          +
        </button>
        <button
          type="button"
          data-testid="btn-canvas-zoom-out"
          aria-label="Zoom Out"
          onClick={() => zoomBy(1.25)}
          style={{
            padding: "4px 9px",
            fontSize: "13px",
            fontWeight: 700,
            border: "1px solid #cbd5e1",
            borderRadius: "5px",
            backgroundColor: "#ffffff",
            color: "#0f172a",
            cursor: "pointer",
          }}
        >
          -
        </button>
        <button
          type="button"
          data-testid="btn-canvas-zoom-fit"
          onClick={handleFitView}
          style={{
            padding: "4px 9px",
            fontSize: "12px",
            fontWeight: 600,
            border: "1px solid #cbd5e1",
            borderRadius: "5px",
            backgroundColor: "#ffffff",
            color: "#0f172a",
            cursor: "pointer",
          }}
        >
          Fit View
        </button>
      </div>

      {/* Floating Canvas Undo Toast (Top-left when deletions can be undone) */}
      {graphUndoStack.length > 0 ? (
        <output
          data-testid="canvas-undo-toast"
          style={{
            position: "absolute",
            top: "10px",
            left: "10px",
            zIndex: 15,
            display: "flex",
            alignItems: "center",
            gap: "8px",
            backgroundColor: "#0f172a",
            color: "#f8fafc",
            border: "1px solid #334155",
            borderRadius: "8px",
            padding: "6px 10px",
            fontSize: "12px",
            boxShadow: "0 4px 12px rgba(15, 23, 42, 0.2)",
          }}
        >
          <span>Deleted graph item</span>
          <button
            type="button"
            data-testid="btn-canvas-undo"
            onClick={undoCanvasGraphChange}
            style={{
              padding: "3px 8px",
              borderRadius: "5px",
              border: "1px solid #38bdf8",
              backgroundColor: "#e0f2fe",
              color: "#0c4a6e",
              fontWeight: 700,
              fontSize: "11px",
              cursor: "pointer",
            }}
          >
            Undo (Ctrl+Z)
          </button>
        </output>
      ) : null}

      {/* Bottom-left coordinate & pipe-draw helper pill */}
      <div
        style={{
          position: "absolute",
          bottom: "10px",
          left: "10px",
          zIndex: 10,
          pointerEvents: "none",
          display: "flex",
          flexDirection: "column",
          gap: "4px",
        }}
      >
        {unconnectedNodeIds.length > 0 ? (
          <div
            data-testid="canvas-topology-hint"
            style={{
              backgroundColor: "#fef3c7",
              color: "#92400e",
              border: "1px solid #f59e0b",
              borderRadius: "6px",
              padding: "3px 9px",
              fontSize: "11px",
              fontWeight: 600,
            }}
          >
            ⚠ Unconnected: {unconnectedNodeIds.slice(0, 3).join(", ")}
            {unconnectedNodeIds.length > 3 ? ` (+${unconnectedNodeIds.length - 3})` : ""} — use Draw Pipe to
            connect
          </div>
        ) : null}
        <div
          style={{
            backgroundColor: "rgba(15, 23, 42, 0.85)",
            color: "#f8fafc",
            borderRadius: "6px",
            padding: "4px 10px",
            fontSize: "11px",
            fontFamily: "var(--afss-font-mono)",
          }}
        >
          {pendingFromNode
            ? `Pipe start: ${pendingFromNode.id} — click target node (Esc to cancel)`
            : pointerWorld && snappedCursor
              ? `X: ${formatLength(snappedCursor.xFt, displayUnitSystem)} · Y: ${formatLength(snappedCursor.yFt, displayUnitSystem)}${altKeyPressed ? " · ALT FREE" : ""}`
              : `Grid: ${canvasSnapMode === "FREE" ? "Free" : formatLength(gridStepFt, displayUnitSystem)}`}
        </div>
      </div>

      <div
        ref={stageContainerRef}
        className={isFullScreenModal ? "afss-cad-stage-viewport" : undefined}
        style={
          isFullScreenModal
            ? undefined
            : { position: "relative", width: "100%", height: "540px", flex: "1 1 0%" }
        }
      >
        <svg
          ref={svgRef}
          data-testid="canvas-25d-svg"
          aria-label="Interactive 2.5D Fire Sprinkler Network Layout"
          viewBox={`${activeViewBox.minX} ${activeViewBox.minY} ${activeViewBox.width} ${activeViewBox.height}`}
          preserveAspectRatio="xMidYMid meet"
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
          onPointerLeave={() => {
            setPointerWorld(null);
            setHoveredNodeId(null);
          }}
          style={{
            width: "100%",
            height: isFullScreenModal ? "100%" : "540px",
            display: "block",
            touchAction: "none",
            cursor: canvasTool === "SELECT" ? (dragState ? "grabbing" : "grab") : "crosshair",
            userSelect: "none",
          }}
        >
          <title>Interactive 2.5D Fire Sprinkler Network Layout</title>
          <defs>
            <marker
              id="afss-flow-arrow-head"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0369a1" />
            </marker>

            <pattern id={gridPatternId} width={gridStepFt} height={gridStepFt} patternUnits="userSpaceOnUse">
              <path
                d={`M ${gridStepFt} 0 L 0 0 0 ${gridStepFt}`}
                fill="none"
                stroke="#e2e8f0"
                strokeWidth={0.05 * scaleUnit}
              />
            </pattern>

            <pattern
              id={majorGridPatternId}
              width={gridStepFt * 5}
              height={gridStepFt * 5}
              patternUnits="userSpaceOnUse"
            >
              <rect width={gridStepFt * 5} height={gridStepFt * 5} fill={`url(#${gridPatternId})`} />
              <path
                d={`M ${gridStepFt * 5} 0 L 0 0 0 ${gridStepFt * 5}`}
                fill="none"
                stroke="#cbd5e1"
                strokeWidth={0.09 * scaleUnit}
              />
            </pattern>

            {boundaries.map((room) => (
              <clipPath key={`clip-${room.id}`} id={`${gridPatternId}-zone-clip-${room.id}`}>
                <polygon points={room.verticesFt.map((v) => `${v.xFt},${v.yFt}`).join(" ")} />
              </clipPath>
            ))}
          </defs>

          {/* Adaptive Snap Grid Background */}
          <rect
            x={activeViewBox.minX - activeViewBox.width}
            y={activeViewBox.minY - activeViewBox.height}
            width={activeViewBox.width * 3}
            height={activeViewBox.height * 3}
            fill={canvasSnapMode === "FREE" ? "#f8fafc" : `url(#${majorGridPatternId})`}
            pointerEvents="none"
          />

          {/* Optional Client-Side Floorplan Underlay */}
          {canvasUnderlay ? (
            <image
              data-testid="canvas-underlay-image"
              href={canvasUnderlay.dataUrl}
              x={canvasUnderlay.offsetXFt}
              y={canvasUnderlay.offsetYFt}
              width={Math.max(1, underlayWidthPx * canvasUnderlay.scaleFtPerPx)}
              height={Math.max(1, underlayHeightPx * canvasUnderlay.scaleFtPerPx)}
              opacity={canvasUnderlay.opacity}
              preserveAspectRatio="none"
              style={{ pointerEvents: "none" }}
            />
          ) : null}

          {/* Room Boundary Polygons */}
          <BoundariesLayer
            boundaries={boundaries}
            scaleUnit={scaleUnit}
            displayUnitSystem={displayUnitSystem}
            canvasShowSpatialFlags={canvasShowSpatialFlags}
            flaggedRoomIds={flaggedRoomIds}
          />

          {/* Sprinkler Coverage Overlay (OFF by default) */}
          {canvasShowCoverage && coverageEval ? (
            <CoverageLayer
              coverageEval={coverageEval}
              boundaries={boundaries}
              gridPatternId={gridPatternId}
              scaleUnit={scaleUnit}
            />
          ) : null}

          {/* Rubber-band line + live pill while drawing a pipe */}
          {pendingFromNode && rubberBandTarget && rubberBandMetrics ? (
            <g data-testid="canvas-pipe-rubberband" pointerEvents="none">
              <line
                x1={pendingFromNode.xFt}
                y1={pendingFromNode.yFt}
                x2={rubberBandTarget.xFt}
                y2={rubberBandTarget.yFt}
                stroke="#0284c7"
                strokeWidth={0.22 * scaleUnit}
                strokeDasharray={`${0.5 * scaleUnit} ${0.3 * scaleUnit}`}
              />
              <g
                transform={`translate(${(pendingFromNode.xFt + rubberBandTarget.xFt) * 0.5}, ${(pendingFromNode.yFt + rubberBandTarget.yFt) * 0.5 - 1.25 * scaleUnit})`}
              >
                <rect
                  x={-Math.max(7, rubberBandMetrics.label.length * 0.24) * scaleUnit}
                  y={-0.9 * scaleUnit}
                  width={Math.max(14, rubberBandMetrics.label.length * 0.48) * scaleUnit}
                  height={1.3 * scaleUnit}
                  rx={0.28 * scaleUnit}
                  fill="#0f172a"
                  stroke="#38bdf8"
                  strokeWidth={0.08 * scaleUnit}
                />
                <text
                  x={0}
                  y={0}
                  textAnchor="middle"
                  fontSize={0.74 * scaleUnit}
                  fontWeight={700}
                  fill="#f8fafc"
                >
                  {rubberBandMetrics.label}
                </text>
              </g>
            </g>
          ) : null}

          {/* Pipe Edges */}
          <EdgesLayer
            edges={edges}
            nodeMap={nodeMap}
            selectedCanvasEdgeId={selectedCanvasEdgeId}
            hydraulicStepByEdgeId={hydraulicStepByEdgeId}
            scaleUnit={scaleUnit}
            displayUnitSystem={displayUnitSystem}
            canvasShowFlowArrows={canvasShowFlowArrows}
            canvasShowPipeLabels={canvasShowPipeLabels}
            hideDenseLabels={hideDenseLabels}
            onSelectEdge={handleSelectEdge}
          />

          {/* Reducer Callout Markers */}
          <ReducerCalloutsLayer reducerCallouts={reducerCallouts} nodeMap={nodeMap} scaleUnit={scaleUnit} />

          {/* Graph Nodes */}
          <NodesLayer
            orderedNodes={orderedNodes}
            selectedCanvasNodeId={selectedCanvasNodeId}
            activePendingPipeFromId={activePendingPipeFromId}
            scaleUnit={scaleUnit}
            displayUnitSystem={displayUnitSystem}
            equipment={equipment}
            cisternDimensions={cisternDimensions}
            headCadMetaById={headCadMetaById}
            canvasTool={canvasTool}
            hideDenseLabels={hideDenseLabels}
            onNodePointerDown={handleNodePointerDown}
            onNodeHoverStart={handleNodeHoverStart}
            onNodeHoverEnd={handleNodeHoverEnd}
            onNodeClick={handleNodeClick}
            onNodeKeyDown={handleNodeKeyDown}
          />

          {/* Real-Time Spatial Red-Flag Badges */}
          {canvasShowSpatialFlags ? (
            <SpatialFlagsLayer
              groupedViolations={groupedViolations}
              nodeMap={nodeMap}
              boundaries={boundaries}
              scaleUnit={scaleUnit}
            />
          ) : null}

          {/* Ghost Placement Reticle */}
          {isPlacementTool && snappedCursor ? (
            <g
              data-testid="canvas-placement-ghost"
              transform={`translate(${snappedCursor.xFt}, ${snappedCursor.yFt})`}
              pointerEvents="none"
              opacity={0.78}
            >
              <circle
                cx={0}
                cy={0}
                r={0.95 * scaleUnit}
                fill="rgba(2, 132, 199, 0.14)"
                stroke="#0369a1"
                strokeWidth={0.14 * scaleUnit}
                strokeDasharray={`${0.3 * scaleUnit} ${0.2 * scaleUnit}`}
              />
              <line
                x1={-0.65 * scaleUnit}
                y1={0}
                x2={0.65 * scaleUnit}
                y2={0}
                stroke="#0369a1"
                strokeWidth={0.1 * scaleUnit}
              />
              <line
                x1={0}
                y1={-0.65 * scaleUnit}
                x2={0}
                y2={0.65 * scaleUnit}
                stroke="#0369a1"
                strokeWidth={0.1 * scaleUnit}
              />
              <text
                x={0}
                y={-1.25 * scaleUnit}
                textAnchor="middle"
                fontSize={0.75 * scaleUnit}
                fontWeight={700}
                fill="#0c4a6e"
                paintOrder="stroke"
                stroke="#ffffff"
                strokeWidth={0.22 * scaleUnit}
              >
                {getPlacementGhostLabel(canvasTool)}
              </text>
            </g>
          ) : null}

          {/* Dotted Snap-Projection Guide */}
          {pointerWorld && snappedCursor && snapGuideDeltaFt > 0.001 ? (
            <g pointerEvents="none">
              <line
                data-testid="canvas-snap-guide"
                x1={pointerWorld.xFt}
                y1={pointerWorld.yFt}
                x2={snappedCursor.xFt}
                y2={snappedCursor.yFt}
                stroke="#b45309"
                strokeWidth={0.12 * scaleUnit}
                strokeDasharray={`${0.3 * scaleUnit} ${0.22 * scaleUnit}`}
              />
              <circle
                cx={snappedCursor.xFt}
                cy={snappedCursor.yFt}
                r={0.34 * scaleUnit}
                fill="none"
                stroke="#b45309"
                strokeWidth={0.12 * scaleUnit}
              />
            </g>
          ) : null}

          {/* Raw-Cursor CAD Crosshair */}
          {pointerWorld ? (
            <g data-testid="canvas-raw-crosshair" pointerEvents="none">
              <line
                x1={activeViewBox.minX}
                y1={pointerWorld.yFt}
                x2={activeViewBox.minX + activeViewBox.width}
                y2={pointerWorld.yFt}
                stroke="#475569"
                strokeOpacity={0.45}
                strokeWidth={0.08 * scaleUnit}
              />
              <line
                x1={pointerWorld.xFt}
                y1={activeViewBox.minY}
                x2={pointerWorld.xFt}
                y2={activeViewBox.minY + activeViewBox.height}
                stroke="#475569"
                strokeOpacity={0.45}
                strokeWidth={0.08 * scaleUnit}
              />
              <circle
                data-testid="canvas-raw-crosshair-dot"
                cx={pointerWorld.xFt}
                cy={pointerWorld.yFt}
                r={0.28 * scaleUnit}
                fill="#0f172a"
                stroke="#ffffff"
                strokeWidth={0.09 * scaleUnit}
              />
            </g>
          ) : null}
        </svg>
      </div>
    </section>
  );
}
