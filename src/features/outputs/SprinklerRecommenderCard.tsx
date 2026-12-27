import { recommendSprinkler } from "../../engine/index";
import type { AFSSResult, CeilingConstruction, ProjectInput } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import { formatEnumLabel } from "../mobile/mobileDisplayFormatters";

export interface SprinklerRecommenderCardProps {
  lastResult?: AFSSResult | null;
  projectInput?: ProjectInput;
}

const PRESERVED_ACRONYMS = new Set(["ESFR", "CMSA"]);

function formatSprinklerEnum(value: string): string {
  const key = value.trim().toUpperCase();
  if (PRESERVED_ACRONYMS.has(key)) {
    return key;
  }
  return formatEnumLabel(value);
}

const TEMP_RATING_LABELS: Record<number, string> = {
  155: "155°F / 68°C",
  200: "200°F / 93°C",
  286: "286°F / 141°C",
  360: "360°F / 182°C",
};

function formatTempRating(tempF: number): string {
  if (TEMP_RATING_LABELS[tempF]) {
    return TEMP_RATING_LABELS[tempF];
  }
  const tempC = Math.round(((tempF - 32) * 5) / 9);
  return `${tempF}°F / ${tempC}°C`;
}

function getAmbientPresetValue(tempF?: number): string {
  if (tempF === undefined) return "";
  if (tempF <= 100) return "100";
  if (tempF <= 150) return "135";
  if (tempF <= 225) return "190";
  return "260";
}

export function SprinklerRecommenderCard(props: SprinklerRecommenderCardProps) {
  const storeLastResult = useAFSSStore((s) => s.lastResult);
  const storeProjectInput = useAFSSStore((s) => s.projectInput);
  const setMaxAmbientCeilingTempF = useAFSSStore((s) => s.setMaxAmbientCeilingTempF);
  const setCeilingConstruction = useAFSSStore((s) => s.setCeilingConstruction);

  const lastResult = props.lastResult !== undefined ? props.lastResult : storeLastResult;
  const projectInput = props.projectInput ?? storeProjectInput;

  const recommendation = lastResult?.payload?.sprinklerRecommendation ?? recommendSprinkler(projectInput);
  const isTier4 = Boolean(recommendation.tier4Advisory);

  return (
    <section
      data-testid="sprinkler-recommender-card"
      aria-label="NFPA 13 Sprinkler Recommender Matrix"
      style={{
        backgroundColor: "#ffffff",
        border: isTier4 ? "1px solid #f59e0b" : "1px solid #cbd5e1",
        borderRadius: "10px",
        padding: "14px 16px",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px",
          marginBottom: "10px",
        }}
      >
        <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a" }}>
          Sprinkler Recommender Matrix (NFPA 13 Table 7.2.4.1)
        </div>
        {isTier4 ? (
          <span
            data-testid="sprinkler-tier4-advisory-pill"
            style={{
              fontSize: "11px",
              fontWeight: 700,
              padding: "2px 8px",
              borderRadius: "9999px",
              backgroundColor: "#fef3c7",
              color: "#92400e",
              border: "1px solid #f59e0b",
            }}
          >
            [Tier 4 Advisory]
          </span>
        ) : null}
      </div>

      <dl
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          gap: "10px",
          margin: "0 0 12px 0",
          fontSize: "12px",
        }}
      >
        <div style={{ margin: 0 }}>
          <dt style={{ color: "#64748b", fontWeight: 600 }}>Recommended Type</dt>
          <dd
            data-recommended-type={recommendation.recommendedType}
            style={{ margin: "2px 0 0 0", color: "#0f172a", fontWeight: 700, fontSize: "13px" }}
          >
            {formatSprinklerEnum(recommendation.recommendedType)}
          </dd>
        </div>

        <div style={{ margin: 0 }}>
          <dt style={{ color: "#64748b", fontWeight: 600 }}>K-Factor</dt>
          <dd style={{ margin: "2px 0 0 0", color: "#0f172a", fontWeight: 700, fontSize: "13px" }}>
            K-{recommendation.recommendedKFactor}
          </dd>
        </div>

        <div style={{ margin: 0 }}>
          <dt style={{ color: "#64748b", fontWeight: 600 }}>Temp Rating (Table 7.2.4.1)</dt>
          <dd
            data-temperature-class={recommendation.temperatureClass}
            style={{ margin: "2px 0 0 0", color: "#0f172a", fontWeight: 700, fontSize: "13px" }}
          >
            {formatTempRating(recommendation.temperatureRatingF)}
            {recommendation.temperatureClass
              ? ` (${formatSprinklerEnum(recommendation.temperatureClass)})`
              : ""}
          </dd>
        </div>

        <div style={{ margin: 0 }}>
          <dt style={{ color: "#64748b", fontWeight: 600 }}>Orientation</dt>
          <dd
            data-orientation={recommendation.orientation}
            style={{ margin: "2px 0 0 0", color: "#0f172a", fontWeight: 700, fontSize: "13px" }}
          >
            {formatSprinklerEnum(recommendation.orientation)}
          </dd>
        </div>
      </dl>
      <span aria-hidden="true" style={{ display: "none" }}>
        {`${recommendation.recommendedType} ${recommendation.temperatureClass} ${recommendation.orientation}`}
      </span>

      {recommendation.rationale ? (
        <div
          data-testid="sprinkler-recommender-rationale"
          style={{
            fontSize: "12px",
            color: "#334155",
            backgroundColor: "#f8fafc",
            border: "1px solid #e2e8f0",
            borderRadius: "6px",
            padding: "8px 10px",
            marginBottom: "10px",
            lineHeight: 1.4,
          }}
        >
          {recommendation.rationale}
        </div>
      ) : null}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
          gap: "10px",
          fontSize: "12px",
        }}
      >
        <div>
          <label
            htmlFor="select-ambient-temp-preset"
            style={{ display: "block", fontWeight: 600, color: "#334155", marginBottom: "4px" }}
          >
            Ambient Temp Band
          </label>
          <select
            id="select-ambient-temp-preset"
            name="select-ambient-temp-preset"
            data-testid="select-ambient-temp-preset"
            value={getAmbientPresetValue(projectInput.maxAmbientCeilingTempF)}
            onChange={(e) => {
              const raw = e.target.value;
              setMaxAmbientCeilingTempF(raw === "" ? undefined : Number(raw));
            }}
            style={{
              width: "100%",
              padding: "6px 8px",
              fontSize: "12px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#0f172a",
            }}
          >
            <option value="">Default (≤ 100°F / 38°C)</option>
            <option value="100">≤ 100°F (38°C) — Ordinary 155°F</option>
            <option value="135">101–150°F (39–66°C) — Intermediate 200°F</option>
            <option value="190">151–225°F (67–107°C) — High 286°F</option>
            <option value="260">&gt; 225°F (&gt; 107°C) — Extra High 360°F</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="select-ceiling-construction"
            style={{ display: "block", fontWeight: 600, color: "#334155", marginBottom: "4px" }}
          >
            Ceiling Construction
          </label>
          <select
            id="select-ceiling-construction"
            name="select-ceiling-construction"
            data-testid="select-ceiling-construction"
            value={projectInput.ceilingConstruction ?? ""}
            onChange={(e) => {
              const raw = e.target.value;
              setCeilingConstruction(raw === "" ? undefined : (raw as CeilingConstruction));
            }}
            style={{
              width: "100%",
              padding: "6px 8px",
              fontSize: "12px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#0f172a",
            }}
          >
            <option value="">Auto / Unspecified</option>
            <option value="FINISHED_SUSPENDED">Finished / Suspended Ceiling</option>
            <option value="EXPOSED_UNOBSTRUCTED">Exposed / Unobstructed Structure</option>
            <option value="CORRIDOR_NARROW">Narrow Corridor (LH / OH1)</option>
          </select>
        </div>
      </div>
    </section>
  );
}
