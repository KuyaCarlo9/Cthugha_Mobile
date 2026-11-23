import type { ReactNode } from "react";
import { psiToBar } from "../../engine/units";
import type { AFSSResult } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import {
  type DisplayUnitSystem,
  type InputReadiness,
  formatFlow,
  formatJockeyFlow,
  formatPipeNominal,
  formatPressure,
  formatPressureNumberUS,
  formatRatedFlow,
  formatRatedPressure,
  formatTankVolume,
  formatVelocity,
} from "./formatters";

export interface ExecutiveVerdictCardsL1Props {
  inputReadiness?: InputReadiness;
  lastResult?: AFSSResult | null;
  displayUnitSystem?: DisplayUnitSystem;
}

interface CardShellProps {
  testId: string;
  label: string;
  badge?: string;
  children: ReactNode;
}

function CardShell({ testId, label, badge, children }: CardShellProps) {
  return (
    <article
      data-testid={testId}
      style={{
        backgroundColor: "#ffffff",
        border: "1px solid #cbd5e1",
        borderRadius: "10px",
        padding: "14px 16px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "8px",
        boxShadow: "0 1px 2px rgba(15, 23, 42, 0.05)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
        <span
          style={{
            fontSize: "12px",
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: "0.04em",
            color: "#475569",
          }}
        >
          {label}
        </span>
        {badge ? (
          <span
            style={{
              fontSize: "11px",
              fontWeight: 600,
              padding: "2px 6px",
              borderRadius: "4px",
              backgroundColor: "#f1f5f9",
              color: "#334155",
            }}
          >
            {badge}
          </span>
        ) : null}
      </div>
      {children}
    </article>
  );
}

function PlaceholderCardBody({ reason }: { reason: string }) {
  return (
    <>
      <div
        data-testid="kpi-value-placeholder"
        style={{ fontSize: "24px", fontWeight: 700, color: "#64748b", lineHeight: 1.2 }}
      >
        —
      </div>
      <div style={{ fontSize: "12px", color: "#64748b" }}>{reason}</div>
    </>
  );
}

export function ExecutiveVerdictCardsL1(props: ExecutiveVerdictCardsL1Props) {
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
    const reason =
      inputReadiness === "AWAITING_REQUIRED_INPUT"
        ? "Awaiting required conditional input"
        : "Blocked by engineering boundary";
    return (
      <section
        aria-label="Executive Verdict KPIs"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: "12px",
        }}
      >
        <CardShell testId="kpi-card-fire-pump" label="Fire Pump Verdict">
          <PlaceholderCardBody reason={reason} />
        </CardShell>
        <CardShell testId="kpi-card-jockey-pump" label="Jockey Pump Verdict">
          <PlaceholderCardBody reason={reason} />
        </CardShell>
        <CardShell testId="kpi-card-cistern-tank" label="Water Storage Cistern">
          <PlaceholderCardBody reason={reason} />
        </CardShell>
        <CardShell testId="kpi-card-main-riser" label="Main Riser & Feed">
          <PlaceholderCardBody reason={reason} />
        </CardShell>
      </section>
    );
  }

  const { demand, equipment, pipeSchedule } = lastResult.payload!;
  const altUnit: DisplayUnitSystem = displayUnitSystem === "SI" ? "US" : "SI";
  const munEval = equipment.municipalEvaluation;
  const isMunicipalPass = Boolean(munEval?.passesWithMargin);
  const isMunicipalBooster = munEval !== null && !munEval.passesWithMargin;

  // Card 1: Fire Pump / Municipal Supply Verdict
  const renderFirePumpCard = () => {
    if (isMunicipalPass && munEval) {
      const availActive = formatPressure(munEval.availablePressureAtDemandPsi, displayUnitSystem);
      const availAlt = formatPressure(munEval.availablePressureAtDemandPsi, altUnit);
      const demandActive = formatPressure(demand.systemDemandPressurePsi, displayUnitSystem);
      const demandAlt = formatPressure(demand.systemDemandPressurePsi, altUnit);
      const cushionActive = formatPressure(munEval.cushionPsi, displayUnitSystem);
      const cushionAlt = formatPressure(munEval.cushionPsi, altUnit);

      return (
        <CardShell testId="kpi-card-fire-pump" label="Water Supply Verdict" badge="Municipal Pass">
          <div style={{ fontSize: "17px", fontWeight: 700, color: "#15803d", lineHeight: 1.25 }}>
            MUNICIPAL SUPPLY ADEQUATE
          </div>
          <div style={{ fontSize: "13px", fontWeight: 600, color: "#0f172a" }}>
            Avail {availActive} vs. Req {demandActive} (+{cushionActive} cushion)
          </div>
          <div style={{ fontSize: "12px", color: "#475569" }}>
            Alt: Avail {availAlt} vs. Req {demandAlt} (+{cushionAlt}) · NFPA 13 §28.2.1
          </div>
        </CardShell>
      );
    }

    const pumpSI = `${formatRatedFlow(equipment.ratedFlowGpm, "SI")} @ ${formatRatedPressure(equipment.ratedNetPressurePsi, "SI")}`;
    const pumpUS = `${formatRatedFlow(equipment.ratedFlowGpm, "US")} @ ${formatRatedPressure(equipment.ratedNetPressurePsi, "US")}`;
    const pumpPrimary = displayUnitSystem === "SI" ? pumpSI : pumpUS;
    const pumpSecondary = displayUnitSystem === "SI" ? pumpUS : pumpSI;

    const rawDemandPrimary = `${formatFlow(demand.pumpDemandFlowGpm, displayUnitSystem)} @ ${formatPressure(demand.systemDemandPressurePsi, displayUnitSystem)}`;
    const rawDemandSecondary = `${formatFlow(demand.pumpDemandFlowGpm, altUnit)} @ ${formatPressure(demand.systemDemandPressurePsi, altUnit)}`;

    if (isMunicipalBooster && munEval) {
      const suctionPsi = Math.max(0, munEval.availablePressureAtDemandPsi);
      return (
        <CardShell testId="kpi-card-fire-pump" label="Fire Pump Verdict" badge="Municipal Booster">
          <div style={{ fontSize: "15px", fontWeight: 700, color: "#b45309", lineHeight: 1.25 }}>
            MUNICIPAL INSUFFICIENT — BOOSTER PUMP: {pumpPrimary} NET
          </div>
          <div style={{ fontSize: "13px", fontWeight: 600, color: "#334155" }}>{pumpSecondary} NET</div>
          <div style={{ fontSize: "12px", color: "#475569" }}>
            Demand: {rawDemandPrimary} ({rawDemandSecondary}) · Suction:{" "}
            {formatPressure(suctionPsi, displayUnitSystem)} ({formatPressure(suctionPsi, altUnit)}) · Deficit:{" "}
            {formatPressure(munEval.cushionPsi, displayUnitSystem)}
          </div>
        </CardShell>
      );
    }

    return (
      <CardShell testId="kpi-card-fire-pump" label="Fire Pump Verdict" badge="NFPA 20">
        <div style={{ fontSize: "19px", fontWeight: 700, color: "#0f172a", lineHeight: 1.25 }}>
          {pumpPrimary}
        </div>
        <div style={{ fontSize: "13px", fontWeight: 600, color: "#334155" }}>{pumpSecondary}</div>
        <div style={{ fontSize: "12px", color: "#475569" }}>
          Demand: {rawDemandPrimary} ({rawDemandSecondary}) · NFPA 20 §4.10.1 & Table 4.22(a)
        </div>
      </CardShell>
    );
  };

  // Card 2: Jockey Pump Verdict
  const renderJockeyPumpCard = () => {
    if (isMunicipalPass) {
      const staticActive = formatPressure(equipment.churnTotalDischargePressurePsi, displayUnitSystem);
      const staticAlt = formatPressure(equipment.churnTotalDischargePressurePsi, altUnit);
      const limitActive = formatPressure(175, displayUnitSystem);
      const limitAlt = formatPressure(175, altUnit);
      return (
        <CardShell testId="kpi-card-jockey-pump" label="Jockey Pump Verdict" badge="Direct Supply">
          <div style={{ fontSize: "16px", fontWeight: 700, color: "#0f172a", lineHeight: 1.25 }}>
            NO FIRE / JOCKEY PUMP REQUIRED
          </div>
          <div style={{ fontSize: "13px", color: "#334155" }}>
            Static municipal pressure: {staticActive} ({staticAlt})
          </div>
          <div style={{ fontSize: "12px", color: "#475569" }}>
            Component rating limit: {limitActive} ({limitAlt}) · NFPA 13 §7.2.3
          </div>
        </CardShell>
      );
    }

    const jockeyStopSI = psiToBar(equipment.jockeyStopPsi).toFixed(2);
    const jockeyStartSI = psiToBar(equipment.jockeyStartPsi).toFixed(2);
    const jockeySI = `${formatJockeyFlow(equipment.jockeyFlowGpm, "SI")} @ ${jockeyStopSI} / ${jockeyStartSI} bar`;

    const jockeyStopUS = formatPressureNumberUS(equipment.jockeyStopPsi);
    const jockeyStartUS = formatPressureNumberUS(equipment.jockeyStartPsi);
    const jockeyUS = `${formatJockeyFlow(equipment.jockeyFlowGpm, "US")} @ ${jockeyStopUS} PSI Stop / ${jockeyStartUS} PSI Start`;

    const jockeyPrimary = displayUnitSystem === "SI" ? jockeySI : jockeyUS;
    const jockeySecondary = displayUnitSystem === "SI" ? jockeyUS : jockeySI;

    const fpCutInPrimary = formatRatedPressure(equipment.firePumpStartPsi, displayUnitSystem);
    const fpCutInSecondary = formatRatedPressure(equipment.firePumpStartPsi, altUnit);

    return (
      <CardShell testId="kpi-card-jockey-pump" label="Jockey Pump Verdict" badge="NFPA 20 §4.28">
        <div style={{ fontSize: "16px", fontWeight: 700, color: "#0f172a", lineHeight: 1.25 }}>
          {jockeyPrimary}
        </div>
        <div style={{ fontSize: "13px", fontWeight: 600, color: "#334155" }}>{jockeySecondary}</div>
        <div style={{ fontSize: "12px", color: "#475569" }}>
          Fire Pump Cut-in: {fpCutInPrimary} ({fpCutInSecondary}) · 1% rule note:{" "}
          {equipment.jockeyAdvisory1PctGpm.toFixed(1)} GPM (
          {Math.round(equipment.jockeyAdvisory1PctGpm * 3.785411784).toLocaleString("en-US")} L/min)
          {equipment.exceeds175PsiStandardRating ? " · Churn > 175 PSI" : ""}
        </div>
      </CardShell>
    );
  };

  // Card 3: Water Storage Cistern — Effective Volume
  const renderCisternCard = () => {
    const volSI = formatTankVolume(equipment.tankEffectiveVolumeGal, "SI");
    const volUS = formatTankVolume(equipment.tankEffectiveVolumeGal, "US");
    const volPrimary = displayUnitSystem === "SI" ? volSI : volUS;
    const volSecondary = displayUnitSystem === "SI" ? volUS : volSI;

    const tankDemandPrimary = formatFlow(demand.tankDemandFlowGpm, displayUnitSystem);
    const tankDemandSecondary = formatFlow(demand.tankDemandFlowGpm, altUnit);

    if (isMunicipalPass) {
      return (
        <CardShell testId="kpi-card-cistern-tank" label="Water Storage Cistern" badge="Direct Supply">
          <div style={{ fontSize: "15px", fontWeight: 700, color: "#0f172a", lineHeight: 1.25 }}>
            NO PRIVATE CISTERN REQUIRED (DIRECT CITY SUPPLY)
          </div>
          <div style={{ fontSize: "13px", fontWeight: 600, color: "#334155" }}>
            Advisory reserve equiv: {volPrimary} ({volSecondary})
          </div>
          <div style={{ fontSize: "12px", color: "#475569" }}>
            {demand.durationMinutes}-min duration @ {tankDemandPrimary} ({tankDemandSecondary}) if AHJ
            requires reserve
          </div>
        </CardShell>
      );
    }

    const lowMunResidual =
      isMunicipalBooster && munEval !== null && munEval.availablePressureAtDemandPsi < 20.0;

    return (
      <CardShell
        testId="kpi-card-cistern-tank"
        label={isMunicipalBooster ? "Break Tank / Cistern Volume" : "Water Storage Cistern"}
        badge={`${demand.durationMinutes} min`}
      >
        <div style={{ fontSize: "20px", fontWeight: 700, color: "#0f172a", lineHeight: 1.25 }}>
          {volPrimary}
        </div>
        <div style={{ fontSize: "13px", fontWeight: 600, color: "#334155" }}>{volSecondary}</div>
        <div style={{ fontSize: "12px", color: "#475569" }}>
          {demand.durationMinutes}-min duration @ {tankDemandPrimary} ({tankDemandSecondary}) total demand
          {lowMunResidual ? " · Break tank required (< 20 PSI city residual, NFPA 20 §4.16.3.4)" : ""} · NFPA
          13 Table 19.2.3.1.2 & NFPA 22
        </div>
      </CardShell>
    );
  };

  // Card 4: Main Riser & Feed Nominal Size
  const renderMainRiserCard = () => {
    const riserRow = pipeSchedule.find((r) => r.group === "RISER");
    const feedRow = pipeSchedule.find((r) => r.group === "FEED_MAIN");
    const riserNominal = riserRow?.actualNominalIn ?? equipment.recommendedRiserNominalIn;
    const riserVelFps = riserRow?.velocityFtPerSec ?? 0;
    const riserStatus = riserRow?.status ?? "OK";

    const riserSI = formatPipeNominal(riserNominal, "SI");
    const riserUS = formatPipeNominal(riserNominal, "US");
    const riserPrimary = displayUnitSystem === "SI" ? riserSI : riserUS;
    const riserSecondary = displayUnitSystem === "SI" ? riserUS : riserSI;

    const velPrimary = formatVelocity(riserVelFps, displayUnitSystem);
    const velSecondary = formatVelocity(riserVelFps, altUnit);
    const limitPrimary = formatVelocity(20.0, displayUnitSystem);
    const statusText = riserStatus === "OK" ? `OK ≤ ${limitPrimary}` : riserStatus;

    const feedDiffers = feedRow && feedRow.actualNominalIn !== riserNominal;

    return (
      <CardShell testId="kpi-card-main-riser" label="Main Riser & Feed Size" badge={riserStatus}>
        <div style={{ fontSize: "19px", fontWeight: 700, color: "#0f172a", lineHeight: 1.25 }}>
          {riserPrimary}
        </div>
        <div style={{ fontSize: "13px", fontWeight: 600, color: "#334155" }}>{riserSecondary}</div>
        <div style={{ fontSize: "12px", color: "#475569" }}>
          Riser velocity: {velPrimary} ({velSecondary}) — {statusText}
          {feedDiffers ? ` · Feed: ${formatPipeNominal(feedRow.actualNominalIn, displayUnitSystem)}` : ""}
        </div>
      </CardShell>
    );
  };

  return (
    <section
      aria-label="Executive Verdict KPIs"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
        gap: "12px",
      }}
    >
      {renderFirePumpCard()}
      {renderJockeyPumpCard()}
      {renderCisternCard()}
      {renderMainRiserCard()}
    </section>
  );
}
