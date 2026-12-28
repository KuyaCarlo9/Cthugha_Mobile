import { Lock, Trash2, X } from "lucide-react";
import {
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { ftToM, mToFt } from "../../../engine/units";
import type {
  CanvasEquipmentMarker,
  CanvasEquipmentMarkerKind,
  GraphEdge,
  GraphNode,
  NominalPipeSize,
  RoomPolygon,
} from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import {
  evaluateFloorplanCoverage,
  evaluateInstalledSpatialViolations,
} from "../../canvas/sprinklerCoverage";
import {
  type ViewBoxRect,
  clientToSvgWorld,
  computePolygonCentroid,
  isPointInPolygon2D,
} from "../../canvas/svgPointerMath";
import type { EquipmentPlacementTool } from "./EquipmentPaletteSheet";
import { computePipeHangerMarkers, getNfpa170EquipmentMeta } from "./fireProtectionOverlayMath";
import {
  type ClientPoint,
  computePanViewBox,
  computePinchZoomViewBox,
  computeWheelZoomViewBox,
  computeZoomPercent,
  hasExceededTapThreshold,
} from "./touchCanvasGestures";

export type SprinklerCanvasTool = "SELECT" | "PLACE_HEAD" | "DRAW_PIPE" | EquipmentPlacementTool;

export interface MobileSprinklerCanvasHandle {
  fit: () => void;
}

export interface MobileSprinklerCanvasProps {
  floorId: string;
  mode: "AUTO" | "MANUAL";
  activeTool?: SprinklerCanvasTool;
  onToolChange?: (tool: SprinklerCanvasTool) => void;
  showFittings?: boolean;
  selectedMarkerId?: string | null;
  onSelectMarker?: (markerId: string | null) => void;
}

const NOMINAL_SIZES: readonly NominalPipeSize[] = [
  "1",
  "1-1/4",
  "1-1/2",
  "2",
  "2-1/2",
  "3",
  "4",
  "6",
  "8",
  "10",
];

const DN_LABEL_BY_IN: Record<string, string> = {
  "1": "Ø25mm",
  "1-1/4": "Ø32mm",
  "1-1/2": "Ø40mm",
  "2": "Ø50mm",
  "2-1/2": "Ø65mm",
  "3": "Ø80mm",
  "4": "Ø100mm",
  "6": "Ø150mm",
  "8": "Ø200mm",
  "10": "Ø250mm",
};

const EDGE_COLORS: Record<string, string> = {
  RISER: "#dc2626",
  FEED_MAIN: "#7c3aed",
  CROSS_MAIN: "#0284c7",
};

const INFRA_SHORT_LABELS: Record<string, string> = {
  PUMP_ROOM: "PUMP",
  CISTERN: "CISTERN",
  STANDPIPE_OUTLET: "FHC",
  RISER_TOP: "R",
  RISER_BASE: "R",
  SUPPLY: "SUP",
  HYDRANT: "FH",
  JUNCTION: "J",
};

const MARKER_SHORT_LABELS: Record<CanvasEquipmentMarkerKind, string> = {
  FDC_SIAMESE: "FDC",
  FCV_ASSEMBLY: "FCV",
  TEST_DRAIN: "ITV",
};

const TOOL_TO_EQUIPMENT: Partial<
  Record<
    EquipmentPlacementTool,
    | { storage: "node"; kind: "PUMP_ROOM" | "CISTERN" | "STANDPIPE_OUTLET" | "JUNCTION"; label: string }
    | { storage: "marker"; kind: CanvasEquipmentMarkerKind; label: string }
  >
> = {
  PLACE_PUMP_ROOM: { storage: "node", kind: "PUMP_ROOM", label: "Pump Rm" },
  PLACE_CISTERN: { storage: "node", kind: "CISTERN", label: "Cistern" },
  PLACE_STANDPIPE_OUTLET: { storage: "node", kind: "STANDPIPE_OUTLET", label: "FHC" },
  PLACE_JUNCTION: { storage: "node", kind: "JUNCTION", label: "Junction" },
  PLACE_FDC_SIAMESE: { storage: "marker", kind: "FDC_SIAMESE", label: "FDC" },
  PLACE_FCV_ASSEMBLY: { storage: "marker", kind: "FCV_ASSEMBLY", label: "FCV" },
  PLACE_TEST_DRAIN: { storage: "marker", kind: "TEST_DRAIN", label: "ITV" },
};

const rank = (n: string) => Math.max(0, NOMINAL_SIZES.indexOf(n as NominalPipeSize)) * 0.35 + 1;
const snap = (v: number, s: number) => Math.round(Math.round(v / s) * s * 100) / 100;
const fmtLen = (ft: number, sys: "SI" | "US") =>
  sys === "SI" ? `${ftToM(ft).toFixed(2)} m` : `${ft.toFixed(1)} ft`;
const fmtPipeLabel = (nom: string, sys: "SI" | "US") =>
  sys === "SI" ? (DN_LABEL_BY_IN[nom] ?? `${nom}"`) : `${nom}"`;
const pts = (a: Array<{ xFt: number; yFt: number }>) => a.map((p) => `${p.xFt},${p.yFt}`).join(" ");
const eCol = (e: GraphEdge) => EDGE_COLORS[e.group] ?? (rank(e.nominalIn) >= 1.7 ? "#2563eb" : "#0f766e");
const hazTag = (k: string) => (k === "STORAGE_OVER_12FT" ? "STG>12'" : k === "EXCLUDED" ? "EXCLUDED" : k);

function fitBox(rooms: RoomPolygon[], nodes: GraphNode[], markers: CanvasEquipmentMarker[]): ViewBoxRect {
  const roomVerts = rooms.flatMap((r) => r.verticesFt);
  const all = [...roomVerts, ...nodes, ...markers];
  if (!all.length) return { minX: -12, minY: -10, width: 72, height: 52 };
  const xs = all.map((p) => p.xFt);
  const ys = all.map((p) => p.yFt);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const spanX = Math.max(24, x1 - x0);
  const spanY = Math.max(20, y1 - y0);
  const padX = Math.max(10, spanX * 0.14);
  const railPadX = Math.max(14, spanX * 0.28);
  const padY = Math.max(10, spanY * 0.18);
  const roomMinX = roomVerts.length ? Math.min(...roomVerts.map((p) => p.xFt)) : x0;
  const extraLeft =
    roomVerts.length > 0 && nodes.some((n) => n.xFt < roomMinX - 0.1) ? Math.max(6, padX * 0.5) : 0;
  return {
    minX: x0 - padX - extraLeft,
    minY: y0 - padY,
    width: spanX + padX + railPadX + extraLeft,
    height: spanY + padY * 2,
  };
}

type TapTarget =
  | { kind: "empty" }
  | { kind: "node"; node: GraphNode }
  | { kind: "marker"; marker: CanvasEquipmentMarker };

type GestureState =
  | { mode: "idle" }
  | {
      mode: "pan";
      pointerId: number;
      startClient: ClientPoint;
      lastClient: ClientPoint;
      tapTarget: TapTarget;
      movedPastThreshold: boolean;
    }
  | {
      mode: "node-drag";
      pointerId: number;
      nodeId: string;
      zFt: number;
      hasPushedUndo: boolean;
    }
  | {
      mode: "marker-drag";
      pointerId: number;
      markerId: string;
      hasPushedUndo: boolean;
    }
  | {
      mode: "pinch";
      prevP1: ClientPoint;
      prevP2: ClientPoint;
    };

const ROOT_STYLE: CSSProperties = {
  width: "100%",
  height: "100%",
  flex: 1,
  minHeight: 0,
  position: "relative",
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  backgroundColor: "#f8fafc",
};

const SVG_STYLE: CSSProperties = {
  width: "100%",
  height: "100%",
  display: "block",
  backgroundColor: "#f8fafc",
  touchAction: "none",
  userSelect: "none",
};

const CENTER_TEXT: CSSProperties = {
  textAnchor: "middle",
  dominantBaseline: "central",
  fontWeight: 700,
  pointerEvents: "none",
};

const BADGE_PILL_BASE: CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  padding: "3px 8px",
  borderRadius: 9999,
  boxShadow: "0 2px 6px rgba(15, 23, 42, 0.1)",
  whiteSpace: "nowrap",
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
};

const INSPECTOR_CARD_STYLE: CSSProperties = {
  position: "absolute",
  bottom: 14,
  left: 10,
  right: 70,
  zIndex: 25,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  padding: "8px 10px",
  borderRadius: 12,
  border: "1px solid #cbd5e1",
  backgroundColor: "rgba(255, 255, 255, 0.96)",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
  boxShadow: "0 6px 20px rgba(15, 23, 42, 0.16)",
};

export const MobileSprinklerCanvas = forwardRef<MobileSprinklerCanvasHandle, MobileSprinklerCanvasProps>(
  function MobileSprinklerCanvas(
    {
      floorId,
      mode,
      activeTool: controlledTool,
      onToolChange,
      showFittings = true,
      selectedMarkerId: controlledMarkerId,
      onSelectMarker,
    },
    ref,
  ) {
    const inp = useAFSSStore((s) => s.projectInput);
    const sys = useAFSSStore((s) => s.displayUnitSystem);
    const lastResult = useAFSSStore((s) => s.lastResult);
    const headCadMetaById = useAFSSStore((s) => s.headCadMetaById);
    const zoneCadMetaById = useAFSSStore((s) => s.zoneCadMetaById);
    const canvasShowCoverage = useAFSSStore((s) => s.canvasShowCoverage);
    const canvasLayoutLocked = useAFSSStore((s) => s.canvasLayoutLocked);
    const traceFloorEnabled = useAFSSStore((s) => s.traceFloorEnabled);
    const traceFloorId = useAFSSStore((s) => s.traceFloorId);
    const selectedCanvasNodeId = useAFSSStore((s) => s.selectedCanvasNodeId);
    const selectedCanvasEdgeId = useAFSSStore((s) => s.selectedCanvasEdgeId);
    const setSelectedCanvasNodeId = useAFSSStore((s) => s.setSelectedCanvasNodeId);
    const setSelectedCanvasEdgeId = useAFSSStore((s) => s.setSelectedCanvasEdgeId);
    const addCanvasNode = useAFSSStore((s) => s.addCanvasNode);
    const moveCanvasNode = useAFSSStore((s) => s.moveCanvasNode);
    const flushDeferredCanvasSolve = useAFSSStore((s) => s.flushDeferredCanvasSolve);
    const deleteCanvasNode = useAFSSStore((s) => s.deleteCanvasNode);
    const addCanvasEdge = useAFSSStore((s) => s.addCanvasEdge);
    const updateGraphEdge = useAFSSStore((s) => s.updateGraphEdge);
    const deleteCanvasEdge = useAFSSStore((s) => s.deleteCanvasEdge);
    const addCanvasEquipmentMarker = useAFSSStore((s) => s.addCanvasEquipmentMarker);
    const moveCanvasEquipmentMarker = useAFSSStore((s) => s.moveCanvasEquipmentMarker);
    const deleteCanvasEquipmentMarker = useAFSSStore((s) => s.deleteCanvasEquipmentMarker);
    const pushCanvasUndoSnapshot = useAFSSStore((s) => s.pushCanvasUndoSnapshot);
    const recordManualSprinklerEdit = useAFSSStore((s) => s.recordManualSprinklerEdit);
    const showToast = useAFSSStore((s) => s.showToast);

    const [internalTool, setInternalTool] = useState<SprinklerCanvasTool>("SELECT");
    const [internalMarkerId, setInternalMarkerId] = useState<string | null>(null);
    const [pipeStart, setPipeStart] = useState<string | null>(null);

    const activeTool = controlledTool ?? internalTool;
    const setTool = useCallback(
      (next: SprinklerCanvasTool) => {
        if (onToolChange) onToolChange(next);
        else setInternalTool(next);
      },
      [onToolChange],
    );

    const selectedMarkerId = controlledMarkerId !== undefined ? controlledMarkerId : internalMarkerId;
    const setSelectedMarker = useCallback(
      (id: string | null) => {
        if (onSelectMarker) onSelectMarker(id);
        else setInternalMarkerId(id);
      },
      [onSelectMarker],
    );

    const svgRef = useRef<SVGSVGElement | null>(null);
    const activePointersRef = useRef<Map<number, ClientPoint>>(new Map());
    const gestureRef = useRef<GestureState>({ mode: "idle" });
    const lastPointerTapTsRef = useRef<number>(0);

    useEffect(() => {
      void floorId;
      setPipeStart(null);
      if (controlledTool === undefined && mode !== "MANUAL") {
        setInternalTool("SELECT");
      }
    }, [mode, floorId, controlledTool]);

    useEffect(() => {
      if (activeTool !== "DRAW_PIPE") {
        setPipeStart(null);
      }
    }, [activeTool]);

    const blueprintLayers = inp.submittalPackage?.blueprintLayers;
    const showPipeSizes = blueprintLayers?.showPipeSizes ?? true;
    const showHangers = blueprintLayers?.showHangers ?? true;
    const showDimensions = blueprintLayers?.showDimensions ?? true;

    const floors = useMemo(() => inp.floors ?? [], [inp.floors]);
    const floor = floors.find((f) => f.id === floorId) ?? floors[0];
    const sortedFloors = useMemo(
      () => [...floors].sort((a, b) => a.slabElevationFt - b.slabElevationFt),
      [floors],
    );
    const lowId = sortedFloors[0]?.id ?? floorId;
    const isLow = !floor || floor.id === lowId;
    const slabZ = floor?.slabElevationFt ?? 0;
    const floorH = floor?.floorToFloorHeightFt ?? 12;
    const firstId = floors[0]?.id ?? "floor-1f";
    const single = floors.length <= 1;

    const activeFloorIdx = sortedFloors.findIndex((f) => f.id === floorId);
    const fallbackTraceId =
      activeFloorIdx > 0
        ? sortedFloors[activeFloorIdx - 1].id
        : (sortedFloors.find((f) => f.id !== floorId)?.id ?? null);
    const effectiveTraceFloorId =
      traceFloorEnabled && floors.length >= 2
        ? traceFloorId && traceFloorId !== floorId && floors.some((f) => f.id === traceFloorId)
          ? traceFloorId
          : fallbackTraceId
        : null;
    const traceFloor = effectiveTraceFloorId
      ? (floors.find((f) => f.id === effectiveTraceFloorId) ?? null)
      : null;
    const traceFloorName = traceFloor?.name ?? "";
    const traceIsLow = Boolean(traceFloor && traceFloor.id === lowId);
    const traceIsTop = Boolean(traceFloor && sortedFloors[sortedFloors.length - 1]?.id === traceFloor.id);
    const traceSlabZ = traceFloor?.slabElevationFt ?? 0;
    const traceFloorH = traceFloor?.floorToFloorHeightFt ?? 12;

    const { traceRooms, traceNodeMap, traceEdges } = useMemo(() => {
      const net = inp.network;
      if (!effectiveTraceFloorId || !traceFloor || net.kind !== "graph") {
        return {
          traceRooms: [] as RoomPolygon[],
          traceNodeMap: new Map<string, GraphNode>(),
          traceEdges: [] as GraphEdge[],
        };
      }
      const rooms = (net.boundaries ?? []).filter(
        (r) => r.floorId === effectiveTraceFloorId || (!r.floorId && effectiveTraceFloorId === firstId),
      );
      const maxZ = traceSlabZ + traceFloorH + (traceIsTop ? 40 : 0.5);
      const traceNodes = net.nodes.filter(
        (n) =>
          ((n.kind === "RISER_BASE" || n.kind === "SUPPLY") && traceIsLow) ||
          (n.zFt >= traceSlabZ - 1 && n.zFt <= maxZ),
      );
      const nodeMap = new Map(traceNodes.map((n) => [n.id, n]));
      const edges = net.edges.filter(
        (e) =>
          nodeMap.has(e.fromNodeId) &&
          nodeMap.has(e.toNodeId) &&
          (e.group === "RISER" || e.group === "FEED_MAIN" || e.group === "CROSS_MAIN"),
      );
      return { traceRooms: rooms, traceNodeMap: nodeMap, traceEdges: edges };
    }, [
      inp.network,
      effectiveTraceFloorId,
      traceFloor,
      firstId,
      traceIsLow,
      traceIsTop,
      traceSlabZ,
      traceFloorH,
    ]);

    const floorMarkers = useMemo(
      () => (inp.submittalPackage?.canvasEquipment ?? []).filter((m) => m.floorId === floorId),
      [inp.submittalPackage?.canvasEquipment, floorId],
    );

    const d = useMemo(() => {
      const net = inp.network;
      const g = net.kind === "graph";
      const rooms = g
        ? (net.boundaries ?? []).filter((r) => r.floorId === floorId || (!r.floorId && floorId === firstId))
        : [];
      const nodes = g
        ? net.nodes.filter(
            (n) =>
              ((n.kind === "RISER_BASE" ||
                n.kind === "SUPPLY" ||
                n.kind === "PUMP_ROOM" ||
                n.kind === "CISTERN") &&
                isLow &&
                n.zFt <= slabZ + floorH + 1) ||
              (n.zFt >= slabZ - 1 && n.zFt <= slabZ + floorH + 40),
          )
        : [];
      const map = new Map(nodes.map((n) => [n.id, n]));
      const edges = g ? net.edges.filter((e) => map.has(e.fromNodeId) && map.has(e.toNodeId)) : [];
      const rIds = new Set(rooms.map((r) => r.id));
      const bad = new Set<string>();
      let flags = 0;
      const fb = lastResult.payload?.spatialViolations ?? [];
      for (const v of evaluateInstalledSpatialViolations(inp, headCadMetaById, fb)) {
        const toks = v.elementId.split(/(?:<->|->|--|[\s,/|:]+)/).filter(Boolean);
        const hit =
          single ||
          map.has(v.elementId) ||
          rIds.has(v.elementId) ||
          toks.some((t) => map.has(t) || rIds.has(t));
        if (hit) flags++;
        for (const id of [v.elementId, ...toks]) if (map.has(id)) bad.add(id);
      }
      return { rooms, nodes, map, edges, heads: nodes.filter((n) => n.kind === "SPRINKLER"), bad, flags };
    }, [inp, headCadMetaById, lastResult, floorId, firstId, slabZ, floorH, isLow, single]);

    const cov = useMemo(() => {
      if (!canvasShowCoverage) return null;
      return evaluateFloorplanCoverage({
        projectInput: inp,
        lastResult,
        nodes: d.nodes,
        boundaries: d.rooms,
        zoneMetaById: zoneCadMetaById,
        headMetaById: headCadMetaById,
      });
    }, [canvasShowCoverage, inp, lastResult, d.nodes, d.rooms, zoneCadMetaById, headCadMetaById]);

    const hangerMarkers = useMemo(
      () => (showHangers ? computePipeHangerMarkers(d.nodes, d.edges, floors) : []),
      [showHangers, d.nodes, d.edges, floors],
    );

    const floorReducers = useMemo(() => {
      if (!showFittings) return [];
      const all = lastResult.payload?.reducerCallouts ?? [];
      return all.filter((r) => d.map.has(r.nodeId));
    }, [showFittings, lastResult.payload?.reducerCallouts, d.map]);

    const roomBounds = useMemo(() => {
      const verts = d.rooms.flatMap((r) => r.verticesFt);
      if (!verts.length) return null;
      const xs = verts.map((v) => v.xFt);
      const ys = verts.map((v) => v.yFt);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      if (maxX - minX < 1 && maxY - minY < 1) return null;
      return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
    }, [d.rooms]);

    const fitViewBox = useMemo(
      () => fitBox(d.rooms, d.nodes, floorMarkers),
      [d.rooms, d.nodes, floorMarkers],
    );
    const [vb, setVb] = useState<ViewBoxRect>(() => fitBox(d.rooms, d.nodes, floorMarkers));
    const vbRef = useRef<ViewBoxRect>(vb);
    vbRef.current = vb;

    const applyViewBox = useCallback((next: ViewBoxRect) => {
      vbRef.current = next;
      setVb(next);
    }, []);

    const fitDataRef = useRef({ r: d.rooms, n: d.nodes, m: floorMarkers });
    fitDataRef.current = { r: d.rooms, n: d.nodes, m: floorMarkers };
    const nodeCount = d.nodes.length;
    const hasLayoutNodes = d.heads.length > 0 && d.edges.length > 0;
    const prevFitRef = useRef({ floorId, nodeCount, hasLayoutNodes });

    useEffect(() => {
      const prev = prevFitRef.current;
      const floorChanged = prev.floorId !== floorId;
      const layoutAppeared = !prev.hasLayoutNodes && hasLayoutNodes;
      const significantNodeDelta = Math.abs(nodeCount - prev.nodeCount) >= 2;
      prevFitRef.current = { floorId, nodeCount, hasLayoutNodes };
      if (floorChanged || significantNodeDelta || (layoutAppeared && mode === "AUTO")) {
        applyViewBox(fitBox(fitDataRef.current.r, fitDataRef.current.n, fitDataRef.current.m));
      }
    }, [floorId, nodeCount, hasLayoutNodes, mode, applyViewBox]);

    const fit = useCallback(() => {
      applyViewBox(fitBox(fitDataRef.current.r, fitDataRef.current.n, fitDataRef.current.m));
    }, [applyViewBox]);

    useImperativeHandle(ref, () => ({ fit }), [fit]);

    const step = sys === "SI" ? mToFt(0.5) : 1;
    const hatch = `excl-${floorId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const sw = Math.max(0.08, vb.width / 220);
    const hR = Math.max(0.75, Math.min(2.2, vb.width / 42));
    const fs = Math.max(0.85, Math.min(2.8, vb.width / 32));
    const dash = `${sw * 2} ${sw * 1.5}`;
    const zoomPct = computeZoomPercent(vb, fitViewBox);
    const defaultHeadOrientation = lastResult.payload?.sprinklerRecommendation?.orientation ?? "PENDENT";

    const resolveHeadOrientation = useCallback(
      (n: GraphNode): "PENDENT" | "UPRIGHT" | "SIDEWALL" | "CONCEALED" => {
        const override = headCadMetaById[n.id]?.orientationOverride;
        if (override) return override;
        const rm = d.rooms.find((r) => isPointInPolygon2D({ xFt: n.xFt, yFt: n.yFt }, r.verticesFt));
        if (
          rm?.sprinklerType === "PENDENT" ||
          rm?.sprinklerType === "UPRIGHT" ||
          rm?.sprinklerType === "SIDEWALL" ||
          rm?.sprinklerType === "CONCEALED"
        ) {
          return rm.sprinklerType;
        }
        return defaultHeadOrientation;
      },
      [headCadMetaById, d.rooms, defaultHeadOrientation],
    );

    const placeAtClient = useCallback(
      (clientX: number, clientY: number) => {
        const w = clientToSvgWorld(svgRef.current, clientX, clientY, vbRef.current);
        const xFt = snap(w.xFt, step);
        const yFt = snap(w.yFt, step);
        const rm = d.rooms.find((r) => isPointInPolygon2D({ xFt, yFt }, r.verticesFt));
        const zFt = slabZ + (rm?.ceilingHeightFt ?? floorH);

        if (activeTool === "PLACE_HEAD") {
          const id = addCanvasNode({
            kind: "SPRINKLER",
            xFt,
            yFt,
            zFt,
            kFactor: rm?.kFactor ?? inp.kFactor,
          });
          if (id) {
            setSelectedMarker(null);
            setSelectedCanvasEdgeId(null);
          }
          recordManualSprinklerEdit();
          return;
        }

        const equipSpec = TOOL_TO_EQUIPMENT[activeTool as EquipmentPlacementTool];
        if (!equipSpec) return;

        if (equipSpec.storage === "node") {
          const nodeZ = equipSpec.kind === "PUMP_ROOM" || equipSpec.kind === "CISTERN" ? slabZ : zFt;
          const id = addCanvasNode({
            kind: equipSpec.kind,
            label: equipSpec.label,
            xFt,
            yFt,
            zFt: nodeZ,
          });
          if (id) {
            setSelectedMarker(null);
            setSelectedCanvasEdgeId(null);
            setSelectedCanvasNodeId(id);
          }
        } else {
          const id = addCanvasEquipmentMarker({
            kind: equipSpec.kind,
            floorId,
            xFt,
            yFt,
            label: equipSpec.label,
          });
          setSelectedCanvasNodeId(null);
          setSelectedCanvasEdgeId(null);
          setSelectedMarker(id);
        }
        recordManualSprinklerEdit();
        setTool("SELECT");
      },
      [
        activeTool,
        addCanvasEquipmentMarker,
        addCanvasNode,
        d.rooms,
        floorH,
        floorId,
        inp.kFactor,
        recordManualSprinklerEdit,
        setSelectedCanvasEdgeId,
        setSelectedCanvasNodeId,
        setSelectedMarker,
        setTool,
        slabZ,
        step,
      ],
    );

    const handleTapTarget = useCallback(
      (target: TapTarget, clientX: number, clientY: number) => {
        if (target.kind === "empty") {
          if (activeTool === "PLACE_HEAD" || TOOL_TO_EQUIPMENT[activeTool as EquipmentPlacementTool]) {
            placeAtClient(clientX, clientY);
            return;
          }
          setSelectedCanvasNodeId(null);
          setSelectedCanvasEdgeId(null);
          setSelectedMarker(null);
          setPipeStart(null);
          return;
        }

        if (target.kind === "node") {
          const n = target.node;
          if (activeTool === "DRAW_PIPE") {
            if (!pipeStart || pipeStart === n.id) {
              setPipeStart(pipeStart === n.id ? null : n.id);
              return;
            }
            addCanvasEdge(pipeStart, n.id, { group: "BRANCH" });
            recordManualSprinklerEdit();
            setPipeStart(null);
            return;
          }
          setSelectedCanvasNodeId(n.id);
          setSelectedCanvasEdgeId(null);
          setSelectedMarker(null);
          return;
        }

        if (target.kind === "marker") {
          setSelectedMarker(target.marker.id);
          setSelectedCanvasNodeId(null);
          setSelectedCanvasEdgeId(null);
          setPipeStart(null);
        }
      },
      [
        activeTool,
        addCanvasEdge,
        pipeStart,
        placeAtClient,
        recordManualSprinklerEdit,
        setSelectedCanvasEdgeId,
        setSelectedCanvasNodeId,
        setSelectedMarker,
      ],
    );

    const capturePointerSafe = (target: Element | null, pointerId: number) => {
      try {
        (svgRef.current ?? target)?.setPointerCapture?.(pointerId);
      } catch {
        /* Ignore in jsdom */
      }
    };

    const enterPinchIfReady = () => {
      const ptsList = Array.from(activePointersRef.current.values());
      if (ptsList.length >= 2) {
        gestureRef.current = {
          mode: "pinch",
          prevP1: ptsList[0],
          prevP2: ptsList[1],
        };
        return true;
      }
      return false;
    };

    const handleBgPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
      activePointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      capturePointerSafe(e.currentTarget, e.pointerId);
      if (enterPinchIfReady()) return;

      gestureRef.current = {
        mode: "pan",
        pointerId: e.pointerId,
        startClient: { clientX: e.clientX, clientY: e.clientY },
        lastClient: { clientX: e.clientX, clientY: e.clientY },
        tapTarget: { kind: "empty" },
        movedPastThreshold: false,
      };
    };

    const handleNodePointerDown = (e: ReactPointerEvent<SVGGElement>, n: GraphNode) => {
      e.stopPropagation();
      activePointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      capturePointerSafe(e.currentTarget, e.pointerId);
      if (enterPinchIfReady()) return;

      const isAlreadySelected = selectedCanvasNodeId === n.id;
      if (activeTool === "DRAW_PIPE" || !isAlreadySelected || canvasLayoutLocked) {
        gestureRef.current = {
          mode: "pan",
          pointerId: e.pointerId,
          startClient: { clientX: e.clientX, clientY: e.clientY },
          lastClient: { clientX: e.clientX, clientY: e.clientY },
          tapTarget: { kind: "node", node: n },
          movedPastThreshold: false,
        };
        return;
      }

      gestureRef.current = {
        mode: "node-drag",
        pointerId: e.pointerId,
        nodeId: n.id,
        zFt: n.zFt,
        hasPushedUndo: false,
      };
    };

    const handleMarkerPointerDown = (e: ReactPointerEvent<SVGGElement>, m: CanvasEquipmentMarker) => {
      e.stopPropagation();
      activePointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      capturePointerSafe(e.currentTarget, e.pointerId);
      if (enterPinchIfReady()) return;

      const isAlreadySelected = selectedMarkerId === m.id;
      if (!isAlreadySelected || canvasLayoutLocked || activeTool !== "SELECT") {
        gestureRef.current = {
          mode: "pan",
          pointerId: e.pointerId,
          startClient: { clientX: e.clientX, clientY: e.clientY },
          lastClient: { clientX: e.clientX, clientY: e.clientY },
          tapTarget: { kind: "marker", marker: m },
          movedPastThreshold: false,
        };
        return;
      }

      gestureRef.current = {
        mode: "marker-drag",
        pointerId: e.pointerId,
        markerId: m.id,
        hasPushedUndo: false,
      };
    };

    const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
      if (activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      }

      const rect = svgRef.current?.getBoundingClientRect() ?? null;
      if (activePointersRef.current.size >= 2) {
        const ptsList = Array.from(activePointersRef.current.values());
        const g = gestureRef.current;
        if (g.mode !== "pinch") {
          gestureRef.current = { mode: "pinch", prevP1: ptsList[0], prevP2: ptsList[1] };
          return;
        }
        if (rect && rect.width > 0 && rect.height > 0) {
          applyViewBox(
            computePinchZoomViewBox(vbRef.current, g.prevP1, g.prevP2, ptsList[0], ptsList[1], rect, 8, 600),
          );
        }
        gestureRef.current = { mode: "pinch", prevP1: ptsList[0], prevP2: ptsList[1] };
        return;
      }

      const g = gestureRef.current;
      if (g.mode === "idle" || g.mode === "pinch" || g.pointerId !== e.pointerId) return;

      if (g.mode === "pan") {
        const curr: ClientPoint = { clientX: e.clientX, clientY: e.clientY };
        const dx = curr.clientX - g.lastClient.clientX;
        const dy = curr.clientY - g.lastClient.clientY;
        const movedPastThreshold = g.movedPastThreshold || hasExceededTapThreshold(g.startClient, curr);
        gestureRef.current = { ...g, lastClient: curr, movedPastThreshold };
        if (rect && rect.width > 0 && rect.height > 0 && (dx !== 0 || dy !== 0)) {
          applyViewBox(computePanViewBox(vbRef.current, dx, dy, rect));
        }
        return;
      }

      if (canvasLayoutLocked) {
        gestureRef.current = { mode: "idle" };
        return;
      }

      const w = clientToSvgWorld(svgRef.current, e.clientX, e.clientY, vbRef.current);
      const nextX = snap(w.xFt, step);
      const nextY = snap(w.yFt, step);

      if (g.mode === "node-drag") {
        if (!g.hasPushedUndo) {
          pushCanvasUndoSnapshot();
          g.hasPushedUndo = true;
        }
        moveCanvasNode(g.nodeId, nextX, nextY, g.zFt, true);
      } else if (g.mode === "marker-drag") {
        if (!g.hasPushedUndo) {
          pushCanvasUndoSnapshot();
          g.hasPushedUndo = true;
        }
        moveCanvasEquipmentMarker(g.markerId, nextX, nextY, true);
      }
    };

    const handlePointerEnd = (e: ReactPointerEvent<SVGSVGElement>) => {
      const g = gestureRef.current;
      if (g.mode === "pan" && g.pointerId === e.pointerId && !g.movedPastThreshold) {
        lastPointerTapTsRef.current = Date.now();
        handleTapTarget(g.tapTarget, e.clientX, e.clientY);
      } else if (g.mode === "node-drag" && g.pointerId === e.pointerId && g.hasPushedUndo) {
        flushDeferredCanvasSolve();
        recordManualSprinklerEdit();
      } else if (g.mode === "marker-drag" && g.pointerId === e.pointerId && g.hasPushedUndo) {
        recordManualSprinklerEdit();
      }

      activePointersRef.current.delete(e.pointerId);

      if (g.mode === "pinch") {
        if (activePointersRef.current.size < 2) {
          gestureRef.current = { mode: "idle" };
        }
        return;
      }
      if (g.mode !== "idle" && g.pointerId === e.pointerId) {
        gestureRef.current = { mode: "idle" };
      }
    };

    const handleWheel = (e: ReactWheelEvent<SVGSVGElement>) => {
      const rect = svgRef.current?.getBoundingClientRect() ?? null;
      if (!rect || rect.width <= 0 || rect.height <= 0 || e.deltaY === 0) return;
      e.preventDefault();
      applyViewBox(computeWheelZoomViewBox(vbRef.current, e.clientX, e.clientY, e.deltaY, rect, 8, 600));
    };

    const handleBgClick = (e: ReactMouseEvent<SVGSVGElement>) => {
      if (Date.now() - lastPointerTapTsRef.current < 80) return;
      handleTapTarget({ kind: "empty" }, e.clientX, e.clientY);
    };

    const handleNodeClick = (e: ReactMouseEvent<SVGGElement>, n: GraphNode) => {
      e.stopPropagation();
      if (Date.now() - lastPointerTapTsRef.current < 80) return;
      handleTapTarget({ kind: "node", node: n }, e.clientX, e.clientY);
    };

    const handleMarkerClick = (e: ReactMouseEvent<SVGGElement>, m: CanvasEquipmentMarker) => {
      e.stopPropagation();
      if (Date.now() - lastPointerTapTsRef.current < 80) return;
      handleTapTarget({ kind: "marker", marker: m }, e.clientX, e.clientY);
    };

    const handleEdgeClick = (e: ReactMouseEvent<SVGGElement>, edge: GraphEdge) => {
      e.stopPropagation();
      if (activeTool === "DRAW_PIPE") return;
      setSelectedCanvasEdgeId(edge.id);
      setSelectedCanvasNodeId(null);
      setSelectedMarker(null);
    };

    const selN = selectedCanvasNodeId ? (d.map.get(selectedCanvasNodeId) ?? null) : null;
    const selE = selectedCanvasEdgeId ? (d.edges.find((e) => e.id === selectedCanvasEdgeId) ?? null) : null;
    const selM = selectedMarkerId ? (floorMarkers.find((m) => m.id === selectedMarkerId) ?? null) : null;

    const handleDeleteSelected = () => {
      let label = "";
      if (selN) {
        label = selN.label || selN.id;
        deleteCanvasNode(selN.id);
      } else if (selE) {
        label = `${selE.nominalIn}" pipe`;
        deleteCanvasEdge(selE.id);
      } else if (selM) {
        label = selM.label || selM.id;
        deleteCanvasEquipmentMarker(selM.id);
        setSelectedMarker(null);
      } else {
        return;
      }
      recordManualSprinklerEdit();
      showToast({
        message: `Removed ${label}`,
        tone: "info",
        undoLabel: "Undo",
        onUndo: () => {
          useAFSSStore.getState().undoCanvasGraphChange();
        },
      });
    };

    const activeToolLabel = (() => {
      if (activeTool === "PLACE_HEAD") return "Tap canvas to place Head";
      if (activeTool === "DRAW_PIPE") {
        return pipeStart ? `From ${pipeStart} → tap target` : "Tap start node for Pipe";
      }
      const eq = TOOL_TO_EQUIPMENT[activeTool as EquipmentPlacementTool];
      if (eq) return `Tap canvas to place ${eq.label}`;
      return null;
    })();

    const inspectorTitle = selN
      ? `${selN.label || selN.id} · ${getNfpa170EquipmentMeta(selN.kind).shortLabel}${selN.kFactor ? ` · K${selN.kFactor}` : ""}`
      : selE
        ? `${selE.group} · ${fmtPipeLabel(selE.nominalIn, sys)}`
        : selM
          ? `${selM.label} · ${getNfpa170EquipmentMeta(selM.kind).shortLabel}`
          : "";

    const inspectorSub = selN
      ? `(${fmtLen(selN.xFt, sys)}, ${fmtLen(selN.yFt, sys)}, ${fmtLen(selN.zFt, sys)})${d.bad.has(selN.id) ? " · Spatial Flag" : ""}`
      : selE
        ? `${selE.fromNodeId} → ${selE.toNodeId} · ${fmtLen(selE.lengthFt, sys)}`
        : selM
          ? `(${fmtLen(selM.xFt, sys)}, ${fmtLen(selM.yFt, sys)})${selM.remarks ? ` · ${selM.remarks}` : ""}`
          : "";

    const covStyle = { strokeWidth: sw * 0.9, strokeDasharray: dash };
    const vbStr = `${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`;

    return (
      <div style={ROOT_STYLE}>
        {/* Top-left compact HUD */}
        <div
          style={{
            position: "absolute",
            top: 8,
            left: 8,
            right: 70,
            zIndex: 25,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 5,
            pointerEvents: "none",
          }}
        >
          <span
            data-testid="sprinklers-zoom-badge"
            style={{
              ...BADGE_PILL_BASE,
              backgroundColor: "rgba(255, 255, 255, 0.92)",
              color: "#0f172a",
              border: "1px solid #cbd5e1",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {zoomPct}%
          </span>

          <span
            data-testid="sprinkler-summary-badge"
            style={{
              ...BADGE_PILL_BASE,
              backgroundColor: d.flags > 0 ? "#fee2e2" : "#dcfce7",
              color: d.flags > 0 ? "#991b1b" : "#166534",
              border: `1px solid ${d.flags > 0 ? "#fca5a5" : "#86efac"}`,
            }}
          >
            {d.heads.length} heads · {d.flags} flags
          </span>

          {canvasLayoutLocked ? (
            <span
              data-testid="sprinklers-lock-badge"
              style={{
                ...BADGE_PILL_BASE,
                backgroundColor: "#fef3c7",
                color: "#78350f",
                border: "1px solid #d97706",
              }}
            >
              <Lock size={11} aria-hidden="true" />
              Locked
            </span>
          ) : null}

          {activeToolLabel ? (
            <span
              data-testid="sprinklers-active-tool-pill"
              style={{
                ...BADGE_PILL_BASE,
                backgroundColor: "#0369a1",
                color: "#ffffff",
                border: "1px solid #075985",
                paddingRight: 4,
                pointerEvents: "auto",
              }}
            >
              <span>{activeToolLabel}</span>
              <button
                type="button"
                data-testid="cancel-active-tool-btn"
                aria-label="Cancel active tool"
                onClick={() => {
                  setTool("SELECT");
                  setPipeStart(null);
                }}
                style={{
                  width: 22,
                  height: 22,
                  padding: 0,
                  borderRadius: 9999,
                  border: "none",
                  backgroundColor: "rgba(255,255,255,0.22)",
                  color: "#ffffff",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </span>
          ) : null}
        </div>

        <svg
          ref={svgRef}
          data-testid="mobile-sprinkler-canvas-svg"
          viewBox={vbStr}
          preserveAspectRatio="xMidYMid meet"
          style={SVG_STYLE}
          onPointerDown={handleBgPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onWheel={handleWheel}
          onClick={handleBgClick}
        >
          <defs>
            <pattern
              id={hatch}
              width={3}
              height={3}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1={0} y1={0} x2={0} y2={3} stroke="#94a3b8" strokeWidth={0.6} />
            </pattern>
          </defs>

          {/* Trace Floor ghost layer */}
          {effectiveTraceFloorId ? (
            <g data-testid="sprinkler-trace-ghost-layer" style={{ pointerEvents: "none" }}>
              {traceRooms.map((r) =>
                r.verticesFt.length ? (
                  <polygon
                    key={`trace-room-${r.id}`}
                    points={pts(r.verticesFt)}
                    fill="rgba(99, 102, 241, 0.06)"
                    stroke="#6366f1"
                    strokeOpacity={0.44}
                    strokeWidth={sw * 1.15}
                    strokeDasharray={dash}
                  />
                ) : null,
              )}
              {traceEdges.map((e) => {
                const f = traceNodeMap.get(e.fromNodeId);
                const t = traceNodeMap.get(e.toNodeId);
                if (!f || !t) return null;
                return (
                  <line
                    key={`trace-edge-${e.id}`}
                    x1={f.xFt}
                    y1={f.yFt}
                    x2={t.xFt}
                    y2={t.yFt}
                    stroke="#6366f1"
                    strokeOpacity={0.34}
                    strokeWidth={sw * (rank(e.nominalIn) + 0.6)}
                    strokeDasharray={dash}
                    strokeLinecap="round"
                  />
                );
              })}
              {traceRooms.map((r) => {
                if (!r.verticesFt.length) return null;
                const c = computePolygonCentroid(r.verticesFt);
                return (
                  <text
                    key={`trace-label-${r.id}`}
                    x={c.xFt}
                    y={c.yFt}
                    fontSize={fs * 0.78}
                    fill="#4338ca"
                    fillOpacity={0.62}
                    style={CENTER_TEXT}
                  >
                    {traceFloorName ? `${r.label} (${traceFloorName})` : r.label}
                  </text>
                );
              })}
            </g>
          ) : null}

          {/* Room polygons */}
          {d.rooms.map((r) => {
            const ex = r.sprinklerType === "EXCLUDED";
            return (
              <g key={r.id} data-testid={`sprinkler-room-${r.id}`}>
                <polygon
                  points={pts(r.verticesFt)}
                  fill={ex ? `url(#${hatch})` : "rgba(226,232,240,0.45)"}
                  stroke={ex ? "#64748b" : "#94a3b8"}
                  opacity={ex ? 0.72 : 1}
                  strokeWidth={sw * 1.2}
                  strokeDasharray={ex ? dash : undefined}
                />
              </g>
            );
          })}

          {/* Overall Dimension Lines */}
          {showDimensions && roomBounds ? (
            <g data-testid="sprinkler-dimensions-layer" style={{ pointerEvents: "none" }}>
              {/* Bottom horizontal width dimension */}
              <g>
                <line
                  x1={roomBounds.minX}
                  y1={roomBounds.maxY + fs * 1.6}
                  x2={roomBounds.maxX}
                  y2={roomBounds.maxY + fs * 1.6}
                  stroke="#64748b"
                  strokeWidth={sw * 0.9}
                />
                <line
                  x1={roomBounds.minX}
                  y1={roomBounds.maxY + fs * 0.9}
                  x2={roomBounds.minX}
                  y2={roomBounds.maxY + fs * 2.2}
                  stroke="#64748b"
                  strokeWidth={sw * 0.9}
                />
                <line
                  x1={roomBounds.maxX}
                  y1={roomBounds.maxY + fs * 0.9}
                  x2={roomBounds.maxX}
                  y2={roomBounds.maxY + fs * 2.2}
                  stroke="#64748b"
                  strokeWidth={sw * 0.9}
                />
                <rect
                  x={(roomBounds.minX + roomBounds.maxX) / 2 - fs * 2.6}
                  y={roomBounds.maxY + fs * 0.95}
                  width={fs * 5.2}
                  height={fs * 1.3}
                  rx={fs * 0.3}
                  fill="rgba(248,250,252,0.95)"
                  stroke="#cbd5e1"
                  strokeWidth={sw * 0.6}
                />
                <text
                  x={(roomBounds.minX + roomBounds.maxX) / 2}
                  y={roomBounds.maxY + fs * 1.6}
                  fontSize={fs * 0.72}
                  fill="#334155"
                  style={CENTER_TEXT}
                >
                  {fmtLen(roomBounds.width, sys)}
                </text>
              </g>
              {/* Right vertical height dimension */}
              <g>
                <line
                  x1={roomBounds.maxX + fs * 1.6}
                  y1={roomBounds.minY}
                  x2={roomBounds.maxX + fs * 1.6}
                  y2={roomBounds.maxY}
                  stroke="#64748b"
                  strokeWidth={sw * 0.9}
                />
                <line
                  x1={roomBounds.maxX + fs * 0.9}
                  y1={roomBounds.minY}
                  x2={roomBounds.maxX + fs * 2.2}
                  y2={roomBounds.minY}
                  stroke="#64748b"
                  strokeWidth={sw * 0.9}
                />
                <line
                  x1={roomBounds.maxX + fs * 0.9}
                  y1={roomBounds.maxY}
                  x2={roomBounds.maxX + fs * 2.2}
                  y2={roomBounds.maxY}
                  stroke="#64748b"
                  strokeWidth={sw * 0.9}
                />
                <rect
                  x={roomBounds.maxX + fs * 0.3}
                  y={(roomBounds.minY + roomBounds.maxY) / 2 - fs * 0.65}
                  width={fs * 4.6}
                  height={fs * 1.3}
                  rx={fs * 0.3}
                  fill="rgba(248,250,252,0.95)"
                  stroke="#cbd5e1"
                  strokeWidth={sw * 0.6}
                />
                <text
                  x={roomBounds.maxX + fs * 2.6}
                  y={(roomBounds.minY + roomBounds.maxY) / 2}
                  fontSize={fs * 0.72}
                  fill="#334155"
                  style={CENTER_TEXT}
                >
                  {fmtLen(roomBounds.height, sys)}
                </text>
              </g>
            </g>
          ) : null}

          {/* Coverage overlay */}
          {cov
            ? d.heads.map((n) => {
                const ev = cov.headById[n.id];
                const t = `coverage-shape-${n.id}`;
                const bad = d.bad.has(n.id);
                const fill = bad ? "rgba(239,68,68,0.12)" : "rgba(16,185,129,0.12)";
                const stroke = bad ? "#ef4444" : "#10b981";
                const rr = ev?.effectiveReachFt ?? cov.limits.maxSpacingFt / Math.SQRT2;
                if (ev?.orientation === "SIDEWALL" && ev.footprintPolygonFt?.length) {
                  return (
                    <polygon
                      key={t}
                      data-testid={t}
                      points={pts(ev.footprintPolygonFt)}
                      fill={fill}
                      stroke={stroke}
                      style={{ pointerEvents: "none" }}
                      {...covStyle}
                    />
                  );
                }
                return (
                  <circle
                    key={t}
                    data-testid={t}
                    cx={n.xFt}
                    cy={n.yFt}
                    r={rr}
                    fill={fill}
                    stroke={stroke}
                    style={{ pointerEvents: "none" }}
                    {...covStyle}
                  />
                );
              })
            : null}

          {/* Pipe edges + optional size labels */}
          {d.edges.map((e) => {
            const f = d.map.get(e.fromNodeId);
            const t = d.map.get(e.toNodeId);
            if (!f || !t) return null;
            const sel = e.id === selectedCanvasEdgeId;
            const sc = sel ? "#f59e0b" : eCol(e);
            const lw = sw * (rank(e.nominalIn) + (sel ? 1.8 : 0.8));
            const len2d = Math.hypot(t.xFt - f.xFt, t.yFt - f.yFt);
            const midX = (f.xFt + t.xFt) / 2;
            const midY = (f.yFt + t.yFt) / 2;
            const sizeTxt = fmtPipeLabel(e.nominalIn, sys);
            const labelFs = fs * 0.56;
            const pillW = sizeTxt.length * labelFs * 0.62 + labelFs * 0.9;
            const pillH = labelFs * 1.5;
            const drawLabel =
              showPipeSizes &&
              e.group !== "RISER" &&
              (sel || len2d >= Math.max(5, hR * 3.4) || e.group === "FEED_MAIN" || e.group === "CROSS_MAIN");

            return (
              <g
                key={e.id}
                data-testid={`pipe-edge-${e.id}`}
                style={{ cursor: "pointer" }}
                onClick={(ev) => handleEdgeClick(ev, e)}
              >
                <line
                  x1={f.xFt}
                  y1={f.yFt}
                  x2={t.xFt}
                  y2={t.yFt}
                  stroke="transparent"
                  strokeWidth={Math.max(sw * 7, hR * 2.1)}
                />
                <line
                  x1={f.xFt}
                  y1={f.yFt}
                  x2={t.xFt}
                  y2={t.yFt}
                  stroke={sc}
                  strokeWidth={lw}
                  strokeLinecap="round"
                />
                {drawLabel ? (
                  <g style={{ pointerEvents: "none" }} data-testid={`pipe-size-label-${e.id}`}>
                    <rect
                      x={midX - pillW / 2}
                      y={midY - pillH / 2}
                      width={pillW}
                      height={pillH}
                      rx={pillH * 0.35}
                      fill="rgba(255,255,255,0.94)"
                      stroke={sel ? "#d97706" : sc}
                      strokeWidth={sw * 0.65}
                    />
                    <text
                      x={midX}
                      y={midY}
                      fontSize={labelFs}
                      fill={sel ? "#92400e" : sc}
                      style={CENTER_TEXT}
                    >
                      {sizeTxt}
                    </text>
                  </g>
                ) : null}
              </g>
            );
          })}

          {/* Hangers & Seismic Bracing */}
          {showHangers && hangerMarkers.length > 0 ? (
            <g data-testid="sprinkler-hangers-layer" style={{ pointerEvents: "none" }}>
              {hangerMarkers.map((hm) =>
                hm.kind === "HANGER" ? (
                  <g key={hm.id} transform={`translate(${hm.xFt}, ${hm.yFt}) rotate(${hm.angleDeg})`}>
                    <line
                      x1={0}
                      y1={-hR * 0.6}
                      x2={0}
                      y2={hR * 0.6}
                      stroke="#475569"
                      strokeWidth={sw * 1.05}
                    />
                  </g>
                ) : (
                  <polygon
                    key={hm.id}
                    points={`${hm.xFt},${hm.yFt - hR * 0.72} ${hm.xFt + hR * 0.72},${hm.yFt} ${hm.xFt},${hm.yFt + hR * 0.72} ${hm.xFt - hR * 0.72},${hm.yFt}`}
                    fill="#fef3c7"
                    stroke="#d97706"
                    strokeWidth={sw * 1.1}
                  />
                ),
              )}
            </g>
          ) : null}

          {/* Fittings / Reducer Callouts */}
          {showFittings && floorReducers.length > 0 ? (
            <g data-testid="sprinkler-reducers-layer" style={{ pointerEvents: "none" }}>
              {floorReducers.map((rc) => {
                const node = d.map.get(rc.nodeId);
                if (!node) return null;
                const shortLabel = `${rc.fromNominalIn}"→${rc.toNominalIn}"`;
                const rFs = fs * 0.44;
                const pW = shortLabel.length * rFs * 0.56 + rFs * 0.7;
                const pH = rFs * 1.35;
                const sz = hR * 0.5;
                return (
                  <g key={`${rc.nodeId}-${rc.fromEdgeId}-${rc.toEdgeId}`}>
                    {/* Double-triangle reducer glyph */}
                    <polygon
                      points={`${node.xFt - sz},${node.yFt - sz * 0.5} ${node.xFt - sz},${node.yFt + sz * 0.5} ${node.xFt},${node.yFt}`}
                      fill="#7c3aed"
                    />
                    <polygon
                      points={`${node.xFt + sz},${node.yFt - sz * 0.5} ${node.xFt + sz},${node.yFt + sz * 0.5} ${node.xFt},${node.yFt}`}
                      fill="#5b21b6"
                    />
                    <rect
                      x={node.xFt - pW / 2}
                      y={node.yFt - hR * 1.35 - pH / 2}
                      width={pW}
                      height={pH}
                      rx={pH * 0.3}
                      fill="rgba(243,232,255,0.92)"
                      stroke="#7c3aed"
                      strokeWidth={sw * 0.55}
                    />
                    <text
                      x={node.xFt}
                      y={node.yFt - hR * 1.35}
                      fontSize={rFs}
                      fill="#5b21b6"
                      style={CENTER_TEXT}
                    >
                      {shortLabel}
                    </text>
                  </g>
                );
              })}
            </g>
          ) : null}

          {/* Auxiliary NFPA 170 equipment markers */}
          {floorMarkers.map((m) => {
            const meta = getNfpa170EquipmentMeta(m.kind);
            const sel = m.id === selectedMarkerId;
            const shortTxt = MARKER_SHORT_LABELS[m.kind] ?? meta.code;
            const bw = hR * 2.5;
            const bh = hR * 1.75;
            return (
              <g
                key={m.id}
                data-testid={`canvas-marker-${m.id}`}
                data-kind={m.kind}
                style={{ cursor: sel && !canvasLayoutLocked ? "grab" : "pointer" }}
                onPointerDown={(e) => handleMarkerPointerDown(e, m)}
                onClick={(e) => handleMarkerClick(e, m)}
              >
                <circle cx={m.xFt} cy={m.yFt} r={hR * 2.1} fill="transparent" />
                {sel ? (
                  <rect
                    x={m.xFt - bw / 2 - sw * 2.2}
                    y={m.yFt - bh / 2 - sw * 2.2}
                    width={bw + sw * 4.4}
                    height={bh + sw * 4.4}
                    rx={hR * 0.45}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth={sw * 2}
                  />
                ) : null}
                {m.kind === "FDC_SIAMESE" ? (
                  <polygon
                    points={`${m.xFt},${m.yFt - bh * 0.65} ${m.xFt + bw * 0.56},${m.yFt} ${m.xFt},${m.yFt + bh * 0.65} ${m.xFt - bw * 0.56},${m.yFt}`}
                    fill={meta.fillColor}
                    stroke={meta.strokeColor}
                    strokeWidth={sw * 1.4}
                  />
                ) : m.kind === "FCV_ASSEMBLY" ? (
                  <rect
                    x={m.xFt - bw / 2}
                    y={m.yFt - bh / 2}
                    width={bw}
                    height={bh}
                    rx={hR * 0.35}
                    fill={meta.fillColor}
                    stroke={meta.strokeColor}
                    strokeWidth={sw * 1.4}
                  />
                ) : (
                  <circle
                    cx={m.xFt}
                    cy={m.yFt}
                    r={hR * 1.15}
                    fill={meta.fillColor}
                    stroke={meta.strokeColor}
                    strokeWidth={sw * 1.4}
                  />
                )}
                <text
                  x={m.xFt}
                  y={m.yFt}
                  fontSize={Math.max(fs * 0.55, hR * 0.68)}
                  fill={meta.textColor}
                  style={CENTER_TEXT}
                >
                  {shortTxt}
                </text>
              </g>
            );
          })}

          {/* Nodes: Sprinkler heads & infrastructure */}
          {d.nodes.map((n) => {
            const isH = n.kind === "SPRINKLER";
            const bad = d.bad.has(n.id);
            const sel = n.id === selectedCanvasNodeId || n.id === pipeStart;
            const ds = isH ? (bad ? "violation" : "ok") : n.kind;
            const meta = getNfpa170EquipmentMeta(n.kind);
            const lowRef = (n.kind === "RISER_BASE" || n.kind === "SUPPLY") && !isLow;
            const cursor = sel && !canvasLayoutLocked && activeTool !== "DRAW_PIPE" ? "grab" : "pointer";

            if (isH) {
              const orient = resolveHeadOrientation(n);
              const fill = bad ? "#dc2626" : "#16a34a";
              return (
                <g
                  key={n.id}
                  data-testid={`canvas-node-${n.id}`}
                  data-status={ds}
                  style={{ cursor }}
                  onPointerDown={(ev) => handleNodePointerDown(ev, n)}
                  onClick={(ev) => handleNodeClick(ev, n)}
                >
                  <circle cx={n.xFt} cy={n.yFt} r={hR * 2.0} fill="transparent" />
                  {sel ? (
                    <circle
                      cx={n.xFt}
                      cy={n.yFt}
                      r={hR * 1.5}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={sw * 1.9}
                    />
                  ) : null}
                  {orient === "UPRIGHT" ? (
                    <g>
                      <line
                        x1={n.xFt}
                        y1={n.yFt + hR * 0.95}
                        x2={n.xFt}
                        y2={n.yFt + hR * 0.2}
                        stroke={fill}
                        strokeWidth={sw * 1.7}
                      />
                      <polygon
                        points={`${n.xFt},${n.yFt - hR * 1.05} ${n.xFt + hR * 0.95},${n.yFt + hR * 0.55} ${n.xFt - hR * 0.95},${n.yFt + hR * 0.55}`}
                        fill={fill}
                        stroke="#ffffff"
                        strokeWidth={sw * 1.1}
                      />
                    </g>
                  ) : orient === "SIDEWALL" ? (
                    <path
                      d={`M ${n.xFt - hR * 0.95} ${n.yFt + hR * 0.35} A ${hR * 0.95} ${hR * 0.95} 0 0 1 ${n.xFt + hR * 0.95} ${n.yFt + hR * 0.35} Z`}
                      fill={fill}
                      stroke="#ffffff"
                      strokeWidth={sw * 1.1}
                    />
                  ) : orient === "CONCEALED" ? (
                    <g>
                      <circle
                        cx={n.xFt}
                        cy={n.yFt}
                        r={hR * 1.18}
                        fill="none"
                        stroke={fill}
                        strokeWidth={sw * 1.1}
                        strokeDasharray={`${sw * 1.8} ${sw * 1.3}`}
                      />
                      <circle
                        cx={n.xFt}
                        cy={n.yFt}
                        r={hR * 0.72}
                        fill={fill}
                        stroke="#ffffff"
                        strokeWidth={sw * 1.0}
                      />
                    </g>
                  ) : (
                    <g>
                      <circle
                        cx={n.xFt}
                        cy={n.yFt}
                        r={hR}
                        fill={fill}
                        stroke="#ffffff"
                        strokeWidth={sw * 1.1}
                      />
                      <circle cx={n.xFt} cy={n.yFt} r={hR * 0.32} fill="#ffffff" />
                    </g>
                  )}
                </g>
              );
            }

            const shortLabel = INFRA_SHORT_LABELS[n.kind] ?? meta.code;
            const isBox = n.kind === "PUMP_ROOM" || n.kind === "CISTERN" || n.kind === "STANDPIPE_OUTLET";
            const bw = n.kind === "CISTERN" ? hR * 3.1 : hR * 2.5;
            const bh = hR * 1.8;

            return (
              <g
                key={n.id}
                data-testid={`canvas-node-${n.id}`}
                data-status={ds}
                opacity={lowRef ? 0.55 : 1}
                style={{ cursor }}
                onPointerDown={(ev) => handleNodePointerDown(ev, n)}
                onClick={(ev) => handleNodeClick(ev, n)}
              >
                <circle cx={n.xFt} cy={n.yFt} r={hR * 2.0} fill="transparent" />
                {sel ? (
                  isBox ? (
                    <rect
                      x={n.xFt - bw / 2 - sw * 2.2}
                      y={n.yFt - bh / 2 - sw * 2.2}
                      width={bw + sw * 4.4}
                      height={bh + sw * 4.4}
                      rx={hR * 0.4}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={sw * 1.9}
                    />
                  ) : (
                    <circle
                      cx={n.xFt}
                      cy={n.yFt}
                      r={hR * 1.55}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={sw * 1.9}
                    />
                  )
                ) : null}

                {isBox ? (
                  <>
                    <rect
                      x={n.xFt - bw / 2}
                      y={n.yFt - bh / 2}
                      width={bw}
                      height={bh}
                      rx={hR * 0.3}
                      fill={meta.fillColor}
                      stroke={meta.strokeColor}
                      strokeWidth={sw * 1.45}
                    />
                    {n.kind === "CISTERN" ? (
                      <rect
                        x={n.xFt - bw / 2 + sw * 2}
                        y={n.yFt - bh / 2 + sw * 2}
                        width={bw - sw * 4}
                        height={bh - sw * 4}
                        rx={hR * 0.2}
                        fill="none"
                        stroke={meta.strokeColor}
                        strokeWidth={sw * 0.7}
                        strokeOpacity={0.65}
                      />
                    ) : null}
                    <text
                      x={n.xFt}
                      y={n.yFt}
                      fontSize={Math.max(fs * 0.48, hR * 0.56)}
                      fill={meta.textColor}
                      style={CENTER_TEXT}
                    >
                      {shortLabel}
                    </text>
                  </>
                ) : n.kind === "JUNCTION" ? (
                  <>
                    <circle
                      cx={n.xFt}
                      cy={n.yFt}
                      r={hR * 0.65}
                      fill={meta.fillColor}
                      stroke={meta.strokeColor}
                      strokeWidth={sw * 1.3}
                    />
                    {sel ? (
                      <text
                        x={n.xFt}
                        y={n.yFt}
                        fontSize={Math.max(fs * 0.42, hR * 0.5)}
                        fill={meta.textColor}
                        style={CENTER_TEXT}
                      >
                        J
                      </text>
                    ) : null}
                  </>
                ) : (
                  <>
                    <circle
                      cx={n.xFt}
                      cy={n.yFt}
                      r={n.kind === "RISER_TOP" || n.kind === "RISER_BASE" ? hR * 1.05 : hR * 1.15}
                      fill={meta.fillColor}
                      stroke={meta.strokeColor}
                      strokeWidth={sw * 1.45}
                    />
                    <text
                      x={n.xFt}
                      y={n.yFt}
                      fontSize={Math.max(fs * 0.48, hR * 0.62)}
                      fill={meta.textColor}
                      style={CENTER_TEXT}
                    >
                      {shortLabel}
                    </text>
                  </>
                )}
              </g>
            );
          })}

          {/* Top-layer room name + hazard pills */}
          <g data-testid="sprinkler-room-labels-layer" style={{ pointerEvents: "none" }}>
            {d.rooms.map((r) => {
              if (!r.verticesFt.length) return null;
              const ex = r.sprinklerType === "EXCLUDED";
              const hazText = hazTag(ex ? "EXCLUDED" : (r.hazardClass ?? inp.hazardClass));
              const xs = r.verticesFt.map((v) => v.xFt);
              const ys = r.verticesFt.map((v) => v.yFt);
              const [rMinX, rMaxX] = [Math.min(...xs), Math.max(...xs)];
              const [rMinY, rMaxY] = [Math.min(...ys), Math.max(...ys)];
              const rH = Math.max(0, rMaxY - rMinY);
              const c = computePolygonCentroid(r.verticesFt);
              const nameFs = fs * 0.85;
              const hazFs = fs * 0.68;
              const pillW =
                Math.max(r.label.length * nameFs * 0.56, hazText.length * hazFs * 0.56) + fs * 1.1;
              const pillH = fs * 2.15;
              const labelX =
                rMaxX - rMinX > pillW + sw * 2
                  ? Math.max(rMinX + pillW / 2 + sw, Math.min(rMaxX - pillW / 2 - sw, c.xFt))
                  : c.xFt;
              const offset = Math.min(rH * 0.28, pillH / 2 + Math.max(fs * 0.35, sw * 2.5));
              const labelY = rH > pillH * 1.4 ? rMinY + offset : c.yFt;
              return (
                <g key={r.id} data-testid={`sprinkler-room-label-${r.id}`}>
                  <rect
                    x={labelX - pillW / 2}
                    y={labelY - pillH / 2}
                    width={pillW}
                    height={pillH}
                    rx={fs * 0.35}
                    ry={fs * 0.35}
                    fill="rgba(255,255,255,0.92)"
                    stroke="#cbd5e1"
                    strokeWidth={sw * 0.9}
                  />
                  <text
                    x={labelX}
                    y={labelY - fs * 0.42}
                    fontSize={nameFs}
                    fill={ex ? "#475569" : "#0f172a"}
                    style={{ ...CENTER_TEXT, fontWeight: 700 }}
                  >
                    {r.label}
                  </text>
                  <text
                    x={labelX}
                    y={labelY + fs * 0.46}
                    fontSize={hazFs}
                    fill={ex ? "#64748b" : "#475569"}
                    style={{ ...CENTER_TEXT, fontWeight: 600 }}
                  >
                    {hazText}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {/* Floating bottom mini inspector */}
        {selN || selE || selM ? (
          <div data-testid="sprinkler-mini-inspector" style={INSPECTOR_CARD_STYLE}>
            <div style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: 3 }}>
              <b
                style={{
                  fontSize: 12,
                  color: "#0f172a",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {inspectorTitle}
              </b>
              <span
                style={{
                  fontSize: 11,
                  color: "#475569",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {inspectorSub}
              </span>
              {selE ? (
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                  <label
                    htmlFor="inspector-pipe-size-select"
                    style={{ fontSize: 11, fontWeight: 700, color: "#334155", whiteSpace: "nowrap" }}
                  >
                    Size:
                  </label>
                  <select
                    id="inspector-pipe-size-select"
                    data-testid="inspector-pipe-size-select"
                    value={selE.nominalIn}
                    onChange={(e) => {
                      updateGraphEdge(selE.id, {
                        nominalIn: e.target.value as NominalPipeSize,
                        isSizeLocked: true,
                      });
                      recordManualSprinklerEdit();
                    }}
                    style={{
                      minHeight: 34,
                      borderRadius: 8,
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#f8fafc",
                      color: "#0f172a",
                      fontSize: 12,
                      fontWeight: 700,
                      padding: "0 8px",
                    }}
                  >
                    {NOMINAL_SIZES.map((sz) => (
                      <option key={sz} value={sz}>
                        {sys === "SI" ? `${DN_LABEL_BY_IN[sz]} (${sz}")` : `${sz}" (${DN_LABEL_BY_IN[sz]})`}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              data-testid="inspector-delete-btn"
              aria-label="Delete selected element"
              onClick={handleDeleteSelected}
              style={{
                minWidth: 44,
                minHeight: 44,
                padding: "0 10px",
                borderRadius: 10,
                border: "1px solid #fca5a5",
                backgroundColor: "#fee2e2",
                color: "#991b1b",
                fontSize: 12,
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>Delete</span>
            </button>
          </div>
        ) : null}
      </div>
    );
  },
);
