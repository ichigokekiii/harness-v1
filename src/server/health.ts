import type { DB, Health, HealthCheck, Service, ServiceState } from "@/lib/domain";

/*
 * Health is a log of checks. "Now" is the latest check per service, so the pill and the history
 * can never disagree. Today every check is simulated or comes from the demo toggle; a live
 * backend (B1) will call recordCheck with source "live" and nothing else here changes.
 */

const HOUR = 3_600_000;
const KEEP = 7 * 24 * HOUR;

export const serviceLabels: Record<Service, string> = { model: "Model", ocr: "OCR", index: "Index" };
const order: Service[] = ["model", "ocr", "index"];

export type HourState = "up" | "mixed" | "down" | "none";

export type ServiceView = {
  service: Service;
  label: string;
  state: ServiceState;
  lastCheck: string | null;
  lastError: { at: string; note: string } | null;
  /** 24 hours, oldest first. mixed = a down check in the hour, and the last check up. */
  hours: HourState[];
  upHours: number;
};

export type HealthView = { now: string; simulated: true; services: ServiceView[] };

function latest(checks: HealthCheck[], service: Service) {
  let found: HealthCheck | undefined;
  for (const check of checks) {
    if (check.service === service && (!found || Date.parse(check.at) >= Date.parse(found.at))) found = check;
  }
  return found;
}

/** The latest state of each service. A service nobody has checked is down. */
export function healthNow(checks: HealthCheck[]): Health {
  return { model: latest(checks, "model")?.state ?? "down", ocr: latest(checks, "ocr")?.state ?? "down", index: latest(checks, "index")?.state ?? "down" };
}

export function healthView(checks: HealthCheck[], now: Date): HealthView {
  const end = now.getTime();
  const services = order.map((service): ServiceView => {
    const own = checks.filter((check) => check.service === service).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const hours = Array.from({ length: 24 }, (_, slot): HourState => {
      const from = end - (24 - slot) * HOUR;
      const inHour = own.filter((check) => {
        const time = Date.parse(check.at);
        return time >= from && (slot === 23 ? time <= end : time < from + HOUR);
      });
      if (inHour.length === 0) return "none";
      const anyDown = inHour.some((check) => check.state === "down");
      if (!anyDown) return "up";
      return inHour[inHour.length - 1].state === "up" ? "mixed" : "down";
    });
    const lastDown = [...own].reverse().find((check) => check.state === "down" && check.note);
    const last = own[own.length - 1];
    return {
      service,
      label: serviceLabels[service],
      state: last?.state ?? "down",
      lastCheck: last?.at ?? null,
      lastError: lastDown?.note ? { at: lastDown.at, note: lastDown.note } : null,
      hours,
      upHours: hours.filter((hour) => hour === "up").length,
    };
  });
  return { now: now.toISOString(), simulated: true, services };
}

/** The only writer. Keeps seven days. */
export function recordCheck(db: DB, check: HealthCheck) {
  db.healthChecks.push(check);
  const floor = Date.parse(check.at) - KEEP;
  db.healthChecks = db.healthChecks.filter((item) => Date.parse(item.at) >= floor);
}

/** 24 hourly checks for each service, the last two minutes ago. The OCR worker restarted 21 hours ago. */
export function sampleChecks(now: number): HealthCheck[] {
  const checks: HealthCheck[] = [];
  for (const service of order) {
    for (let k = 23; k >= 0; k -= 1) {
      checks.push({ at: new Date(now - 2 * 60_000 - k * HOUR).toISOString(), service, state: "up", source: "simulated" });
    }
  }
  // Same hour as the regular check 21 hours ago, 38 minutes earlier: down, then up again at the regular check.
  checks.push({ at: new Date(now - 2 * 60_000 - 21 * HOUR - 38 * 60_000).toISOString(), service: "ocr", state: "down", note: "Simulated: the OCR worker restarted.", source: "simulated" });
  return checks.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/**
 * Simulated checks are seeded once, so in a store that outlives its seed day they would age out and every
 * strip would go grey. When the newest simulated check is over an hour old, replace the simulated checks with
 * a fresh window ending now and keep real and demo checks from the last 24 hours. Returns true when it changed `db`.
 */
export function refreshSimulated(db: DB, now: number): boolean {
  const newest = Math.max(0, ...db.healthChecks.filter((check) => check.source === "simulated").map((check) => Date.parse(check.at)));
  if (now - newest <= HOUR) return false;
  const kept = db.healthChecks.filter((check) => check.source !== "simulated" && now - Date.parse(check.at) < 24 * HOUR);
  db.healthChecks = [...sampleChecks(now), ...kept].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return true;
}
