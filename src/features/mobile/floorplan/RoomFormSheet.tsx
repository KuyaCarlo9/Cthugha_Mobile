import { AlertOctagon, AlertTriangle, Copy, Save, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ftToM, mToFt } from "../../../engine/units";
import type {
  CeilingConstruction,
  HazardClass,
  KFactor,
  RoomPolygon,
  RoomSprinklerType,
} from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";

export interface RoomFormSheetProps {
  isOpen: boolean;
  floorId: string;
  editingRoom?: RoomPolygon | null;
  onClose: () => void;
}
type Shape = "RECT" | "POLY";
type Opt = readonly [string, string];
type Draft = {
  name: string;
  occ: string;
  shape: Shape;
  ox: number;
  oy: number;
  len: string;
  wid: string;
  verts: Array<{ x: string; y: string }>;
  haz: HazardClass | "";
  ceil: string;
  spr: RoomSprinklerType;
  k: KFactor;
  temp: number;
  cc: CeilingConstruction;
};

const HAZARDS: Opt[] = [
  ["LH", "Light Hazard (LH)"],
  ["OH1", "Ordinary Hazard 1 (OH1)"],
  ["OH2", "Ordinary Hazard 2 (OH2)"],
  ["EH1", "Extra Hazard 1 (EH1)"],
  ["EH2", "Extra Hazard 2 (EH2)"],
  ["STORAGE_OVER_12FT", "Storage > 12 ft (ESFR/CMSA)"],
];
const SPRINKLERS: Opt[] = [
  ["PENDENT", "Pendent"],
  ["UPRIGHT", "Upright"],
  ["SIDEWALL", "Sidewall"],
  ["CONCEALED", "Concealed"],
  ["EXCLUDED", "Excluded (0 wet sprinklers)"],
];
const K_OPTS: Opt[] = [5.6, 8, 11.2, 14, 16.8, 19.6, 22.4, 25.2, 28, 33.6].map((k) => [
  String(k),
  `K-${k.toFixed(1)}`,
]);
const T_OPTS: Opt[] = [155, 200, 286, 360].map((t) => [String(t), `${t} °F`]);
const CC_OPTS: Opt[] = [
  ["FINISHED_SUSPENDED", "Finished / Suspended"],
  ["EXPOSED_UNOBSTRUCTED", "Exposed / Unobstructed"],
  ["CORRIDOR_NARROW", "Corridor / Narrow"],
];

const CSS = `.rfs-bg{position:fixed;inset:0;z-index:60;margin:0;padding:0;border:0;width:100%;height:100%;max-width:none;max-height:none;background:rgba(15,23,42,.55);display:flex;align-items:flex-end;justify-content:center}.rfs-s{width:100%;max-width:430px;max-height:92vh;background:#f8fafc;border-radius:16px 16px 0 0;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 -10px 30px rgba(15,23,42,.25)}.rfs-bar{display:flex;align-items:center;gap:6px;padding:10px 12px;background:#fff}.rfs-hd{justify-content:space-between;border-bottom:1px solid #e2e8f0}.rfs-ft{border-top:1px solid #e2e8f0}.rfs-t{margin:0;font-size:16px;font-weight:700;color:#0f172a}.rfs-b{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:11px}.rfs-g2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.rfs-l{display:block;font-size:12px;font-weight:600;color:#334155;margin-bottom:4px}.rfs-i{width:100%;min-height:44px;padding:8px 10px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font-size:14px;box-sizing:border-box}.rfs-i:focus-visible{outline:2px solid #0369a1;border-color:#0369a1}.rfs-btn{min-height:44px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:0 10px;white-space:nowrap;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a}.rfs-btn:disabled{opacity:.45;cursor:not-allowed}.rfs-ic{min-width:44px;padding:0}.rfs-p{flex:1;border-color:#0369a1;background:#0369a1;color:#fff}.rfs-sf{border-color:#0369a1;background:#e0f2fe;color:#0c4a6e}.rfs-sg{background:#fff;color:#334155}.rfs-sg[data-active="true"]{border:1.5px solid #0369a1;background:#e0f2fe;color:#0c4a6e}.rfs-ad{border:1px dashed #0369a1;background:#f0f9ff;color:#0369a1}.rfs-dl{border-color:#fca5a5;background:#fef2f2;color:#991b1b}.rfs-e{color:#b91c1c;font-size:12px;margin:4px 0 0}.rfs-n{color:#475569;font-size:12px;margin:4px 0 0}.rfs-py{display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:10px;background:#fff;border:1px solid #cbd5e1}.rfs-pr{display:grid;grid-template-columns:28px 1fr 1fr 44px;gap:6px;align-items:center}.rfs-pi{font-size:12px;font-weight:600;color:#64748b}.rfs-al{margin-top:6px;padding:8px 10px;border-radius:8px;font-size:12px;display:flex;gap:6px;align-items:center}.rfs-am{background:#fffbeb;border:1px solid #f59e0b;color:#92400e}.rfs-rd{background:#fef2f2;border:1px solid #ef4444;color:#991b1b}`;

const fmt = (ft: number, si: boolean) => (si ? ftToM(ft) : ft).toFixed(2).replace(/\.?0+$/, "");
const toFt = (raw: string, si: boolean) => {
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? (si ? mToFt(n) : n) : Number.NaN;
};
const bounds = (vs: Array<{ xFt: number; yFt: number }>) => ({
  x0: Math.min(...vs.map((v) => v.xFt)),
  x1: Math.max(...vs.map((v) => v.xFt)),
  y0: Math.min(...vs.map((v) => v.yFt)),
  y1: Math.max(...vs.map((v) => v.yFt)),
});
const isRect = (vs: Array<{ xFt: number; yFt: number }>) =>
  vs.length === 4 &&
  new Set(vs.map((v) => Math.round(v.xFt * 1e3))).size === 2 &&
  new Set(vs.map((v) => Math.round(v.yFt * 1e3))).size === 2;

function initDraft(r: RoomPolygon | null | undefined, si: boolean): Draft {
  const s = si ? "6" : "20";
  if (!r)
    return {
      name: "",
      occ: "",
      shape: "RECT",
      ox: 0,
      oy: 0,
      len: "",
      wid: "",
      verts: [
        { x: "0", y: "0" },
        { x: s, y: "0" },
        { x: s, y: s },
      ],
      haz: "",
      ceil: "",
      spr: "PENDENT",
      k: 5.6,
      temp: 155,
      cc: "FINISHED_SUSPENDED",
    };
  const b = bounds(r.verticesFt);
  return {
    name: r.label,
    occ: r.occupancyLabel ?? "",
    shape: isRect(r.verticesFt) ? "RECT" : "POLY",
    ox: b.x0,
    oy: b.y0,
    len: fmt(b.x1 - b.x0, si),
    wid: fmt(b.y1 - b.y0, si),
    verts: r.verticesFt.map((v) => ({ x: fmt(v.xFt, si), y: fmt(v.yFt, si) })),
    haz: r.hazardClass ?? "",
    ceil: fmt(r.ceilingHeightFt, si),
    spr: r.sprinklerType ?? "PENDENT",
    k: r.kFactor ?? 5.6,
    temp: r.temperatureRatingF ?? 155,
    cc: r.ceilingConstruction ?? "FINISHED_SUSPENDED",
  };
}

function validate(d: Draft, si: boolean, ceilFt: number) {
  const err: Record<string, string> = {};
  if (!d.name.trim()) err.name = "Room name is required.";
  if (!d.haz) err.haz = "Select a hazard class.";
  if (!Number.isFinite(ceilFt) || ceilFt <= 0) err.ceil = "Ceiling height must be greater than 0.";
  let verticesFt: Array<{ xFt: number; yFt: number }> = [];
  if (d.shape === "RECT") {
    const [l, w] = [toFt(d.len, si), toFt(d.wid, si)];
    if (!Number.isFinite(l) || l <= 0) err.len = "Length must be greater than 0.";
    if (!Number.isFinite(w) || w <= 0) err.wid = "Width must be greater than 0.";
    if (!err.len && !err.wid)
      verticesFt = [
        { xFt: d.ox, yFt: d.oy },
        { xFt: d.ox + l, yFt: d.oy },
        { xFt: d.ox + l, yFt: d.oy + w },
        { xFt: d.ox, yFt: d.oy + w },
      ];
  } else if (d.verts.length < 3) err.poly = "Custom polygon requires at least 3 corners.";
  else {
    const pts = d.verts.map((v) => ({ xFt: toFt(v.x, si), yFt: toFt(v.y, si) }));
    if (pts.some((p) => !Number.isFinite(p.xFt) || !Number.isFinite(p.yFt))) {
      err.poly = "All corner X and Y coordinates must be valid numbers.";
    } else verticesFt = pts;
  }
  return { err, verticesFt };
}

export function RoomFormSheet({ isOpen, floorId, editingRoom, onClose }: RoomFormSheetProps) {
  const unitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const addRoom = useAFSSStore((s) => s.addRoomWithDetails);
  const updateRoom = useAFSSStore((s) => s.updateRoomDetails);
  const copyRoom = useAFSSStore((s) => s.copyRoom);
  const si = unitSystem === "SI";
  const u = si ? "m" : "ft";
  const [d, setD] = useState<Draft>(() => initDraft(editingRoom, si));
  const [e, setE] = useState<Record<string, string>>({});
  const patch = (n: Partial<Draft>) => setD((p) => ({ ...p, ...n }));

  useEffect(() => {
    if (isOpen) {
      setE({});
      setD(initDraft(editingRoom, si));
    }
  }, [isOpen, editingRoom, si]);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  const ceilFt = toFt(d.ceil, si);
  const red = Number.isFinite(ceilFt) && ceilFt > 30;
  const amber = Number.isFinite(ceilFt) && ceilFt > 15 && !red;

  const setShape = (next: Shape) => {
    if (next === d.shape) return;
    if (next === "POLY") {
      const [l, w] = [toFt(d.len, si), toFt(d.wid, si)];
      const [len, wid] = [Number.isFinite(l) && l > 0 ? l : 20, Number.isFinite(w) && w > 0 ? w : 20];
      const pts = [
        [d.ox, d.oy],
        [d.ox + len, d.oy],
        [d.ox + len, d.oy + wid],
        [d.ox, d.oy + wid],
      ];
      return patch({ shape: "POLY", verts: pts.map(([x, y]) => ({ x: fmt(x, si), y: fmt(y, si) })) });
    }
    const pts = d.verts.map((v) => ({ xFt: toFt(v.x, si), yFt: toFt(v.y, si) }));
    const ok = pts.filter((p) => Number.isFinite(p.xFt) && Number.isFinite(p.yFt));
    const b = ok.length >= 2 ? bounds(ok) : null;
    patch({
      shape: "RECT",
      ...(b
        ? {
            ox: b.x0,
            oy: b.y0,
            len: fmt(Math.max(1, b.x1 - b.x0), si),
            wid: fmt(Math.max(1, b.y1 - b.y0), si),
          }
        : {}),
    });
  };

  const save = (alsoCopy: boolean) => {
    const { err, verticesFt } = validate(d, si, ceilFt);
    if (Object.keys(err).length > 0) return setE(err);
    const body = {
      floorId,
      label: d.name.trim(),
      occupancyLabel: d.occ.trim() || undefined,
      hazardClass: d.haz as HazardClass,
      ceilingHeightFt: ceilFt,
      sprinklerType: d.spr,
      kFactor: d.k,
      temperatureRatingF: d.temp,
      ceilingConstruction: d.cc,
      verticesFt,
    };
    let id: string;
    if (editingRoom) {
      updateRoom(editingRoom.id, body);
      id = editingRoom.id;
    } else id = addRoom(body);
    if (alsoCopy) copyRoom(id);
    onClose();
  };

  const setPt = (i: number, k: "x" | "y", v: string) =>
    patch({ verts: d.verts.map((p, j) => (j === i ? { ...p, [k]: v } : p)) });
  const addPt = () => {
    const last = d.verts[d.verts.length - 1] ?? { x: "0", y: "0" };
    patch({
      verts: [
        ...d.verts,
        { x: String(Number(((Number.parseFloat(last.x) || 0) + (si ? 1 : 4)).toFixed(2))), y: last.y },
      ],
    });
  };

  const sel = (
    id: string,
    lbl: string,
    val: string,
    opts: Opt[],
    onChg: (v: string) => void,
    tid?: string,
    ph?: string,
    err?: string,
  ) => (
    <div>
      <label htmlFor={id} className="rfs-l">
        {lbl}
      </label>
      <select
        id={id}
        name={id}
        data-testid={tid}
        value={val}
        className="rfs-i"
        onChange={(ev) => onChg(ev.target.value)}
      >
        {ph && <option value="">{ph}</option>}
        {opts.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      {err && <p className="rfs-e">{err}</p>}
    </div>
  );
  const inp = (
    id: string,
    lbl: string,
    val: string,
    onChg: (v: string) => void,
    ph: string,
    num?: boolean,
    err?: string,
    tid?: string,
  ) => (
    <div>
      <label htmlFor={id} className="rfs-l">
        {lbl}
      </label>
      <input
        id={id}
        name={id}
        data-testid={tid}
        type={num ? "number" : "text"}
        step={num ? "any" : undefined}
        inputMode={num ? "decimal" : undefined}
        value={val}
        placeholder={ph}
        className="rfs-i"
        onChange={(ev) => onChg(ev.target.value)}
      />
      {err && <p className="rfs-e">{err}</p>}
    </div>
  );

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="rfs-t"
      data-testid="room-form-sheet"
      className="rfs-bg"
      onClick={(ev) => ev.target === ev.currentTarget && onClose()}
    >
      <style>{CSS}</style>
      <div className="rfs-s">
        <div className="rfs-bar rfs-hd">
          <h2 id="rfs-t" className="rfs-t">
            {editingRoom ? "Edit Room" : "Add Room"}
          </h2>
          <button type="button" aria-label="Close room form" onClick={onClose} className="rfs-btn rfs-ic">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="rfs-b">
          {inp(
            "rf-n",
            "Room Name *",
            d.name,
            (v) => patch({ name: v }),
            "e.g., Main Office",
            false,
            e.name,
            "room-name-input",
          )}
          {inp(
            "rf-o",
            "Occupancy Label",
            d.occ,
            (v) => patch({ occ: v }),
            "e.g., Office, Storage, Lobby, Electrical Room",
          )}
          <div>
            <span className="rfs-l">Room Shape</span>
            <div className="rfs-g2">
              <button
                type="button"
                data-active={d.shape === "RECT"}
                onClick={() => setShape("RECT")}
                className="rfs-btn rfs-sg"
              >
                Rectangle (L × W)
              </button>
              <button
                type="button"
                data-active={d.shape === "POLY"}
                onClick={() => setShape("POLY")}
                className="rfs-btn rfs-sg"
              >
                Custom Polygon
              </button>
            </div>
          </div>
          {d.shape === "RECT" ? (
            <div className="rfs-g2">
              {inp("rf-l", `Length (${u}) *`, d.len, (v) => patch({ len: v }), `0 ${u}`, true, e.len)}
              {inp("rf-w", `Width (${u}) *`, d.wid, (v) => patch({ wid: v }), `0 ${u}`, true, e.wid)}
            </div>
          ) : (
            <div className="rfs-py">
              <span className="rfs-l" style={{ margin: 0 }}>
                Corner Vertices ({u}) — min 3
              </span>
              {d.verts.map((v, i) => (
                <div key={i} className="rfs-pr">
                  <span className="rfs-pi">#{i + 1}</span>
                  {(["x", "y"] as const).map((ax) => (
                    <input
                      key={ax}
                      id={`rf-v-${i}-${ax}`}
                      name={`rf-v-${i}-${ax}`}
                      type="number"
                      step="any"
                      inputMode="decimal"
                      aria-label={`Corner ${i + 1} ${ax.toUpperCase()} (${u})`}
                      value={v[ax]}
                      placeholder={`${ax.toUpperCase()} (${u})`}
                      className="rfs-i"
                      onChange={(ev) => setPt(i, ax, ev.target.value)}
                    />
                  ))}
                  <button
                    type="button"
                    aria-label={`Remove corner ${i + 1}`}
                    disabled={d.verts.length <= 3}
                    onClick={() => patch({ verts: d.verts.filter((_, j) => j !== i) })}
                    className="rfs-btn rfs-ic rfs-dl"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
              <button type="button" onClick={addPt} className="rfs-btn rfs-ad">
                + Add Corner
              </button>
              {e.poly && <p className="rfs-e">{e.poly}</p>}
            </div>
          )}
          {sel(
            "rf-h",
            "Hazard Class *",
            d.haz,
            HAZARDS,
            (v) => patch({ haz: v as HazardClass | "" }),
            "room-hazard-select",
            "Select hazard class...",
            e.haz,
          )}
          <div>
            {inp(
              "rf-c",
              `Ceiling Height (${u}) *`,
              d.ceil,
              (v) => patch({ ceil: v }),
              `0 ${u}`,
              true,
              e.ceil,
            )}
            {amber && (
              <div role="alert" className="rfs-al rfs-am">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>High ceiling: adjusts elevation, drop lengths &amp; hangers</span>
              </div>
            )}
            {red && (
              <div role="alert" className="rfs-al rfs-rd">
                <AlertOctagon size={15} aria-hidden="true" />
                <span>Over 9.1 m (30 ft): ESFR/CMSA storage rules apply</span>
              </div>
            )}
          </div>
          <div>
            {sel(
              "rf-sp",
              "Sprinkler Type",
              d.spr,
              SPRINKLERS,
              (v) => patch({ spr: v as RoomSprinklerType }),
              "room-sprinkler-type-select",
            )}
            {d.spr === "EXCLUDED" && (
              <p className="rfs-n">Room will receive 0 wet sprinklers (e.g. Electrical/Server Room).</p>
            )}
          </div>
          <div className="rfs-g2">
            {sel("rf-k", "K-Factor", String(d.k), K_OPTS, (v) => patch({ k: Number(v) as KFactor }))}
            {sel("rf-tp", "Temperature (°F)", String(d.temp), T_OPTS, (v) => patch({ temp: Number(v) }))}
          </div>
          {sel("rf-cc", "Ceiling Construction", d.cc, CC_OPTS, (v) =>
            patch({ cc: v as CeilingConstruction }),
          )}
        </div>
        <div className="rfs-bar rfs-ft">
          <button type="button" onClick={onClose} className="rfs-btn">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => save(false)}
            data-testid="save-room-btn"
            className="rfs-btn rfs-p"
          >
            <Save size={15} aria-hidden="true" />
            Save Room
          </button>
          <button type="button" onClick={() => save(true)} className="rfs-btn rfs-sf">
            <Copy size={15} aria-hidden="true" />
            Save &amp; Copy
          </button>
        </div>
      </div>
    </dialog>
  );
}
